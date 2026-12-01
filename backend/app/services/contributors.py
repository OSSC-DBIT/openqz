"""People who built OpenQZ, read from the repository's contributor list on GitHub.

Fetched twice a day by the worker and stored (table `site_cache`), so the landing page never
waits on GitHub and visitors' browsers never talk to it: each avatar is stored as a small
image inside the saved list. Bots and AI assistants are left out."""

import base64
import json
import urllib.error
import urllib.request
from datetime import UTC, datetime, timedelta
from typing import Any

import anyio
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import SiteCache

KEY = "contributors"
STALE_AFTER = timedelta(hours=12)
MAX_PEOPLE = 60
AVATAR_PX = 96
MAX_AVATAR_BYTES = 200 * 1024
# Not people: automation accounts and AI coding assistants.
# "osscdbit" is the club's own shared account (github.com/osscdbit), not a person.
EXCLUDED_WORDS = (
    "claude",
    "copilot",
    "dependabot",
    "github-actions",
    "renovate",
    "codex",
    "devin",
    "osscdbit",
)
# Faculty advisors shown on the landing page: GitHub handles, whose pictures are kept the same
# way as the contributors' (they may not have committed to the repository).
ADVISORS = ("dijju", "Bharatha375")


def is_person(row: dict[str, Any]) -> bool:
    login = str(row.get("login") or "").lower()
    if not login or row.get("type") != "User":
        return False
    return not login.endswith("[bot]") and not any(w in login for w in EXCLUDED_WORDS)


def _get(url: str, *, accept: str = "application/vnd.github+json", limit: int = 2_000_000) -> bytes:
    s = get_settings()
    headers = {"Accept": accept, "User-Agent": "OpenQZ"}
    if s.github_token:
        headers["Authorization"] = f"Bearer {s.github_token}"
    req = urllib.request.Request(url, headers=headers)  # noqa: S310 - fixed https hosts below
    with urllib.request.urlopen(req, timeout=15) as resp:  # noqa: S310
        return bytes(resp.read(limit + 1)[:limit])


def _avatar_data(url: str) -> str | None:
    """Download a GitHub avatar as a small data: URI, or None when it cannot be had."""
    if not url.startswith("https://avatars.githubusercontent.com/"):
        return None
    try:
        sep = "&" if "?" in url else "?"
        data = _get(f"{url}{sep}s={AVATAR_PX}", accept="image/*", limit=MAX_AVATAR_BYTES)
    except (urllib.error.URLError, OSError):
        return None
    kind = "png" if data[:4] == b"\x89PNG" else "jpeg"
    return f"data:image/{kind};base64,{base64.b64encode(data).decode()}"


def fetch_advisors(logins: tuple[str, ...] = ADVISORS) -> list[dict[str, Any]]:
    """Blocking: run in a thread. The picture and profile name of each advisor's GitHub account.

    An advisor whose profile cannot be read is left out (the page then shows initials)."""
    out = []
    for login in logins:
        try:
            profile = json.loads(_get(f"https://api.github.com/users/{login}"))
        except (urllib.error.URLError, ValueError, OSError):
            continue
        if not isinstance(profile, dict):
            continue
        out.append(
            {
                "login": login,
                "name": (str(profile.get("name") or "").strip() or login)[:80],
                "avatar": _avatar_data(str(profile.get("avatar_url") or "")),
                "url": f"https://github.com/{login}",
            }
        )
    return out


def merge_advisors(
    fresh: list[dict[str, Any]], cached: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Fresh advisors, keeping what we had when a fetch came back short.

    An advisor missing from the fresh list keeps the cached entry, and a fresh entry whose
    picture could not be downloaded keeps the cached picture."""
    old = {str(a.get("login")): a for a in cached if isinstance(a, dict)}
    merged = {}
    for a in fresh:
        login = str(a.get("login"))
        prev = old.get(login)
        if prev and not a.get("avatar") and prev.get("avatar"):
            a = {**a, "avatar": prev["avatar"]}
        merged[login] = a
    for login, prev in old.items():
        merged.setdefault(login, prev)
    order = {name: i for i, name in enumerate(ADVISORS)}
    return sorted(merged.values(), key=lambda a: order.get(str(a.get("login")), len(order)))


def fetch_contributors(repo: str) -> list[dict[str, Any]]:
    """Blocking: run in a thread. Raises on any network or GitHub problem."""
    rows = json.loads(_get(f"https://api.github.com/repos/{repo}/contributors?per_page=100"))
    people = []
    for row in [r for r in rows if isinstance(r, dict) and is_person(r)][:MAX_PEOPLE]:
        login = str(row["login"])
        name = login
        try:
            profile = json.loads(_get(f"https://api.github.com/users/{login}"))
            name = str(profile.get("name") or "").strip() or login
        except (urllib.error.URLError, ValueError, OSError):
            pass  # the login is a fine name
        if any(w in name.lower() for w in EXCLUDED_WORDS):
            continue
        avatar = _avatar_data(str(row.get("avatar_url") or ""))
        people.append(
            {
                "login": login,
                "name": name[:80],
                "avatar": avatar,
                "url": f"https://github.com/{login}",
                "contributions": int(row.get("contributions") or 0),
            }
        )
    return people


async def stored(session: AsyncSession) -> tuple[list[dict[str, Any]], datetime | None]:
    people, _advisors, updated_at = await stored_all(session)
    return people, updated_at


async def stored_all(
    session: AsyncSession,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]] | None, datetime | None]:
    """Contributors, advisors (None while never fetched) and when the copy was saved."""
    row = await session.get(SiteCache, KEY)
    if row is None:
        return [], None, None
    advisors = row.value.get("advisors")
    return (
        list(row.value.get("people", [])),
        list(advisors) if isinstance(advisors, list) else None,
        row.updated_at,
    )


async def refresh(session: AsyncSession, *, force: bool = False) -> int:
    """Fetch and store the lists. A failed fetch keeps the lists we already have.

    Returns the number of people stored, or -1 when nothing was fetched."""
    repo = get_settings().github_repo
    row = await session.get(SiteCache, KEY)
    fresh = row is not None and datetime.now(UTC) - row.updated_at < STALE_AFTER
    # a copy saved before advisors existed has none: fetch it even though it is fresh
    has_advisors = row is not None and isinstance(row.value.get("advisors"), list)
    if not repo or (fresh and has_advisors and not force):
        return -1
    try:
        people = await anyio.to_thread.run_sync(fetch_contributors, repo)
    except (urllib.error.URLError, ValueError, OSError):
        return -1
    try:
        advisors = await anyio.to_thread.run_sync(fetch_advisors)
    except (urllib.error.URLError, ValueError, OSError):
        advisors = []
    if row is not None:
        # a short or pictureless fetch must not erase the advisors and pictures we had
        advisors = merge_advisors(advisors, list(row.value.get("advisors") or []))
    value = {"people": people, "advisors": advisors}
    if row is None:
        session.add(SiteCache(key=KEY, value=value, updated_at=datetime.now(UTC)))
    else:
        row.value = value
        row.updated_at = datetime.now(UTC)
    await session.commit()
    return len(people)
