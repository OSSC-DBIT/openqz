"""Student: my activities, attempt player (server timers, autosave), integrity, review."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any

import anyio
from fastapi import APIRouter, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.core.deps import CurrentUser, SessionDep
from app.models import (
    Activity,
    ActivityAssignment,
    AssignmentTarget,
    Attempt,
    AttemptStatus,
    PlainQuestions,
    Role,
    RoomRemoval,
    SubmitReason,
    User,
)
from app.services import attempt_service as svc
from app.services import live_service
from app.services import protect as protect_svc
from app.services.attempt_service import AttemptError

router = APIRouter(tags=["play"])


def http(exc: AttemptError) -> HTTPException:
    return HTTPException(exc.status_code, detail={"code": exc.code, "message": exc.message})


def _student(user: User) -> None:
    if user.role != Role.student:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only students attempt activities")


async def my_attempt(
    session: AsyncSession, attempt_id: uuid.UUID, user: User, lock: bool = False
) -> Attempt:
    """`lock=True` for anything that writes: requests for the same attempt then run one after
    the other, so a late answer save can never interleave with the submit that grades it."""
    # Hot path (every answer save): skip the activity's live question list and the assignment
    # targets; the attempt carries its own frozen snapshot.
    stmt = (
        select(Attempt)
        .where(Attempt.id == attempt_id)
        .options(
            joinedload(Attempt.assignment)
            .joinedload(ActivityAssignment.activity)
            .raiseload(Activity.questions),
            joinedload(Attempt.assignment).raiseload(ActivityAssignment.targets),
            selectinload(Attempt.answers),
        )
    )
    if lock:
        stmt = stmt.with_for_update(of=Attempt)
    att = await session.scalar(stmt)
    if att is None or att.student_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
    return att


# The player sends one id per browser tab with every request (kept for the life of the tab,
# so a reload keeps it). Two different ids at work on one attempt within this window means the
# attempt is open in two places at once: a second tab, a second phone, or a friend's laptop.
PlayerSession = Annotated[str | None, Header(alias="X-Player-Session", max_length=64)]
SESSION_WINDOW_SECONDS = 120
SECOND_DEVICE_EVERY_SECONDS = 60


async def note_player_session(session: AsyncSession, att: Attempt, sid: str | None) -> None:
    """Count one warning when the attempt is being worked on from a second tab or device.

    Call it with the attempt row locked. Switching device after a pause longer than the window
    (a dead battery, a borrowed phone) is not flagged."""
    if not sid or att.status != AttemptStatus.in_progress:
        return
    from app.core.redis import get_redis

    r = get_redis()
    key = f"ps:{att.id}"
    seen = await r.get(key)
    if isinstance(seen, bytes):
        seen = seen.decode()
    await r.set(key, sid, ex=SESSION_WINDOW_SECONDS)
    if seen and seen != sid:
        # at most one warning a minute, however fast the two sides take turns
        if await r.set(f"ps:flag:{att.id}", "1", nx=True, ex=SECOND_DEVICE_EVERY_SECONDS):
            await svc.record_violation(session, att, "second_device", {"other": seen[:64]}, sid)


def attempt_state(att: Attempt) -> dict[str, Any]:
    a = att.assignment
    answered = {str(x.question_id) for x in att.answers if x.response}
    return {
        "attempt_id": att.id,
        "assignment_id": a.id,
        "activity_title": a.activity.title,
        "activity_kind": a.activity.kind,
        "status": att.status,
        "submit_reason": att.submit_reason,
        "total": len(att.snapshot),
        "current_index": att.current_index,
        "answered": [i for i, q in enumerate(att.snapshot) if q["id"] in answered],
        "linear": att.linear,
        "instant_feedback": a.instant_feedback,
        "started_at": att.started_at,
        "deadline_at": att.deadline_at,
        "server_now": svc.now(),
        "violations": att.violations,
        "max_violations": a.max_violations,
        "require_fullscreen": a.require_fullscreen,
        "require_camera": a.require_camera,
        "protect_questions": protect_svc.protected(att),
        "instructions": a.instructions,
        "dnd_confirmed": att.dnd_confirmed,
        "attempt_no": att.attempt_no,
        "uses_points": a.activity.uses_points,
    }


@router.get("/me/activities")
async def my_activities(session: SessionDep, user: CurrentUser) -> dict[str, list[dict[str, Any]]]:
    _student(user)
    pending, completed = [], []
    assignments = await svc.assignments_for_student(session, user)
    # one query for every attempt on the page, not one per assignment
    mine = await svc.attempts_by_assignment(session, [a.id for a in assignments], user.id)
    for a in assignments:
        atts = [await svc.refresh_expired(session, x) for x in mine[a.id]]
        done = [x for x in atts if x.status == AttemptStatus.submitted]
        running = next((x for x in atts if x.status == AttemptStatus.in_progress), None)
        w = svc.window(a)
        # one attempt per student (the load-test seed alone uses 0 = unlimited)
        attempts_left = None if a.max_attempts == 0 else max(0, a.max_attempts - len(atts))
        best = max(done, key=lambda x: x.score or Decimal("-1")) if done else None
        item = {
            "assignment_id": a.id,
            "title": a.activity.title,
            "kind": a.activity.kind,
            "question_count": len(a.activity.questions),
            "start_at": a.start_at,
            "due_at": a.due_at,
            "allow_late": a.allow_late,
            "instructions": a.instructions,
            "time_limit_seconds": a.time_limit_seconds or a.activity.time_limit_seconds,
            "attempts_used": len(atts),
            "attempts_left": attempts_left,
            "in_progress_attempt_id": running.id if running else None,
            "can_start": bool(running) or (w.open and attempts_left != 0),
            "window": w.reason or ("late" if w.late else "open"),
            "best_attempt_id": best.id if best else None,
            "score": best.score if best and svc.scores_visible(best) else None,
            "max_score": best.max_score if best else None,
            "pending_grading": bool(best and best.needs_manual),
            "submitted_at": best.submitted_at if best else None,
            "uses_points": a.activity.uses_points,
            "max_violations": a.max_violations,
            "require_fullscreen": a.require_fullscreen,
            "require_camera": a.require_camera,
            "protect_questions": a.protect_questions,
        }
        if done and not item["can_start"]:
            completed.append(item)
        elif not done and w.reason == "closed" and not running:
            completed.append({**item, "missed": True})
        else:
            pending.append(item)
    return {"pending": pending, "completed": completed}


class StartIn(BaseModel):
    """The pre-quiz checklist. Needed for a new attempt; resuming one ignores it."""

    checklist_accepted: bool = False
    # "My phone is on Do Not Disturb and calls are silenced": only Yes may start.
    dnd_confirmed: bool = False
    # Camera proctoring: the camera is on and saw the student (only asked when the quiz needs it).
    camera_ready: bool = False


@router.post("/me/assignments/{assignment_id}/start")
async def start(
    assignment_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
    body: StartIn | None = None,
) -> dict[str, Any]:
    _student(user)
    ready = body or StartIn()
    opts = {
        "checklist_accepted": ready.checklist_accepted,
        "dnd_confirmed": ready.dnd_confirmed,
        "camera_ready": ready.camera_ready,
    }
    a = await session.get(ActivityAssignment, assignment_id)
    if a is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Activity not found")
    user_id = user.id
    try:
        att = await svc.start_or_resume(session, a, user, **opts)
    except AttemptError as exc:
        raise http(exc) from exc
    except IntegrityError:
        # Two tabs (or a double tap) started at the same moment: the other one created the
        # attempt, so this one resumes it.
        await session.rollback()
        a2 = await session.get(ActivityAssignment, assignment_id)
        u2 = await session.get(User, user_id)
        assert a2 is not None and u2 is not None
        try:
            att = await svc.start_or_resume(session, a2, u2, **opts)
        except AttemptError as exc:
            raise http(exc) from exc
    if a.protect_questions and att.protection is None:
        # a student the teacher exempted sees plain text (a screen reader)
        exempt = await session.scalar(
            select(PlainQuestions.id).where(
                PlainQuestions.assignment_id == att.assignment_id,
                PlainQuestions.student_id == att.student_id,
            )
        )
        if exempt is not None:
            att.protection = "plain"
            await session.commit()
    return attempt_state(att)


@router.get("/attempts/{attempt_id}")
async def state(attempt_id: uuid.UUID, session: SessionDep, user: CurrentUser) -> dict[str, Any]:
    # Locked: at the deadline every tab asks at once, and the auto-submit must run only once.
    att = await my_attempt(session, attempt_id, user, lock=True)
    await svc.expire_if_needed(session, att)
    return attempt_state(att)


@router.get("/attempts/{attempt_id}/questions/{index}")
async def question(
    attempt_id: uuid.UUID,
    index: int,
    session: SessionDep,
    user: CurrentUser,
    player: PlayerSession = None,
) -> dict[str, Any]:
    att = await my_attempt(session, attempt_id, user, lock=True)  # opening a question writes
    await note_player_session(session, att, player)
    try:
        return await svc.open_question(session, att, index)
    except AttemptError as exc:
        raise http(exc) from exc


class AnswerIn(BaseModel):
    response: dict[str, Any]
    final: bool = False  # True = "Submit answer" (instant feedback), False = autosave


@router.put("/attempts/{attempt_id}/answers/{question_id}")
async def answer(
    attempt_id: uuid.UUID,
    question_id: str,
    body: AnswerIn,
    session: SessionDep,
    user: CurrentUser,
    player: PlayerSession = None,
) -> dict[str, Any]:
    att = await my_attempt(session, attempt_id, user, lock=True)
    await note_player_session(session, att, player)
    try:
        return await svc.save_answer(session, att, question_id, body.response, body.final)
    except AttemptError as exc:
        raise http(exc) from exc


@router.post("/attempts/{attempt_id}/submit")
async def submit(attempt_id: uuid.UUID, session: SessionDep, user: CurrentUser) -> dict[str, Any]:
    att = await my_attempt(session, attempt_id, user, lock=True)
    if not await svc.expire_if_needed(session, att):
        await svc.finalize(session, att, SubmitReason.manual)
    return svc.review(att)


class ViolationIn(BaseModel):
    kind: str = Field(min_length=1, max_length=48, pattern=r"^[a-z0-9_]+$")
    session_id: str = Field(min_length=8, max_length=64)
    meta: dict[str, Any] | None = None


@router.post("/attempts/{attempt_id}/violations")
async def violation(
    attempt_id: uuid.UUID, body: ViolationIn, session: SessionDep, user: CurrentUser
) -> dict[str, Any]:
    att = await my_attempt(session, attempt_id, user, lock=True)
    return await svc.record_violation(session, att, body.kind, body.meta, body.session_id)


# ---------------------------------------------------------------- protected questions


async def _protected_attempt(session: AsyncSession, attempt_id: uuid.UUID, user: User) -> Attempt:
    """The attempt, only while its protected questions may be shown (licence gate)."""
    att = await my_attempt(session, attempt_id, user, lock=True)
    await svc.expire_if_needed(session, att)
    if not protect_svc.active(att):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail={"code": "not_active", "message": "This attempt is not in progress"},
        )
    return att


@router.get("/attempts/{attempt_id}/protect")
async def protect_config(
    attempt_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> dict[str, Any]:
    """The attempt's content key and licence addresses (`drm` None: use the fallback)."""
    att = await _protected_attempt(session, attempt_id, user)
    had = bool(att.protect_key)
    await protect_svc.ensure_key(att)
    out = protect_svc.drm_config(att)
    if not had and att.protect_key:
        await session.commit()
    return out


