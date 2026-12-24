"""Protected questions: each question is drawn on the student's device, encoded to a one-frame
H.264 video, encrypted there with the attempt's content key and played through the browser's DRM
(Encrypted Media Extensions). With hardware DRM (Widevine L1 on most Android phones) screenshots,
screen recordings and Circle to Search show black where the question is. Every other device shows
the question on a split-frame canvas (`src/secure/fallback.ts`): a capture holds about half of it.

Design and browser code from secure-exam (https://github.com/mithun50/secure-exam). The server
hands out the attempt's key and gates the licence: a licence only while the attempt is in progress.

Free modes only (`PROTECT_DRM`):
  widevine-test  Google's public Widevine test servers (signer "widevine_test", credentials
                 published in the Shaka Packager docs). Black screenshots on Android L1 phones.
                 No uptime promise: when they do not answer, the attempt uses the fallback.
  clearkey       Encrypted, but decrypted in software: development and tests.
"""

import base64
import hashlib
import json
import logging
import secrets
import urllib.error
import urllib.request
from typing import Any

import anyio
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from app.core.config import get_settings
from app.models import Attempt, AttemptStatus

log = logging.getLogger(__name__)

SCHEME = "cenc"
# Overridable in tests (monkeypatch).
KEY_SERVER = "https://license.uat.widevine.com/cenc/getcontentkey/widevine_test"
LICENCE_PROXY = "https://proxy.uat.widevine.com/proxy?provider=widevine_test"
SIGNER = "widevine_test"
# Google's published test signing key (not a secret: Shaka Packager docs, tutorials/widevine.rst).
AES_KEY = bytes.fromhex("1ae8ccd0e7985cc0b6203a55855a1034afc252980e970ca90e5202689f947ab9")
AES_IV = bytes.fromhex("d58ce954203b7c9a9a9d467f59839249")
WIDEVINE_SYSTEM_ID = bytes.fromhex("edef8ba979d64acea3c827dcd51d21ed")
KEY_TIMEOUT_S = 6
LICENCE_TIMEOUT_S = 10
LICENCE_MAX_BYTES = 64 * 1024

# How the device showed the questions, weakest first. An attempt keeps the weakest it reported,
# so a phone that fell back halfway shows "fallback" in the report.
LEVELS = ("plain", "fallback", "software", "hardware")


class ProtectError(Exception):
    pass


def sign(request_json: bytes) -> bytes:
    """AES-256-CBC (PKCS#7) of SHA-1 of the request, as Shaka Packager's AesRequestSigner."""
    digest = hashlib.sha1(request_json).digest()  # noqa: S324 - the format asks for SHA-1
    padder = padding.PKCS7(128).padder()
    data = padder.update(digest) + padder.finalize()
    enc = Cipher(algorithms.AES(AES_KEY), modes.CBC(AES_IV)).encryptor()
    return enc.update(data) + enc.finalize()


def key_request_body(content_id: bytes) -> bytes:
    request = json.dumps(
        {
            "content_id": base64.b64encode(content_id).decode(),
            "tracks": [{"type": "SD"}],
            "drm_types": ["WIDEVINE"],
            "protection_scheme": "CENC",
        },
        separators=(",", ":"),
    ).encode()
    return json.dumps(
        {
            "request": base64.b64encode(request).decode(),
            "signature": base64.b64encode(sign(request)).decode(),
            "signer": SIGNER,
        }
    ).encode()


def _pssh_box(data: bytes) -> bytes:
    size = 32 + len(data)
    return (
        size.to_bytes(4, "big")
        + b"pssh"
        + (0).to_bytes(4, "big")
        + WIDEVINE_SYSTEM_ID
        + len(data).to_bytes(4, "big")
        + data
    )


def parse_key_response(text: str) -> dict[str, str]:
    """The key server's answer as {"kid", "key"} (hex) and "pssh" (base64 Widevine PSSH box)."""
    try:
        outer = json.loads(text)
        res = json.loads(base64.b64decode(outer["response"]))
    except (ValueError, KeyError, TypeError) as exc:
        raise ProtectError(f"unexpected key server answer: {text[:200]}") from exc
    if res.get("status") != "OK":
        raise ProtectError(f"key server refused: {res.get('status')}")
    tracks = res.get("tracks") or []
    track = next((t for t in tracks if t.get("type") == "SD"), tracks[0] if tracks else None)
    if not track or not track.get("key_id") or not track.get("key"):
        raise ProtectError("key server returned no key")
    kid = base64.b64decode(track["key_id"])
    key = base64.b64decode(track["key"])
    if len(kid) != 16 or len(key) != 16:
        raise ProtectError("key server returned a key of the wrong size")
    found: dict[str, Any] = next(
        (p for p in track.get("pssh") or [] if p.get("drm_type") in (None, "WIDEVINE")), {}
    )
    if found.get("boxes"):
        pssh = base64.b64decode(found["boxes"])
    elif found.get("data"):
        pssh = _pssh_box(base64.b64decode(found["data"]))
    else:
        raise ProtectError("key server returned no PSSH")
    return {"kid": kid.hex(), "key": key.hex(), "pssh": base64.b64encode(pssh).decode()}


