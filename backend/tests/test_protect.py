"""Protected questions: the attempt's key, the licence gate, the device's protection level, the
teacher's plain-text exemption, and Google's Widevine test servers (faked here)."""

import base64
import json

import pytest
from httpx import AsyncClient

from app.core.config import get_settings
from app.services import protect
from tests.conftest import READY
from tests.test_activities import A, assign, make_quiz, setup_class


@pytest.fixture
def clearkey(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "protect_drm", "clearkey")


async def _protected(client: AsyncClient) -> tuple[dict, dict]:
    c = await setup_class(client)
    act = await make_quiz(client, c["fac"])
    asg = await assign(client, c["fac"], act["id"], section_ids=[c["sec"]], protect_questions=True)
    return c, asg


def _b64url(hex_: str) -> str:
    return base64.urlsafe_b64encode(bytes.fromhex(hex_)).decode().rstrip("=")


@pytest.mark.usefixtures("clearkey")
async def test_clearkey_licence_only_while_the_attempt_is_in_progress(client: AsyncClient) -> None:
    c, asg = await _protected(client)
    assert asg["protect_questions"] is True
    home = (await client.get(f"{A}/me/activities", headers=c["s1"])).json()
    item = next(x for x in home["pending"] if x["assignment_id"] == asg["id"])
    assert item["protect_questions"] is True

    st = (
        await client.post(f"{A}/me/assignments/{asg['id']}/start", headers=c["s1"], json=READY)
    ).json()
    assert st["protect_questions"] is True
    aid = st["attempt_id"]

    cfg = (await client.get(f"{A}/attempts/{aid}/protect", headers=c["s1"])).json()
    assert cfg["mode"] == "clearkey" and len(cfg["kid"]) == 32 and len(cfg["key"]) == 32
    assert cfg["drm"]["order"] == ["clearkey"]
    url = f"{A}/attempts/{aid}/licence/clearkey"
    assert A + cfg["drm"]["systems"]["clearkey"]["url"] == url  # the address the browser calls
    # the same key after a reload
    again = (await client.get(f"{A}/attempts/{aid}/protect", headers=c["s1"])).json()
    assert again["kid"] == cfg["kid"] and again["key"] == cfg["key"]

    lic = (await client.post(url, headers=c["s1"], json={"kids": [_b64url(cfg["kid"])]})).json()
    assert lic["keys"] == [{"kty": "oct", "kid": _b64url(cfg["kid"]), "k": _b64url(cfg["key"])}]
    # another key id gets nothing
    other = (await client.post(url, headers=c["s1"], json={"kids": [_b64url("00" * 16)]})).json()
    assert other["keys"] == []
    # another student's attempt is not found
    assert (await client.post(url, headers=c["s2"], json={"kids": []})).status_code == 404

    # how the device showed them: the weakest is kept
    p = f"{A}/attempts/{aid}/protection"
    assert (await client.post(p, headers=c["s1"], json={"level": "software"})).status_code == 204
    await client.post(p, headers=c["s1"], json={"level": "fallback"})
    await client.post(p, headers=c["s1"], json={"level": "hardware"})
    bad = await client.post(p, headers=c["s1"], json={"level": "plain"})
    assert bad.status_code == 422  # only the teacher sets "plain"

    await client.post(f"{A}/attempts/{aid}/submit", headers=c["s1"])
    # submitted: no more licences, no key
    r = await client.post(url, headers=c["s1"], json={"kids": [_b64url(cfg["kid"])]})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "not_active"
    assert (await client.get(f"{A}/attempts/{aid}/protect", headers=c["s1"])).status_code == 403

    rep = (
        await client.get(f"{A}/activity-assignments/{asg['id']}/results", headers=c["fac"])
    ).json()
    row = next(s for s in rep["students"] if s["usn"] == "1DB23CS001")
    assert row["protection"] == "fallback" and row["plain_questions"] is False
    view = (await client.get(f"{A}/activity-assignments/attempts/{aid}", headers=c["fac"])).json()
    assert view["protect_questions"] is True and view["protection"] == "fallback"


@pytest.mark.usefixtures("clearkey")
async def test_teacher_lets_a_student_see_plain_text(client: AsyncClient) -> None:
    c, asg = await _protected(client)
    plain = f"{A}/activity-assignments/{asg['id']}/students"
    # before the start
    s1 = (await client.get(f"{A}/auth/me", headers=c["s1"])).json()["id"]
    r = await client.put(f"{plain}/{s1}/plain-questions", headers=c["fac"], json={"plain": True})
    assert r.status_code == 200, r.text
    st = (
        await client.post(f"{A}/me/assignments/{asg['id']}/start", headers=c["s1"], json=READY)
    ).json()
    assert st["protect_questions"] is False
    aid = st["attempt_id"]
    assert (await client.get(f"{A}/attempts/{aid}/protect", headers=c["s1"])).status_code == 403

    # taken back during the attempt: the questions are protected again
    await client.put(f"{plain}/{s1}/plain-questions", headers=c["fac"], json={"plain": False})
    assert (await client.get(f"{A}/attempts/{aid}", headers=c["s1"])).json()["protect_questions"]
    # given again during the attempt
    await client.put(f"{plain}/{s1}/plain-questions", headers=c["fac"], json={"plain": True})
    state = (await client.get(f"{A}/attempts/{aid}", headers=c["s1"])).json()
    assert state["protect_questions"] is False
    # the device cannot undo it
    await client.post(f"{A}/attempts/{aid}/protection", headers=c["s1"], json={"level": "hardware"})
    rep = (
        await client.get(f"{A}/activity-assignments/{asg['id']}/results", headers=c["fac"])
    ).json()
    row = next(s for s in rep["students"] if s["usn"] == "1DB23CS001")
    assert row["protection"] == "plain" and row["plain_questions"] is True

    # only the owner, only students of this activity
    r = await client.put(f"{plain}/{s1}/plain-questions", headers=c["s2"], json={"plain": True})
    assert r.status_code == 403
    stranger = "00000000-0000-0000-0000-000000000001"
    r = await client.put(
        f"{plain}/{stranger}/plain-questions", headers=c["fac"], json={"plain": True}
    )
    assert r.status_code == 404


