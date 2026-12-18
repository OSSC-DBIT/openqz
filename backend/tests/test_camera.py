"""Camera proctoring and the other guards: what blocks the start, what counts as a warning, and
the review risk the teacher sees."""

from datetime import UTC, datetime, timedelta

from httpx import AsyncClient

from app.services import proctor_risk as pr
from tests.conftest import READY
from tests.test_activities import A, assign, make_quiz, setup_class

CAMERA = {**READY, "camera_ready": True}


async def _camera_attempt(client: AsyncClient, max_violations: int = 3) -> tuple[dict, dict, str]:
    c = await setup_class(client)
    act = await make_quiz(client, c["fac"])
    asg = await assign(
        client,
        c["fac"],
        act["id"],
        section_ids=[c["sec"]],
        require_camera=True,
        max_violations=max_violations,
    )
    st = await client.post(f"{A}/me/assignments/{asg['id']}/start", headers=c["s1"], json=CAMERA)
    assert st.status_code == 200, st.text
    return c, asg, st.json()["attempt_id"]


async def _send(client: AsyncClient, h: dict, aid: str, kind: str, **meta: float) -> dict:
    body = {"kind": kind, "session_id": "sess-12345678", "meta": meta or None}
    r = await client.post(f"{A}/attempts/{aid}/violations", headers=h, json=body)
    assert r.status_code == 200, r.text
    return r.json()


async def test_camera_proctoring_needs_the_camera_before_the_start(client: AsyncClient) -> None:
    c = await setup_class(client)
    act = await make_quiz(client, c["fac"])
    plain = await assign(client, c["fac"], act["id"], section_ids=[c["sec"]])
    assert plain["require_camera"] is False  # off unless the teacher turns it on
    asg = await assign(client, c["fac"], act["id"], section_ids=[c["sec"]], require_camera=True)
    assert asg["require_camera"] is True
    url = f"{A}/me/assignments/{asg['id']}/start"

    home = (await client.get(f"{A}/me/activities", headers=c["s1"])).json()
    item = next(x for x in home["pending"] if x["assignment_id"] == asg["id"])
    assert item["require_camera"] is True  # the checklist asks for the camera

    r = await client.post(url, headers=c["s1"], json=READY)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "camera_required"
    st = (await client.post(url, headers=c["s1"], json=CAMERA)).json()
    assert st["status"] == "in_progress" and st["require_camera"] is True
    # a reload resumes without asking (the player turns the camera on again itself)
    again = await client.post(url, headers=c["s1"])
    assert again.json()["attempt_id"] == st["attempt_id"]

    # without camera proctoring, camera_ready is not asked and not stored
    other = await client.post(
        f"{A}/me/assignments/{plain['id']}/start", headers=c["s2"], json=READY
    )
    assert other.status_code == 200
    view = (
        await client.get(f"{A}/activity-assignments/attempts/{st['attempt_id']}", headers=c["fac"])
    ).json()
    assert view["require_camera"] is True and view["camera_ready"] is True

    # the teacher can switch it off for later starts
    r = await client.patch(
        f"{A}/activity-assignments/{asg['id']}", headers=c["fac"], json={"require_camera": False}
    )
    assert r.status_code == 200 and r.json()["require_camera"] is False


async def test_a_phone_another_person_or_the_camera_off_are_warnings(client: AsyncClient) -> None:
    c, _, aid = await _camera_attempt(client, max_violations=10)
    h = c["s1"]
    # noisy checks raise the review risk only
    for kind in (
        "cam_look_down",
        "cam_glances",
        "cam_look_away",
        "cam_no_face",
        "cam_talking",
        "cam_hand",
        "cam_poor_light",
        "devtools",
        "automation",
    ):
        assert (await _send(client, h, aid, kind, ms=4000))["violations"] == 0, kind
    # these count like leaving the quiz
    n = 0
    for kind in ("cam_phone", "cam_faces", "cam_off", "clipboard", "second_screen", "small_window"):
        n += 1
        assert (await _send(client, h, aid, kind))["violations"] == n, kind


async def test_two_phones_put_the_attempt_in_review_first(client: AsyncClient) -> None:
    c, asg, aid = await _camera_attempt(client, max_violations=0)  # 0: log only
    h = c["s1"]
    await _send(client, h, aid, "cam_phone", score=0.6)
    await _send(client, h, aid, "cam_phone", score=0.5)
    await _send(client, h, aid, "cam_look_down", ms=3000)

    rep = (
        await client.get(f"{A}/activity-assignments/{asg['id']}/results", headers=c["fac"])
    ).json()
    row = next(s for s in rep["students"] if s["usn"] == "1DB23CS001")
    assert row["review_band"] == "review_first" and row["risk"] >= 0.5
    assert row["camera_ready"] is True
    quiet = next(s for s in rep["students"] if s["usn"] == "1DB23CS002")
    assert quiet["review_band"] is None  # not started

    view = (await client.get(f"{A}/activity-assignments/attempts/{aid}", headers=c["fac"])).json()
    review = view["review"]
    assert review["band"] == "review_first"
    assert review["reasons"][0]["reason"] == "a phone was seen at least twice"
    assert review["features"]["phone_seen"] == 2

    csv = await client.get(f"{A}/activity-assignments/{asg['id']}/results.csv", headers=c["fac"])
    header, *rows = csv.text.lstrip("﻿").splitlines()
    col = header.split(",").index("Review")
    mine = next(x for x in rows if x.startswith("1DB23CS001"))
    assert mine.split(",")[col] == "review first"
    xlsx = await client.get(f"{A}/activity-assignments/{asg['id']}/results.xlsx", headers=c["fac"])
    assert xlsx.status_code == 200


def test_the_risk_trees() -> None:
    t0 = datetime(2026, 12, 1, 10, tzinfo=UTC)

    def ev(kind: str, s: float, **meta: float) -> pr.Event:
        return pr.Event(kind, t0 + timedelta(seconds=s), meta or None)

    # an honest attempt
    assert pr.explain(pr.features([], 30))["band"] == "ok"
    # a call: hidden, full-screen exit and reload together are one absence
    away = [ev("visibility_hidden", 0), ev("fullscreen_exit", 1), ev("page_reloaded", 3)]
    assert pr.absences(away) == [0.0]
    assert pr.absences([*away, ev("visibility_hidden", 60)]) == [0.0, 0.0]
    # durations come from meta.ms or meta.seconds, and are capped
    assert pr.Event("offline", t0, {"seconds": 42}).seconds == 42
    assert pr.Event("cam_no_face", t0, {"ms": 2500}).seconds == 2.5
    assert pr.Event("cam_no_face", t0, {"ms": 10**12}).seconds == 6 * 3600
    assert pr.Event("cam_no_face", t0, {"ms": True}).seconds == 0
    # looks down per 30 minutes
    downs = [ev("cam_look_down", i * 60, ms=2500) for i in range(6)]
    x = pr.features(downs, 30)
    assert x["look_down_per_30m"] == 6
    assert pr.explain(x)["band"] == "worth_a_look"  # 0.499: one area alone is not enough
    # more suspicious never scores lower
    one = pr.explain(pr.features([ev("cam_phone", 0)], 30))["risk"]
    two = pr.explain(pr.features([ev("cam_phone", 0), ev("cam_phone", 30)], 30))["risk"]
    assert two >= one > pr.explain(pr.features([], 30))["risk"]
    out = pr.review(downs, t0, t0 + timedelta(minutes=30))
    assert out["features"]["minutes"] == 30