class ClearKeyIn(BaseModel):
    kids: list[str] = Field(max_length=8)
    type: str | None = None


@router.post("/attempts/{attempt_id}/licence/clearkey")
async def licence_clearkey(
    attempt_id: uuid.UUID, body: ClearKeyIn, session: SessionDep, user: CurrentUser
) -> dict[str, Any]:
    att = await _protected_attempt(session, attempt_id, user)
    return protect_svc.clearkey_licence(att, body.kids)


@router.post("/attempts/{attempt_id}/licence/widevine")
async def licence_widevine(
    attempt_id: uuid.UUID, request: Request, session: SessionDep, user: CurrentUser
) -> Response:
    """Forward the phone's Widevine licence request to Google's test proxy, only while the
    attempt is in progress: a submitted or expired attempt gets no licence."""
    att = await _protected_attempt(session, attempt_id, user)
    if (att.protect_key or {}).get("mode") != "widevine-test":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No Widevine key for this attempt")
    challenge = await request.body()
    if not challenge or len(challenge) > protect_svc.LICENCE_MAX_BYTES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Bad licence request")
    await session.commit()  # let go of the row lock while Google answers
    try:
        code, licence = await anyio.to_thread.run_sync(protect_svc.forward_licence, challenge)
    except OSError as exc:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            detail={
                "code": "licence_unavailable",
                "message": "The licence server is not answering",
            },
        ) from exc
    if code != 200 or len(licence) > protect_svc.LICENCE_MAX_BYTES:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            detail={"code": "licence_refused", "message": f"The licence server answered {code}"},
        )
    return Response(licence, media_type="application/octet-stream")


