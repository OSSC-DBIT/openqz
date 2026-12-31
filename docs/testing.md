# Testing

OpenQZ is tested at five layers. CI runs all of them on every pull request; a red check blocks the merge.

| Layer | Tool | Where | Count (2026-12-24) |
| --- | --- | --- | --- |
| Backend unit + API | pytest, httpx | `backend/tests/` | 200 tests, 92% line coverage (CI gate: 85%), about 8 minutes |
| Frontend unit | Vitest, Testing Library, happy-dom | `frontend/src/test/` | 97 tests |
| Browser journeys | Playwright (desktop Chrome + Pixel 7) | `frontend/e2e/` | Run locally before every pull request; GitHub Actions runs them only by hand (Actions, CI, Run workflow). 70 tests in 16 spec files (33 journeys and feature checks, 10 security checks, 18 axe checks including dark mode, 3 guide tests, 6 screen-size tests) x 2 devices: 140 runs, 9 skipped by design (the screen-size tests and one live-game test run on the desktop project only; the security-headers and CSP checks run only against a production build). The password-reset journey also skips locally without Mailpit or email, but fails in CI. |
| Accessibility | axe-core in Playwright (WCAG 2.1 AA) | `frontend/e2e/a11y.spec.ts` | landing page, login, the Privacy Policy and Terms of Use pages, student home, join page, the pre-quiz checklist and the offline pause screen (also in dark mode), the checklist's camera step, the player with the camera thumbnail and the camera gate (light and dark), the checklist's protected-questions note and the protected player with letter tiles (light and dark), create dialog with class picker, faculty library, faculty home (and its quick-create tile); in **dark mode** again: landing page, login, student home, join, faculty home, library, reports, an assignment report, the editor, and the admin dashboard, users, sections, imports and audit log |
| Load | k6 | `tests/load/student-exam.js` | see [performance.md](performance.md) |
| Security | OWASP ZAP baseline, pip-audit, pnpm audit | CI + `docs/reports/` | see [security.md](security.md) |

## Running them

```bash
# backend (uses the openqz_test database in the dev stack)
docker compose -f compose.yaml -f compose.dev.yaml run --rm --no-deps migrate pytest --cov=app
docker compose -f compose.yaml -f compose.dev.yaml run --rm --no-deps migrate sh -c "ruff check . && ruff format --check . && mypy app"

# frontend
cd frontend && pnpm lint && pnpm typecheck && pnpm test

# browser journeys: the dev stack must be running and seeded
bash scripts/seed_demo.sh http://localhost:8088
cd frontend && pnpm exec playwright install chromium && pnpm test:e2e
```

Browser journeys read `E2E_BASE_URL` (default `http://localhost:8088`), `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`, and the test accounts created by the seed script (`faculty@openqz.dev`, `student@openqz.dev`). The password-reset journey reads real emails from Mailpit (`E2E_MAILPIT_URL`, default `http://localhost:8025`) and skips itself when Mailpit is not running.

## What the tests cover

**Backend** (`backend/tests/`)

