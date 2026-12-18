"""Review risk for an attempt, from its integrity events (camera checks and leaving the page).

The camera checks run on the student's device (`frontend/src/proctor/`, from the
quiz-proctor-vision project) and send small events such as `cam_phone` or `cam_look_down` with
`meta.ms`. The score is worked out here, on the server, from those events: one worked out on the
device could be changed by the student.

The trees in `proctor_trees.json` are hand-written from published research (not trained), and
every split sends a higher value to the riskier side, so more suspicious behaviour never lowers
the score. The score orders attempts for a teacher to look at; it never submits or marks anything
by itself (only the counted warnings in `attempt_service.record_violation` do that).
"""

import json
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

_SPEC: dict[str, Any] = json.loads((Path(__file__).with_name("proctor_trees.json")).read_text())
TREES: dict[str, dict[str, Any]] = _SPEC["trees"]

# Page events that mean the student left the quiz; ones this close together are one absence
# (a call: hidden, full-screen exit and reload together).
LEAVE_KINDS = frozenset(
    {"visibility_hidden", "focus_lost", "page_reloaded", "fullscreen_exit", "small_window"}
)
SAME_ABSENCE_S = 10.0


@dataclass(frozen=True)
class Event:
    kind: str
    at: datetime
    meta: dict[str, Any] | None = None

    @property
    def seconds(self) -> float:
        """How long it lasted, from `meta.ms` or `meta.seconds` (0 when not reported)."""
        m = self.meta or {}
        for key, scale in (("ms", 1000.0), ("seconds", 1.0)):
            v = m.get(key)
            if isinstance(v, int | float) and not isinstance(v, bool) and v > 0:
                return min(float(v) / scale, 6 * 3600.0)
        return 0.0


def _walk(node: dict[str, Any], x: dict[str, float]) -> dict[str, Any]:
    while "value" not in node:
        node = node["yes"] if x.get(node["feature"], 0) >= node["threshold"] else node["no"]
    return node


def band(r: float) -> str:
    bands = _SPEC["bands"]
    if r >= bands["review_first"]:
        return "review_first"
    return "worth_a_look" if r >= bands["worth_a_look"] else "ok"


def explain(x: dict[str, float]) -> dict[str, Any]:
    """The score (0..1), its band and every area's vote with its reason."""
    leaves = {area: _walk(t, x) for area, t in TREES.items()}
    votes = [leaf["value"] for leaf in leaves.values()]
    c = _SPEC["combine"]
    r = c["mean_weight"] * sum(votes) / len(votes) + c["max_weight"] * max(votes)
    return {
        "risk": round(r, 2),
        "band": band(r),
        "reasons": [
            {"area": area, "vote": leaf["value"], "reason": leaf["note"]}
            for area, leaf in sorted(leaves.items(), key=lambda kv: -kv[1]["value"])
        ],
    }


def absences(events: list[Event]) -> list[float]:
    """One entry per absence from the quiz page: its length in seconds (0 when not reported)."""
    out: list[float] = []
    last: float | None = None
    for e in sorted((e for e in events if e.kind in LEAVE_KINDS), key=lambda e: e.at):
        t = e.at.timestamp()
        if last is None or t - last > SAME_ABSENCE_S:
            out.append(0.0)
        out[-1] = max(out[-1], e.seconds)
        last = t + e.seconds
    return out


def features(events: list[Event], minutes: float) -> dict[str, float]:
    """Every feature the trees use. Answer timing (`slow_correct_hard`) is not measured yet."""

    def count(k: str) -> int:
        return sum(1 for e in events if e.kind == k)

    def secs(k: str) -> float:
        return round(sum(e.seconds for e in events if e.kind == k), 1)

    def per30(n: int) -> float:
        return round(n * 30 / max(minutes, 1.0), 2)

    away = absences(events)
    return {
        "phone_seen": count("cam_phone"),
        "multi_face_events": count("cam_faces"),
        "talking_seconds": secs("cam_talking"),
        "hand_up_events": count("cam_hand"),
        "no_face_seconds": secs("cam_no_face"),
        "poor_light_seconds": secs("cam_poor_light"),
        "look_down_per_30m": per30(count("cam_look_down")),
        "glance_bursts": count("cam_glances"),
        "look_away_per_30m": per30(count("cam_look_away")),
        "camera_off": count("cam_off"),
        "away_count": len(away),
        "away_seconds_total": round(sum(away), 1),
        "longest_away_s": round(max(away, default=0.0), 1),
        "offline_seconds": secs("offline"),
        "slow_correct_hard": 0,
        "minutes": round(minutes, 1),
    }


def review(events: list[Event], started_at: datetime, ended_at: datetime) -> dict[str, Any]:
    """What the teacher sees: the explained score plus the counts behind it."""
    minutes = max((ended_at - started_at).total_seconds() / 60, 0.0)
    x = features(events, minutes)
    out = explain(x)
    out["features"] = x
    return out