async def test_unprotected_assignment_has_no_key(client: AsyncClient) -> None:
    c = await setup_class(client)
    act = await make_quiz(client, c["fac"])
    asg = await assign(client, c["fac"], act["id"], section_ids=[c["sec"]])
    assert asg["protect_questions"] is False
    st = (
        await client.post(f"{A}/me/assignments/{asg['id']}/start", headers=c["s1"], json=READY)
    ).json()
    assert st["protect_questions"] is False
    r = await client.get(f"{A}/attempts/{st['attempt_id']}/protect", headers=c["s1"])
    assert r.status_code == 403


def _key_answer(kid: bytes, key: bytes, pssh_data: bytes) -> bytes:
    inner = {
        "status": "OK",
        "tracks": [
            {
                "type": "SD",
                "key_id": base64.b64encode(kid).decode(),
                "key": base64.b64encode(key).decode(),
                "pssh": [{"drm_type": "WIDEVINE", "data": base64.b64encode(pssh_data).decode()}],
            }
        ],
    }
    return json.dumps({"response": base64.b64encode(json.dumps(inner).encode()).decode()}).encode()


async def test_widevine_test_mode_with_googles_servers_faked(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "protect_drm", "widevine-test")
    calls: list[tuple[str, bytes]] = []
    kid, key = bytes(range(16)), bytes(range(16, 32))

    def fake_post(url: str, body: bytes, content_type: str, timeout: float) -> tuple[int, bytes]:
        calls.append((url, body))
        if url == protect.KEY_SERVER:
            return 200, _key_answer(kid, key, b"\x12\x10" + kid)
        return 200, b"LICENCE"

    monkeypatch.setattr(protect, "_post", fake_post)
    c, asg = await _protected(client)
    st = (
        await client.post(f"{A}/me/assignments/{asg['id']}/start", headers=c["s1"], json=READY)
    ).json()
    aid = st["attempt_id"]
    cfg = (await client.get(f"{A}/attempts/{aid}/protect", headers=c["s1"])).json()
    assert cfg["mode"] == "widevine-test" and cfg["kid"] == kid.hex() and cfg["key"] == key.hex()
    assert cfg["drm"]["systems"]["widevine"]["robustness"][0] == "HW_SECURE_ALL"
    box = base64.b64decode(cfg["pssh"])
    assert box[4:8] == b"pssh" and box[12:28] == protect.WIDEVINE_SYSTEM_ID
    # the signed request Google expects
    sent = json.loads(calls[0][1])
    assert sent["signer"] == "widevine_test"
    assert base64.b64decode(sent["signature"]) == protect.sign(base64.b64decode(sent["request"]))

    url = f"{A}/attempts/{aid}/licence/widevine"
    assert A + cfg["drm"]["systems"]["widevine"]["url"] == url
    lic = await client.post(url, headers=c["s1"], content=b"CHALLENGE")
    assert lic.status_code == 200 and lic.content == b"LICENCE"
    assert calls[-1] == (protect.LICENCE_PROXY, b"CHALLENGE")
    assert (await client.post(url, headers=c["s1"], content=b"")).status_code == 400
    # the clearkey licence is not offered in this mode
    ck = await client.post(f"{url[:-8]}clearkey", headers=c["s1"], json={"kids": []})
    assert ck.json()["keys"] == []

    def refused(url: str, body: bytes, content_type: str, timeout: float) -> tuple[int, bytes]:
        return 500, b"down"

    monkeypatch.setattr(protect, "_post", refused)
    assert (await client.post(url, headers=c["s1"], content=b"X")).status_code == 502


async def test_widevine_key_server_down_means_fallback(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "protect_drm", "widevine-test")

    def down(url: str, body: bytes, content_type: str, timeout: float) -> tuple[int, bytes]:
        raise OSError("timed out")

    monkeypatch.setattr(protect, "_post", down)
    c, asg = await _protected(client)
    st = (
        await client.post(f"{A}/me/assignments/{asg['id']}/start", headers=c["s1"], json=READY)
    ).json()
    cfg = (await client.get(f"{A}/attempts/{st['attempt_id']}/protect", headers=c["s1"])).json()
    assert cfg == {"mode": "fallback", "drm": None}


def test_key_answer_parsing() -> None:
    kid, key = bytes(16), bytes([1] * 16)
    got = protect.parse_key_response(_key_answer(kid, key, b"data").decode())
    assert got["kid"] == kid.hex() and got["key"] == key.hex()
    with pytest.raises(protect.ProtectError):
        protect.parse_key_response("not json")
    bad = json.dumps({"response": base64.b64encode(b'{"status":"NOT_OK"}').decode()})
    with pytest.raises(protect.ProtectError):
        protect.parse_key_response(bad)