| File | Covers |
| --- | --- |
| `test_auth.py` | email login (case-insensitive), lockout, refresh rotation and reuse detection, logout, forced password change, RBAC |
| `test_google.py` | Google ID token checks: signature, audience, issuer, expiry, verified email, domain allow-list, unknown email, account linking, temp password cancelled |
| `test_admin.py` | users, password reset, deactivate, departments / sections / subjects / faculty mapping |
| `test_imports.py` | header aliases, row errors (missing, invalid, duplicate USN or email, email owned by someone else), XLSX, manual column mapping, idempotent re-import, credential PDF |
| `test_grading.py` | every question type, partial credit, blank alternatives, case sensitivity, key never leaks |
| `test_activities.py` | editor validation, reorder, apply-to-all, duplicate, permissions, full teach / attempt / grade / review loop, release modes, activity timer, sweeper, question timers and linear mode, violations auto-submit, windows / late / unlimited attempts, shuffle, polls, flashcards, image sniffing |
| `test_extras.py` | rubrics, forgot / reset password, throttling, email notifications, audit log, class context (department locked, sections taught only), Excel export contents |
| `test_integrity.py` | integrity event ingest and listing |
| `test_checklist.py` | a new attempt needs the checklist and Do Not Disturb (No cannot start, resuming asks nothing), the answer shows in the report, the attempt view, CSV and Excel; `offline` events are logged but never counted; an event sent again with the same `eid` counts once |
| `test_camera.py` | camera proctoring is off by default; a camera quiz refuses a start without `camera_ready` (resuming asks nothing; switching it off works); a phone, another person, the camera off, clipboard, second screen and small window count, the other camera checks and dev tools / automation do not; two phones put the attempt in *review first* in the report, the attempt view (with reasons) and the CSV; the risk trees (absences merged, durations capped, more suspicious never scores lower) |
| `test_protect.py` | protected questions: off by default (no key, 403); ClearKey gives the attempt one key (the same after a reload) and a licence only for that key, only to its student, only while in progress; the licence addresses match the routes; the device's level keeps the weakest and only the teacher sets plain; the teacher's plain text before and during the attempt (only the owner, only students of the activity); Google's Widevine test servers faked: signed key request, PSSH, licence forwarded, 502 on refusal; key server down means fallback; key answer parsing |
| `test_unblock.py` | unblock reopens only submit-closed answers, gives blocked time back, resets warnings, audit entry, report flags; refused for manual submits, newer attempts, students and other teachers |
| `test_idor.py` | every route that takes an id, tried as the wrong person: another teacher, another student, students and clubs on staff routes, faculty on admin routes, a plain admin on super-admin powers, a live-game token on another game, missing and malformed ids; nothing changes |
| `test_privacy.py` | sign-in needs the privacy tick (after the password check), saves when and which version with an audit row, no tick needed again, a new policy version asks again, admins see it |
| `test_encryption.py` | emails and phones stored as ciphertext with keyed hashes, sign-in and search still work, uniqueness ignores case, tampering and a wrong key are detected, production needs `DATA_KEY`, masked failed sign-ins, import rows encrypted |
| `test_images.py` | a phone photo becomes a small upright WebP without EXIF, small graphics and animations kept, giant or broken images refused, uploads store the small file, nginx hand-off header with `MEDIA_ACCEL`, `optimize-media` shrinks older images |
| `test_room_removal.py` | the host takes a student out of a room (running attempt submitted, report keeps it, code refuses them), lets them back in (one attempt still one), only the host may, class assignments are not rooms |
| `test_rooms.py` | hosting a room, preview and join by code, wrong / closed / rotated codes, start window, join rate limit (429), club rules (rooms only, no classes), admin creates club accounts, a club's room report is a leaderboard (most points, then less time taken, `rank`; the CSV follows) while a teacher's room stays in name order, club activities count in points (`uses_points` on the activity, assignment, attempt and home list; exports say points), a club room asks for a name or team name (unique, friendly, changeable; in the report, players list and CSV), a teacher's room ignores it, a club gives a question any points up to 1000 (custom and apply-all) while a teacher stays at 100 marks |
| `test_live.py` | a full live game with a student and a guest (phones never see the question or the key early), host-only moves, guests off by default, removing a player, late answers refused, fun scoring keeps no marks, the points formula and its worked example (875), the answer shows 2 s after everyone still in the game answered or at time up if sooner (`reveal_at`), same-name players, a club's game counts the points set per question (no "just for fun"), signed-in players pick a free team name, instructions on the phones and changed in the lobby (version bumped, host only), the club speed option (10 points after 5 s of 20 gives 8.75; `speed_factor`) |
| `test_admin_data.py` | admin deletes for good (person, activity, assignment results): impact preview, name typed out, password again, wrong-password lock (429), no self-delete, cascades, audit entries, other roles refused |
| `test_org_delete.py` | admin deletes departments, sections and subjects: admin only, impact preview, section refused while its work has attempts, department only when empty, subject takes its teacher mappings, audit entries |
| `test_question_import.py` | Google Form page parsing (types, no key, left-out items), only Google Forms addresses are ever fetched, spreadsheet rows (CSV and Excel: types, keys, marks, timers), pasted text blocks, preview endpoints (roles, size limit), bulk add (all or nothing, ownership, locked once attempted) |
| `test_review_fixes.py` | activity with live games is archived on delete; spreadsheet-safe cells and download names for non-Latin titles; a teacher assigns only to students of their sections; one section per year; odd input refused cleanly (time without a zone, nulls, unknown subject, wrong answer shape); marking messages say marks; integrity events only for own attempts; import matches usernames whatever their case; the sweeper submits once under the row lock; an attempt open on a second device counts one warning |
| `test_features.py` | user details, several departments, student section; scheduled start (not started, emails once); instructions; admin statistics and CSV / Excel export; API docs closed in production; reset rate limit; questions locked after a start; integrity events per teacher; new deadline reaches running attempts; key hidden while a blocked student may be let back in; resume after unpublish; same-name live players; cross-origin headers and strict CORS |

