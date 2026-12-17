"""The pre-quiz checklist (read it, Do Not Disturb on) and connection drops that are not warnings."""

from httpx import AsyncClient

from tests.conftest import READY
from tests.test_activities import A, assign, make_quiz, setup_class


async def test_a_new_attempt_needs_the_checklist_and_do_not_disturb(client: AsyncClient) -> None:
    c = await setup_class(client)
    act = await make_quiz(client, c["fac"])
    asg = await assign(client, c["fac"], act["id"], section_ids=[c["sec"]])
    url = f"{A}/me/assignments/{asg['id']}/start"

    # nothing ticked
    r = await client.post(url, headers=c["s1"])
    assert r.status_code == 409 and r.json()["detail"]["code"] == "checklist_required"
    # read the checklist but answered No to Do Not Disturb: may not start
    r = await client.post(
        url, headers=c["s1"], json={"checklist_accepted": True, "dnd_confirmed": False}
    )
    assert r.status_code == 409 and r.json()["detail"]["code"] == "dnd_required"
    home = (await client.get(f"{A}/me/activities", headers=c["s1"])).json()
    assert not any(x["in_progress_attempt_id"] for x in home["pending"])  # no attempt made

    st = (await client.post(url, headers=c["s1"], json=READY)).json()
    assert st["status"] == "in_progress" and st["dnd_confirmed"] is True
    # resuming asks nothing again (a reload, another start tap)
    again = await client.post(url, headers=c["s1"])
    assert again.status_code == 200 and again.json()["attempt_id"] == st["attempt_id"]

    # the teacher sees the answer in the report, the attempt view and both exports
    rep = (
        await client.get(f"{A}/activity-assignments/{asg['id']}/results", headers=c["fac"])
    ).json()
    row = next(s for s in rep["students"] if s["usn"] == "1DB23CS001")
    assert row["dnd_confirmed"] is True and row["checklist_accepted_at"]
    other = next(s for s in rep["students"] if s["usn"] != "1DB23CS001")
    assert other["dnd_confirmed"] is None  # not started
    view = (
        await client.get(f"{A}/activity-assignments/attempts/{st['attempt_id']}", headers=c["fac"])
    ).json()
    assert view["dnd_confirmed"] is True and view["checklist_accepted_at"]
    csv = await client.get(f"{A}/activity-assignments/{asg['id']}/results.csv", headers=c["fac"])
    header, *rows = csv.text.lstrip("﻿").splitlines()
    col = header.split(",").index("DND confirmed")
    mine = next(x for x in rows if x.startswith("1DB23CS001"))
    assert mine.split(",")[col] == "yes"
    xlsx = await client.get(f"{A}/activity-assignments/{asg['id']}/results.xlsx", headers=c["fac"])
    assert xlsx.status_code == 200


async def test_a_dropped_connection_is_logged_but_not_a_warning(client: AsyncClient) -> None:
    c = await setup_class(client)
    act = await make_quiz(client, c["fac"])
    asg = await assign(client, c["fac"], act["id"], section_ids=[c["sec"]], max_violations=1)
    st = (
        await client.post(f"{A}/me/assignments/{asg['id']}/start", headers=c["s1"], json=READY)
    ).json()
    aid = st["attempt_id"]
    body = {"kind": "offline", "session_id": "sess-12345678", "meta": {"seconds": 42}}
    for _ in range(3):
        r = await client.post(f"{A}/attempts/{aid}/violations", headers=c["s1"], json=body)
        assert r.json() == {"violations": 0, "max": 1, "submitted": False, "submit_reason": None}
    state = (await client.get(f"{A}/attempts/{aid}", headers=c["s1"])).json()
    assert state["status"] == "in_progress" and state["violations"] == 0
    # still in the teacher's timeline
    events = await client.get(
        f"{A}/integrity/events", headers=c["fac"], params={"attempt_id": aid, "kind": "offline"}
    )
    assert len(events.json()) == 3 and events.json()[0]["meta"] == {"seconds": 42}


async def test_an_event_sent_twice_counts_once(client: AsyncClient) -> None:
    c = await setup_class(client)
    act = await make_quiz(client, c["fac"])
    asg = await assign(client, c["fac"], act["id"], section_ids=[c["sec"]], max_violations=3)
    st = (
        await client.post(f"{A}/me/assignments/{asg['id']}/start", headers=c["s1"], json=READY)
    ).json()
    aid = st["attempt_id"]
    body = {"kind": "visibility_hidden", "session_id": "sess-12345678", "meta": {"eid": "e-abc"}}
    # cut off by a reload, then sent again from the device's queue
    first = await client.post(f"{A}/attempts/{aid}/violations", headers=c["s1"], json=body)
    again = await client.post(f"{A}/attempts/{aid}/violations", headers=c["s1"], json=body)
    assert first.json()["violations"] == 1 and again.json()["violations"] == 1
    other = {**body, "meta": {"eid": "e-def"}}
    r = await client.post(f"{A}/attempts/{aid}/violations", headers=c["s1"], json=other)
    assert r.json()["violations"] == 2