def _post(url: str, body: bytes, content_type: str, timeout: float) -> tuple[int, bytes]:
    req = urllib.request.Request(  # noqa: S310 - fixed https addresses above
        url, data=body, method="POST", headers={"Content-Type": content_type}
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310
            return resp.status, resp.read(LICENCE_MAX_BYTES + 1)
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read(2000)


def fetch_widevine_key() -> dict[str, str]:
    status, body = _post(
        KEY_SERVER, key_request_body(secrets.token_bytes(16)), "application/json", KEY_TIMEOUT_S
    )
    if status != 200:
        raise ProtectError(f"key server error {status}: {body[:200]!r}")
    return parse_key_response(body.decode("utf-8", "replace"))


def forward_licence(challenge: bytes) -> tuple[int, bytes]:
    return _post(LICENCE_PROXY, challenge, "application/octet-stream", LICENCE_TIMEOUT_S)


def mode() -> str:
    return get_settings().protect_drm


def protected(att: Attempt) -> bool:
    """Whether this attempt shows its questions protected (the teacher may exempt a student)."""
    return bool(att.assignment.protect_questions) and att.protection != "plain"


def active(att: Attempt) -> bool:
    return att.status == AttemptStatus.in_progress and protected(att)


def drm_config(att: Attempt) -> dict[str, Any]:
    """What the browser needs: the attempt's key (to encrypt on the device) and where to get the
    licence. `drm` None = show the fallback (no key server answer, or no protection here)."""
    key = att.protect_key or {}
    if not key.get("kid"):
        return {"mode": "fallback", "drm": None}
    base = f"/attempts/{att.id}/licence"  # under /api/v1, as the browser calls it
    if key.get("mode") == "clearkey":
        drm: dict[str, Any] = {
            "scheme": SCHEME,
            "order": ["clearkey"],
            "systems": {"clearkey": {"url": f"{base}/clearkey"}},
        }
    else:
        drm = {
            "scheme": SCHEME,
            "order": ["widevine"],
            "systems": {
                # hardware only: software Widevine (desktop Chrome, L3 phones) can be captured,
                # so those devices take the fallback instead
                "widevine": {
                    "url": f"{base}/widevine",
                    "robustness": ["HW_SECURE_ALL", "HW_SECURE_DECODE"],
                }
            },
        }
    return {
        "mode": key["mode"],
        "kid": key["kid"],
        "key": key["key"],
        "pssh": key.get("pssh"),
        "drm": drm,
    }


async def ensure_key(att: Attempt) -> None:
    """Give the attempt its content key once (kept for reloads and other devices)."""
    if att.protect_key and att.protect_key.get("kid"):
        return
    if mode() == "clearkey":
        att.protect_key = {
            "mode": "clearkey",
            "kid": secrets.token_hex(16),
            "key": secrets.token_hex(16),
        }
        return
    try:
        got = await anyio.to_thread.run_sync(fetch_widevine_key)
    except (OSError, ProtectError) as exc:
        # Google's test servers are best effort: this load uses the fallback; the next one asks again
        log.warning("widevine test key server: %s", exc)
        return
    att.protect_key = {"mode": "widevine-test", **got}


def clearkey_licence(att: Attempt, kids: list[str]) -> dict[str, Any]:
    key = att.protect_key or {}
    if key.get("mode") != "clearkey" or not key.get("kid"):
        return {"keys": [], "type": "temporary"}
    kid = bytes.fromhex(key["kid"])
    want: set[bytes] = set()
    for k in kids:
        try:
            want.add(base64.urlsafe_b64decode(k + "=" * (-len(k) % 4)))
        except ValueError:
            continue
    if kid not in want:
        return {"keys": [], "type": "temporary"}

    def b64url(b: bytes) -> str:
        return base64.urlsafe_b64encode(b).decode().rstrip("=")

    return {
        "keys": [{"kty": "oct", "kid": b64url(kid), "k": b64url(bytes.fromhex(key["key"]))}],
        "type": "temporary",
    }


def note_level(att: Attempt, level: str) -> None:
    """Keep the weakest protection the device reported (never overrides a teacher's "plain")."""
    if level not in LEVELS or level == "plain" or att.protection == "plain":
        return
    if att.protection is None or LEVELS.index(level) < LEVELS.index(att.protection):
        att.protection = level