class ProtectionIn(BaseModel):
    level: str = Field(pattern=r"^(hardware|software|fallback)$")


@router.post("/attempts/{attempt_id}/protection", status_code=204)
async def protection_level(
    attempt_id: uuid.UUID, body: ProtectionIn, session: SessionDep, user: CurrentUser
) -> Response:
    """The device says how it showed the questions; the report keeps the weakest."""
    att = await my_attempt(session, attempt_id, user, lock=True)
    if protect_svc.active(att):
        protect_svc.note_level(att, body.level)
    await session.commit()
    return Response(status_code=204)


@router.get("/attempts/{attempt_id}/review")
async def review(attempt_id: uuid.UUID, session: SessionDep, user: CurrentUser) -> dict[str, Any]:
    att = await my_attempt(session, attempt_id, user, lock=True)  # may auto-submit
    await svc.expire_if_needed(session, att)
    if att.status != AttemptStatus.submitted:
        raise HTTPException(status.HTTP_409_CONFLICT, "Submit the attempt first")
    return svc.review(att)


# ---------------------------------------------------------------- rooms (join codes)


class JoinIn(BaseModel):
    code: str = Field(min_length=6, max_length=8, pattern=r"^[0-9 ]+$")
    # A club's room: the name or team name for its leaderboard (blank = the student's name).
    name: str | None = Field(default=None, max_length=40)