**Browser** (`frontend/e2e/`)

| Spec | Journey |
| --- | --- |
| `features.spec.ts` | scheduled activity shows as not started and instructions are read before starting; join code on the sign-in page; admin adds a teacher in two departments and sees the statistics (Excel download); question timer moves on by itself; other browsers are asked to switch; custom time on the clock and the dark-mode answer box; admin deletes a person for good (wrong password refused); admin changes the correct answer with the Correct button and the report shows it; admin deletes a section, a subject and a department, each asked twice (a department with sections is refused) |
| `journeys.spec.ts` | admin dashboard / users / imports; student first sign-in with forced password change; wrong password message |
| `quiz-loop.spec.ts` | teacher creates from the type grid and picks a class, builds MCQ + True/False + open question with rubric, assigns (class pre-selected); student on a phone gets a tab-switch warning, answers with tap and keyboard, sees instant feedback, submits; teacher grades by rubric, downloads Excel; student sees marks per criterion |
| `rooms.spec.ts` | faculty hosts a room (code, QR); a student from another class tries a wrong code, joins and finishes on a phone; live joined / finished count; stop new joins turns a late student away; a club organiser creates (no class picker) and hosts a room |
| `checklist-offline.spec.ts` | Start is blocked until Do Not Disturb is Yes and the box is ticked; a dropped connection pauses the quiz, keeps and resends the answer, and is no warning; a reload offline waits instead of signing out; a failed submit shows its reason in the dialog and Try again submits |
| `camera-guards.spec.ts` | with Chrome's fake camera: a camera quiz cannot start until the camera sees the student (and Not now turns it off); the server refuses a start without the camera; the player turns the camera on again by itself, a stopped camera hides the questions and is a warning, Turn on the camera brings it back; two phones put the attempt in *review first*; paste and right-click are blocked and are warnings; a window much smaller than the screen is a warning; a second screen blocks the start |
| `protected.spec.ts` | protected questions play as ClearKey-encrypted H.264 video (key session on the video, a frame decoded), the question and option text never enter the page, tiles say A and B, the licence closes after the submit; without EME the split-frame canvas is used and its frames alternate, and the report shows *fallback*; the checklist says how well the device protects them; a teacher's plain text shows ordinary text; the share dialog marks camera proctoring and protected questions **Beta** (both off by default) and ticking one saves it. The black capture itself needs hardware Widevine: check it by hand on an Android phone with `PROTECT_DRM=widevine-test` over HTTPS |
| `fullscreen.spec.ts` | leaving full screen gives a warning and hides the questions until the student presses Enter full screen |
| `unblock.spec.ts` | student hits the warning limit, teacher unblocks with extra minutes from the report, the waiting student continues |
| `password-reset.spec.ts` | forgot password email via Mailpit, reset, sign in, link is single use |
| `live.spec.ts` | a live game across three browsers: the teacher starts it from the share dialog (guests allowed), a signed-in student enters the code in the normal join box (forwarded to the live game), a guest joins from `/live` with a nickname; the phones show only the answer tiles; automatic reveal when everyone answered; Correct / Not this time on the phones; leaderboard, next question, podium (1st and 2nd place), results page; axe on the lobby, the guest join page and the tiles |
| `responsive.spec.ts` | 18 screens, plus the checklist's camera step, the player with the camera on and the camera gate, (landing page, sign-in, the Privacy Policy and Terms of Use, every admin page, faculty home, library, reports, editor, report, student home, join, quiz player, review) at 320, 375, 768, 1024, 1366, 1920 and 2560 px: no page may be wider than the window; failures name the elements that stick out. On the admin pages and the Reports list, tables must also fit without scrolling inside their own box. The player is loaded once and resized, because reloads count as warnings. |
| `guides.spec.ts` | the student, faculty and admin guides open without signing in, draw their Mermaid flow diagrams under the site CSP with no console errors, and do not scroll sideways |
| `import-questions.spec.ts` | teacher opens Import, a link that is not a Google Form is refused, pastes three questions, taps the answers one of them lacked, adds all three and sees them in the editor; the review screen passes axe and fits 320 px |
| `a11y.spec.ts` | no serious or critical WCAG 2.1 AA violations |