async def _room(session: AsyncSession, code: str) -> ActivityAssignment:
    a = await session.scalar(
        select(ActivityAssignment).where(ActivityAssignment.join_code == code.replace(" ", ""))
    )
    if a is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            detail={"code": "bad_code", "message": "No activity with that code. Check the digits."},
        )
    return a


async def _join_rate_limit(user: User) -> None:
    from datetime import UTC, datetime

    from app.core.redis import get_redis

    r = get_redis()
    key = f"rl:join:{user.id}:{int(datetime.now(UTC).timestamp() // 60)}"
    n = await r.incr(key)
    if n == 1:
        await r.expire(key, 70)
    if n > 20:  # stops guessing codes
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many codes tried, wait a minute"
        )


@router.get("/join/{code}")
async def room_preview(code: str, session: SessionDep, user: CurrentUser) -> dict[str, Any]:
    _student(user)
    await _join_rate_limit(user)
    a = await _room(session, code)
    host = await session.get(User, a.activity.owner_id)
    w = svc.window(a)
    mine = next((t for t in a.targets if t.student_id == user.id), None)
    running = next(
        (
            x.id
            for x in await svc.attempts_of(session, a.id, user.id)
            if x.status == AttemptStatus.in_progress
        ),
        None,
    )
    return {
        "assignment_id": a.id,
        "title": a.activity.title,
        "kind": a.activity.kind,
        "host": host.full_name if host else None,
        "question_count": len(a.activity.questions),
        "time_limit_seconds": a.time_limit_seconds or a.activity.time_limit_seconds,
        "start_at": a.start_at,
        "due_at": a.due_at,
        "instructions": a.instructions,
        "window": w.reason or ("late" if w.late else "open"),
        "open": a.accepting_joins and w.open,
        "joined": await svc.is_target(session, a, user),
        "uses_points": a.activity.uses_points,
        # A club's room asks for a name or team name for its leaderboard.
        "ask_name": a.activity.uses_points,
        "my_name": mine.display_name if mine else None,
        # what the pre-quiz checklist tells the student (a resumed attempt skips it)
        "in_progress_attempt_id": running,
        "max_violations": a.max_violations,
        "require_fullscreen": a.require_fullscreen,
        "require_camera": a.require_camera,
        "protect_questions": a.protect_questions,
    }


@router.post("/join")
async def join(body: JoinIn, session: SessionDep, user: CurrentUser) -> dict[str, Any]:
    """Add the student to a room; they then start it like any other activity."""
    _student(user)
    await _join_rate_limit(user)
    a = await _room(session, body.code)
    removed = await session.scalar(
        select(RoomRemoval.id).where(
            RoomRemoval.assignment_id == a.id, RoomRemoval.student_id == user.id
        )
    )
    if removed is not None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail={"code": "room_removed", "message": "The host removed you from this room"},
        )
    name = _room_name(a, user, body.name)
    if not await svc.is_target(session, a, user):
        if not a.accepting_joins:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail={"code": "room_closed", "message": "This room is not accepting new players"},
            )
        w = svc.window(a)
        if not w.open:
            msg = (
                "This activity has not started yet"
                if w.reason == "not_started"
                else "This activity has ended"
            )
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, detail={"code": w.reason, "message": msg}
            )
        a.targets.append(AssignmentTarget(student_id=user.id, display_name=name))
        await session.commit()
    elif name:
        mine = next((t for t in a.targets if t.student_id == user.id), None)
        if mine is not None and mine.display_name != name:
            mine.display_name = name
            await session.commit()
    return {"assignment_id": a.id, "title": a.activity.title, "display_name": name}


def _room_name(a: ActivityAssignment, user: User, raw: str | None) -> str | None:
    """The name or team name for a club's room leaderboard: friendly, and not someone else's.
    Blank, or a room that is not a club's, means the student's own name is shown."""
    if not a.activity.uses_points or not raw or not raw.strip():
        return None
    name = live_service.clean_nickname(raw)
    if any(
        t.student_id != user.id and t.display_name and t.display_name.lower() == name.lower()
        for t in a.targets
    ):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail={
                "code": "name_taken",
                "message": "That name is taken in this room, pick another",
            },
        )
    return name


class ServerTime(BaseModel):
    now: datetime


@router.get("/time", response_model=ServerTime)
async def server_time() -> ServerTime:
    """Lets the player correct for a wrong phone clock."""
    return ServerTime(now=svc.now())