## Design review screenshots (no backend needed)

`frontend/e2e/shots.mjs` and `shots-flows.mjs` take screenshots of the main screens at watch (240 px), phone, tablet, desktop and wide sizes, in light or dark mode. With `MOCK=1` they answer the API from `e2e/mock-api.mjs`, so only the Vite server has to run:

```bash
cd frontend && pnpm exec vite --port 5199 &
MOCK=1 SIZES=watch,phone,tablet,desktop node e2e/shots.mjs http://localhost:5199 /tmp/shots faculty /faculty /faculty/library
SIZES=phone,desktop DARK=1 node e2e/shots-flows.mjs http://localhost:5199 /tmp/shots   # editor, import, assign, player, join
node e2e/overflow.mjs http://localhost:5199 student 240 /student                       # names what sticks out
```

They print `OVERFLOW` for any screen wider than its window. They are a review aid, not part of the test suite.

## Walkthrough recordings

`node scripts/record_walkthrough.mjs` drives the real UI and records one WebM clip per scene, with captions and a visible pointer, into `recordings/<date-time>/` (git-ignored), plus `index.html` to play them in order. Each run imports a new teacher and three students into a new CSE Sem 5 section, so it can be repeated. Scenes: admin imports, faculty builds and assigns, student takes the quiz on a phone, marking and releasing, student review, a live join-code room (teacher and student recorded side by side), admin logs. Full screen is simulated in the recording browser (real full screen shrinks the emulated phone screen in the video). The demo users it creates stay in the database.

**One narrated video.** Three more steps turn the clips into a single film with title cards, a voice-over and background music:

```bash
pip install edge-tts
python scripts/walkthrough_voice_online.py recordings/<date-time>     # realistic online voice (Microsoft Edge neural, free)
node scripts/make_walkthrough_video.mjs recordings/<date-time>        # -> OpenQZ-walkthrough.mp4, 1920x1080
```

The narration lives in `scripts/walkthrough_narration.json` (one text per scene, plus the voice). The default voice is `en-IN-NeerjaExpressiveNeural`; pass another as the second argument (`edge-tts --list-voices`). The text is sent to Microsoft's speech service. Offline alternative: `powershell -File scripts/walkthrough_voice.ps1 -OutDir recordings/<date-time>` (Windows voices, more robotic). The builder plays the clips in the browser engine onto a canvas, adds the voice and an original generated music track that dips under the voice, and records it in real time (about as long as the video), so no video editor is needed.

```mermaid
flowchart LR
    A["Admin imports<br/>faculty, students, mapping"] --> B["Faculty: first sign-in,<br/>build and assign a quiz"]
    B --> C["Student (phone): take it"]
    C --> D["Faculty: mark, release, export"]
    D --> E["Student: marks and review"]
    E --> F["Room: host shows code,<br/>student joins live"]
    F --> G["Admin: integrity and audit logs"]
```

## Conventions

- Browser specs build their own class, faculty and student with `seedClass()` from `e2e/helpers.ts`.
- Tests create their own data with unique names; never depend on order between test files.
- Backend tests truncate every table after each test.
- Every bug fix comes with a test that fails without the fix.
