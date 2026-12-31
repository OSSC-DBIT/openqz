# AGENTS.md

Instructions for AI coding agents (and new contributors) working on OpenQZ. Read this before changing code. Humans: [CONTRIBUTING.md](CONTRIBUTING.md) has the workflow; this file has the rules and the commands.

## What OpenQZ is

A quiz and assignment platform for Don Bosco Institute of Technology (OSSC). Product direction: follow **Wayground's** pages, flows and settings (formerly Quizizz), with OpenQZ's own branding and **no AI features** (no generated questions, answers, marking or chat; the on-device camera checks below are plain computer vision and were asked for). It is a **PWA only** (no native app).

Roles: `admin`, `faculty`, `student`, `club` (club organisers host rooms only).

## Product rules (do not break these)

| Rule | Detail |
| --- | --- |
| Marks, not points | Every user-facing text says **marks** / **marks obtained**. Never "points" or "score" in the UI, emails, exports or docs. (`score` is fine as an internal field name.) Two exceptions: the live game's speed **points** (`live_service.points_for`), and **clubs**, whose activities (`activities.uses_points`) say **points** everywhere; pick the word with `unitOf()` in `components/units.ts` (server exports: `results.unit_words`). A club's question may be worth up to 1000 points (`POINTS_MAX`, **Custom...** in `PointsSelect.tsx`), a teacher's up to 100 marks (`MARKS_MAX`, `activities._check_worth`). The formulas are explained in `live/PointsRule.tsx` and the faculty guide: change them with the code. |
| One attempt per student | No retakes and no "Try again". `start` refuses a second attempt (`already_taken`). A teacher reopens a violations auto-submit with **Unblock**. `max_attempts` exists only for the load-test seed. |
| Live games | Host-paced: the host screen shows the question, phones only the options (`/live`, `/live/play/:id`, `/live/host/:id`). Never send the question text or the key to phones before the reveal. Host chooses scoring (`marks_speed`, `marks`, `fun`) and `allow_guests`; guests use the `X-Live-Player` token, never an account. The host screen reveals by itself at `question.reveal_at` (time up, or 2 s after everyone answered), worked out on the server. |
| Club leaderboards | A club organiser's room report is ordered by points, then time taken (`results.leaderboard_key`, `ranked`, `rank`). Club rooms and club live games ask for a name or team name at the code join (`assignment_targets.display_name`, live `nickname`). Teachers' reports stay in name order. |
| Classes | Teachers pick **Branch, then semesters and sections**, only from sections mapped to them (`faculty_assignments`). Picks may span branches. Clubs pick no classes. |
| Full screen | Assignments have `require_fullscreen` (default on). The player hides questions until full screen, except where the browser has no full screen (iPhone). Leaving full screen is a warning. |
| Pre-quiz checklist | Every new attempt starts through `PreQuizChecklist.tsx`; `start` refuses a new attempt unless `checklist_accepted` and `dnd_confirmed` are true (409 `checklist_required` / `dnd_required`). Browsers cannot detect Do Not Disturb or block a call: the student declares it, the answer is shown to the teacher, and a call that covers the quiz still counts as a warning. Do not add a grace period for calls (decided against). API clients and tests that start attempts send `READY` (`tests/conftest.py`) or the same body. |
| Camera proctoring | Per assignment, `require_camera` (default off). The checklist turns the camera on and Start needs it running and calibrated; `start` refuses a new attempt without `camera_ready` (409 `camera_required`). The checks run on the student's device (`src/proctor/`, copied from [quiz-proctor-vision](https://github.com/OSSC-DBIT/quiz-proctor-vision): keep them in step) and never send video or pictures; never add uploads of frames. Only `cam_phone`, `cam_faces` and `cam_off` are warnings; the other `cam_*` kinds are review only (`attempt_service.CAMERA_REVIEW_ONLY`), because gaze and head checks are noisy. The review score is worked out on the server (`services/proctor_risk.py` + `proctor_trees.json`), never trusted from the device, and never submits or marks anything by itself. |
| Protected questions | Per assignment, `protect_questions` (default off; design and browser code in `src/secure/` from [secure-exam](https://github.com/mithun50/secure-exam): keep them in step). Questions are drawn, encoded and encrypted on the device and played through EME; the page never holds the question or option text, and tiles show A, B, C. **Free DRM only** (decided): `PROTECT_DRM=widevine-test` (Google's public test servers: black captures on Android L1, no uptime promise) or `clearkey` (dev). No paid provider, no PlayReady or FairPlay for now (no free licence server). Every other device and every failure **must fall back** to the split-frame canvas, never a blank or broken question. Licences only while the attempt is in progress (`services/protect.py`). A teacher's **Plain text** (`plain_questions`) is the screen-reader accommodation. |
| Quiz guards | `useIntegrity.ts` blocks copy, cut, paste, drop and right-click (`clipboard`, `context_menu`, mouse only) and reports a second screen (`second_screen`, also blocks the start) and a small or split window for 3 s (`small_window`, `guards.ts`): all warnings. `devtools` and `automation` are logged only (`NOT_COUNTED`): easy to fake, easy to set off by accident. |
| Connection drops | The player pauses (never errors or signs out) while the server cannot be reached (`src/api/connection.ts`, `retrying`). A dropped connection is never a warning (`attempt_service.NOT_COUNTED`, kind `offline`); integrity events made offline are queued and still count. The quiz timer is the server's and keeps running. |
| Integrity | Tab or app switch, Back, reload, full-screen exit and the same attempt open in a second tab or device (`X-Player-Session`, `play.note_player_session`) are counted on the server; auto-submit at the assignment's limit. Browsers cannot block screenshots outside DRM; do not add watermarks or other "screenshot blocking" tricks (decided against). The only capture protection is **Protected questions** below. |
| Sign-in | Email + password, and Google for imported users only (`GOOGLE_CLIENT_ID`). The sign-in page works only in Chrome, Safari and Edge (`src/browser.ts`); other browsers see a note to switch. Only the sign-in page checks. On phones a Chromium browser must carry the "Google Chrome" or "Microsoft Edge" brand (`navigator.userAgentData`); browser tests pass because `navigator.webdriver` is set. |
| Answer keys | Never send keys or rubrics to students before review rules allow it (`grading.strip_key`). |
| Importing questions | Editor, **Import**: a public Google Form link, a spreadsheet or pasted text (`services/question_import.py`). Plain parsers, no AI. The server fetches only `docs.google.com/forms` and `forms.gle`; never widen that to an address a user types. A form never gives its answer key, so the review screen makes the teacher mark it. |
| Admins | `users.is_superadmin`: a super admin has every power; a plain admin cannot manage admin accounts, read the audit log or use `admin_data` (permanent deletes). Guard those with `SuperAdminUser`, everything else with `AdminUser`. |
| Contributors | The landing page list comes from `GITHUB_REPO` through `services/contributors.py`: fetched twice a day by the worker, stored in `site_cache` with the avatars inside, bots, AI assistants and the club's shared accounts (any login with `ossc`) excluded. The faculty advisors are listed once, in `contributors.ADVISORS` (GitHub handle, role, name, title lines), and served with their pictures by `/site/contributors`. The browser never calls GitHub. |
| Privacy | `/privacy` is the policy (`PrivacyPage.tsx`, contact **osscdbit@gmail.com**). Sign-in needs the tick (`privacy_accepted`), saved per user with `PRIVACY_VERSION` (`app/core/privacy.py`); keep the page's `VERSION` equal to it, and bump both when the policy changes so everyone agrees again. API clients and tests that sign in send `privacy_accepted: true`. |
| Writing style | No en dash or em dash characters anywhere (code, UI, docs). Use a hyphen, "to", a comma or "|". Keep emojis out. |

## Repository map

```
backend/            FastAPI app (Python 3.12)
  app/api/v1/       routers: auth, users(+audit), org, imports, activities, results, play, live, media, integrity, stats, admin_data, health
  app/services/     business logic (attempt_service, grading, auth_service, import_*, email, assignment_view)
  app/models/       SQLAlchemy 2 models
  app/worker/       ARQ jobs (imports, emails, sweep_attempts cron)
  alembic/versions/ migrations 0001..NNNN (revision ids are the number: "0009")
  tests/            pytest (one test DB, truncated after each test)
frontend/           React 19 + TypeScript + Vite + Tailwind 4 + TanStack Query + React Router 7
  src/pages/        admin/, faculty/, student/ screens
  src/student/      PlayerPage (quiz player), JoinPage, ReviewPage, useIntegrity
  src/layouts/      AppShell (staff sidebar), StudentShell (student top bar)
  src/components/   ui.tsx (Button, Modal, ...), pieces.tsx (ClassPicker, KindCover, TypePicker), quiz.tsx
  e2e/              Playwright specs + helpers.ts (seedClass, login)
docs/               guides/, api/openapi.json, architecture, runbook, security, testing, performance, backlog
deploy/             nginx, TLS edge, backup scripts; server/ = OSSC server deploy (deploy.sh, setup-environment.sh, install-runner.sh, rollback.sh)
```

Staff screens are lazy-loaded routes in `src/main.tsx`; the activity editor is a full-screen route outside the sidebar shell.

## Commands

The dev stack runs in Docker. `HTTP_PORT` in `.env` decides the port (8088 on the reference machine).

```bash
# start / stop
docker compose -f compose.yaml -f compose.dev.yaml up -d --build
docker compose -f compose.yaml -f compose.dev.yaml down

# backend checks (all must pass)
docker compose -f compose.yaml -f compose.dev.yaml run --rm --no-deps -T migrate sh -c \
  "ruff check . && ruff format --check . && mypy app && pytest -q --cov=app"

# migrations
docker compose -f compose.yaml -f compose.dev.yaml run --rm --no-deps -T migrate alembic upgrade head

# frontend checks (from frontend/)
pnpm lint && pnpm typecheck && pnpm test && pnpm build

# browser tests (from frontend/, stack running and seeded with scripts/seed_demo.sh)
npx playwright test                      # desktop + mobile
E2E_SHOTS_DIR=/some/dir npx playwright test e2e/quiz-loop.spec.ts   # with screenshots

# production setup on this machine + full browser suite (stop the dev stack first)
bash scripts/prod_smoke.sh            # or: make prod-smoke; KEEP=1 to leave it running

# screen recordings of the whole flow (stack running, admin seeded): recordings/<date-time>/index.html
node scripts/record_walkthrough.mjs
python scripts/walkthrough_voice_online.py recordings/<date-time>   # needs: pip install edge-tts
node scripts/make_walkthrough_video.mjs recordings/<date-time>      # one narrated video

# narrated demo video of the whole flow (clean stack on :8094, see scripts/demo/README.md)
python scripts/demo/voice.py && node scripts/demo/record.mjs http://localhost:8094 && node scripts/demo/edit.mjs recordings/demo-<date-time>

# generated docs (CI fails if stale)
docker compose exec -T api python scripts/export_openapi.py > docs/api/openapi.json
cd frontend && pnpm guides
```

## Definition of done for a change

1. Backend: ruff, ruff format, mypy, pytest green; coverage stays at or above 85% (currently about 90%).
2. Frontend: eslint, tsc, vitest, build green.
3. Playwright suite green on **both** projects (desktop and mobile), run on your machine: CI does not run it on pull requests (only by hand: Actions, CI, Run workflow), so this step is on you. New screens get an axe check in `e2e/a11y.spec.ts` and a line in `e2e/responsive.spec.ts` (must fit 320 to 2560 px wide).
4. Docs updated in the same change:
   - user-visible: the guide in `docs/guides/` and `pnpm guides`;
   - API: regenerate `docs/api/openapi.json`;
   - design / data model: `docs/architecture.md`;
   - tests added: `docs/testing.md` (counts and tables);
   - always: a line in `CHANGELOG.md` under *Unreleased*;
   - new rules or gotchas: this file;
   - flows changed: the Mermaid diagrams in `docs/architecture.md`, the guides and README (check they render: GitHub preview, or `/guides/*.html` after `pnpm guides`).

## Conventions

- Python: async SQLAlchemy; never lazy-load relationships in async code (use `selectinload`, `joinedload`, `raiseload`). Business errors: `{"detail": {"code", "message"}}`. Marks are `Decimal` / `NUMERIC`.
- Migrations: hand-write when autogenerate cannot (enum values, data moves). Name constraints. Give NOT NULL columns a `server_default`. Test `upgrade`, `downgrade -1`, `upgrade`.
- TypeScript: strict, no `any`. Server state through TanStack Query. Use the `ui.tsx` components and Tailwind tokens (`bg-card`, `text-muted`, `border-line`, `brand-*`).
- Look (themed after Wayground): plum `#3b142a`, cream `#f3efda`, pink `brand-600`, DM Sans. Build from the tokens in `src/index.css` and the shadcn/ui components in `src/components/shadcn` (wrapped by `components/ui.tsx`: `Button`, `Card`, `Badge`, `Input`, `Loading`). Raised surfaces are `sticker` / `sticker-sm` (hairline border), panels inside a page use `banner`, full-screen game surfaces and the landing hero use `stage`. Corners are small (the radius scale is overridden in the theme). Lists that load show `<Loading />` skeletons, not a spinner. The coloured answer tiles (`TILE_COLORS`) stay as they are.
- Questions to the user go through `useConfirm()` (`components/Confirm.tsx`) or `ConfirmDelete`; never the browser's `confirm()`.
- Accessibility: every control has a visible label or `aria-label`; the accessible name must contain the visible text (axe `label-content-name-mismatch`); keep contrast AA (white text on tiles is bold 20px or larger).
- Tests make their own data with unique names (`seedClass()` in e2e); never depend on order or on the size of shared lists (search instead of scrolling paginated lists).

## Gotchas

- **New frontend dependency:** the Vite dev container keeps `node_modules` in a volume. After `pnpm add`, run `docker compose -f compose.yaml -f compose.dev.yaml build vite` and `up -d --force-recreate --renew-anon-volumes vite`, or the page goes blank (500 on the import).
- **Full screen needs a fresh click.** Call `enterFullscreen()` (`src/student/fullscreen.ts`) synchronously in the click handler, before any `await` or API call; browsers refuse it a few seconds after the click.
- **`Button` props order:** `disabled={loading || rest.disabled}` must come after `{...rest}` in `ui.tsx`, or a caller's `disabled` re-enables the button while it is loading (double submits).
- **Cached data belongs to one user.** `AuthProvider` clears the query cache when the signed-in user changes; do not keep per-user data anywhere that outlives that (module variables, `localStorage`).
- **After a mutation every query is invalidated** (the `MutationCache` in `main.tsx`), so pages need no hand-written invalidation lists. Use `useMutation`, not a bare `api()` call, for anything that saves.
- **Downloads:** file names go through `export_safe.attachment()` (headers are latin-1; titles may be Kannada) and cells through `safe_row()` (no spreadsheet formulas from names or answers).
- **Design review without a backend:** `MOCK=1 node e2e/shots.mjs ...` ([docs/testing.md](docs/testing.md)). Git Bash rewrites arguments that start with `/`: run it with `MSYS_NO_PATHCONV=1`.
- **Landing video:** the one on the site (`intro-v6.mp4`) is the HTML film in `video/film/` (`intro.html` + `core.js` + `intro.js`, every frame from `window.seek(t)`; render steps in `video/film/README.md`). The older `video/` Remotion project (scenes in `video/src/Intro.tsx`, every scene a whole number of beats; the soundtrack is composed in code by `video/music.py`, which must list the same scene lengths). `cd video && pnpm install && python music.py && pnpm render && pnpm poster` writes `video/out/intro.mp4` and its poster. Copy them to `frontend/public/landing/` under a NEW name (`intro-v4.mp4`, ...) and point `INTRO_VIDEO_URL` and the poster in `LandingPage.tsx` at it: Windows will not overwrite a file a browser is playing, and a new name stops browsers showing a cached copy. The video autoplays muted (browsers allow nothing else); the button on it turns the music on. The DBIT and OSSC logos in the footer live in the same folder.
- **Never run `alembic downgrade` against the development database** to test a migration unless you mean to lose what the dropped tables held (the contributor list refills itself; other data would not).
- **No Prettier.** The code uses long lines (ESLint only). Running Prettier with defaults rewrites whole files; do not.
- **Backend tests start with SMTP and Google off** (`tests/conftest.py` blanks them). Turn them on per test with `monkeypatch`.
- **E2E tests that are not about full screen** assign with `require_fullscreen: false`, so the gate cannot get in the way.
- **Measure speed on the production build**, never the dev server (unbundled, about 4 MB): `KEEP=1 SKIP_E2E=1 scripts/prod_smoke.sh`, then `node scripts/web_vitals.mjs`.
- **Brand-coloured text uses `text-brand-ink`**, never `text-brand-600`: `brand-600` is too dark on dark backgrounds (the dark-mode axe test fails). `bg-brand-600` with white text is fine.
- **Fixed-colour surfaces need fixed text colours.** The quiz player is always dark and some boxes are always white; theme tokens like `text-ink` flip in dark mode and vanish there. Use explicit colours on those surfaces.
- **Do not leave test data on the demo accounts.** Scripts that create activities for `faculty@` / `student@openqz.dev` must delete them afterwards; e2e tests use `seedClass()` instead.
- **Never gzip `/api`** in nginx (tokens in responses; BREACH). Static files only.
- **GitHub Actions tags:** most actions publish a major tag (`actions/checkout@v7`), but `astral-sh/setup-uv` only has exact tags: pin it like `@v10.3.3`. Check with `gh api repos/<owner>/<action>/git/ref/tags/<tag>` before bumping.
- **pnpm skips `pre*` / `post*` scripts.** Put setup steps inside the script itself.
- **No inline styles or scripts anywhere** (the CSP has no `'unsafe-inline'`; `e2e/security.spec.ts` tours the app on a production build and fails on any violation). React `style={...}` props are fine (set through the DOM); `style="..."` in static HTML, `<style>` tags and libraries that inject them are not. Google's sign-in library injects styles, so its button lives in its own frame page (`public/google-signin.html` + `.js`, the only page with a relaxed CSP, chosen by `map $uri $csp` in `frontend/nginx.conf`) and hands the credential to `GoogleButton.tsx` by `postMessage` (same origin and that frame only).
- **Guide diagrams are pictures:** after changing a ```mermaid block in `docs/guides/`, run `pnpm guides:diagrams` (draws `public/guides/diagrams/<hash>-light|dark.svg`, commit them), then `pnpm guides`. `pnpm guides` draws nothing, so CI gets the same pages; it stops if a diagram was not drawn.
- **Layout:** a `Card` (or any grid or flex child) holding a wide table needs `min-w-0`, or the whole page grows sideways on phones. `Card` has it built in; wide tables scroll inside `Table`.
- **Tables on phones:** list tables use `<Table cols={[...]} compact>` with `hidden sm:table-cell` (and the same class on the `<Td>`) to drop secondary columns, and repeat that detail under the main cell with `sm:hidden`. `e2e/responsive.spec.ts` (`tablesFit`) fails if such a table scrolls. Only true data grids (import preview, report participants) may scroll inside their box.
- **`.env` changes** reach containers only when they are recreated: `up -d --force-recreate api worker`.
- **Dev email:** `compose.dev.yaml` sends all mail to Mailpit (http://localhost:8025) and blanks the SMTP login, whatever `.env` says. Real mail needs the Cloudflare tunnel plus `-f compose.mail.yaml` ([docs/email.md](docs/email.md)). Keep `SMTP_HOST=mail.webuildnow.in` (TLS certificate name), and use a `@webuildnow.in` sender: `dbit.co.in` SPF allows only Microsoft 365, so its mail is accepted and then dropped. Run Playwright in Mailpit mode only.
- **Mail server on the production machine:** start with `make prod-up LOCAL_MAIL=1` (adds `compose.mail.yaml`, `SMTP_PORT=587`); without it containers use the public IP, which often times out (no hairpin NAT). [docs/email.md](docs/email.md) section 3.
- **Client address:** the web nginx (`frontend/nginx.conf`) takes it from `CF-Connecting-IP` (Cloudflare tunnel), else `X-Real-IP` (our edge, which clears `CF-Connecting-IP`), and passes it to the API as `X-Real-IP`; the API trusts only that. Never read `X-Forwarded-For`.
- **Data on the server** lives in `/srv/server-data/<env>/openqz/` (`db/` = `DB_HOST_DIR`, `redis/` = `REDIS_HOST_DIR`, `media/` = `MEDIA_HOST_DIR` owner uid 1000), not Docker volumes; `backup.sh` / `restore.sh` find the right place from the api container's mount.
- **Deploys (OSSC server):** push `dev` = staging (`127.0.0.1:8092`), `main` = production (`127.0.0.1:8093`), through `.github/workflows/deploy.yml` and the self-hosted runner (label `openqz`). Never deploy by hand. `/api/v1/health` must report `version` (= `APP_VERSION`): the deploy checks it. Guide: [docs/deploy-ossc-server.md](docs/deploy-ossc-server.md).
- **`User.departments` is not loaded by default** (`lazy="raise"`: the user row is read on every request). Query with `selectinload(User.departments)` and build `UserOut` with `users.user_out()`; change memberships through `services/user_org.py` (`set_departments`, `add_department`, `set_section`), never the relationship.
- **Questions lock once an attempt exists** (`activities._editable`, 409 `has_attempts`). Tests and scripts that need to edit must do it before the first `start`, or work on a duplicate.
- **Writes to an attempt take a row lock** (`play.my_attempt(..., lock=True)`): answer saves, submit, violations and the deadline check run one after the other. Keep new write endpoints on it.
- **Scheduled start:** `start_notified_at` is set at once when an assignment is already open; the worker cron `notify_started` sends the "open now" email for the rest and marks them. New rows made by scripts must set it, or students get a late email.
- **Dialogs and full-screen overlays render through `createPortal(..., document.body)`** (`Modal` in `ui.tsx`, `RoomBanner`). Inside the page they sit in the entrance animation's stacking context and the phone tab bar covers their buttons. New overlays inside the shell must do the same.
- **Install card** (`components/InstallPrompt.tsx`, `src/pwa.ts`): hidden when `navigator.webdriver` is set, so browser tests never see it. Icons come from `node scripts/make-icons.mjs` (add `--shots` for the install screenshots, stack running); do not hand-edit the PNGs.
- **Images:** uploads are shrunk in `services/images.py` (WebP, 1600 px, EXIF removed) and served by nginx: the API answers `GET /media/{id}` with `X-Accel-Redirect: /_media/...` when `MEDIA_ACCEL` is on (set in `compose.yaml`), so every web nginx (`frontend/nginx.conf`, `deploy/nginx/dev.conf`) needs the internal `/_media/` location and the media folder mounted read-only at `/data/media`. Images are cached as `immutable`: a changed image must be a new upload (new id), never an overwrite. The query cache keeps them under `['media', id]`, left out of the invalidate-everything rule.
- **Emails and phones are encrypted** (`app/core/crypto.py`, key `DATA_KEY`): never filter SQL by `User.email` or `User.phone` (it compares ciphertext). Use `User.email_hash == email_index(x)` / `phone_index`; the model validators fill the hashes. New personal-data columns use the `Encrypted` type. Changing or losing `DATA_KEY` makes the data unreadable.
- **API docs** are off unless `API_DOCS=true` (development only).
- **Rate limits** for every API call live in `frontend/nginx.conf` (per token, per guest, per address); the dev nginx has none, so check them on a production build (`scripts/security/rate_limit_check.py`).
- **Every delete button asks twice** through `components/ConfirmDelete.tsx` (what goes, then "Are you sure?"); never `confirm()` or a bare click. Departments, sections and subjects have a `/delete-impact` endpoint in `api/v1/org.py` that the dialog shows, and the delete itself refuses (409 `in_use`) while people or student attempts hang on it.
- **Permanent deletes live in `api/v1/admin_data.py` only** (admin role, `_step_up` password check, typed name, audit). Do not add other hard-delete endpoints for people, activities or attempts; ordinary deletes archive or refuse once student work exists.
- **API docs are development only and off by default:** `/api/docs` and `/api/openapi.json` are 404 unless `API_DOCS=true` in development, and always 404 on `staging` and `production`. `scripts/export_openapi.py` still works everywhere.
- **Run Playwright from `frontend/`**, not the repo root (it writes `test-results/` where it runs).
- **Player requests go through `retrying()`** (`src/api/connection.ts`) so a dropped connection waits instead of failing. Integrity events carry an id (`meta.eid`) and are kept on the device when they could not be confirmed; a request cut off by a reload may still have arrived, so the server ignores an `eid` it already has (`record_violation`).
- **MediaPipe files are not in git.** `pnpm models` (`frontend/scripts/fetch-mediapipe.mjs`) puts the WebAssembly runtime and models (about 74 MB, a student downloads about 30) in `frontend/public/mediapipe/`; the image build runs it, the dev stack needs it run once on the host. nginx serves them from `/mediapipe/` (cached a week, never the SPA fallback, never in the service worker). A changed model needs a new file name. The CSP needs `'wasm-unsafe-eval'`.
- **Browser tests use Chrome's fake camera** (`playwright.config.ts` launch flags): a test picture with no face, so calibration never finishes. Tests that need the camera grant it with `test.use({ permissions: ['camera'] })` and start attempts through the API with `camera_ready: true`; end the camera with one `ended` event per track (the preview and the checks share it). Real face checks need a real camera: the detection screen of quiz-proctor-vision is the place to tune them.
- **The small-window guard compares the window with the screen.** Tests that set `screen` larger than the viewport (or real windows that are not maximised) get `small_window` warnings after 3 s.
- **Protected questions in the dev stack use ClearKey** (`compose.dev.yaml`, `PROTECT_DRM`): browser tests play the real encrypt-and-play path, decrypted in software, so screenshots still show the text. Black captures need `PROTECT_DRM=widevine-test`, HTTPS (DRM refuses plain http except on localhost) and a real Android phone; headless Chromium has no hardware Widevine. The API reaches `license.uat.widevine.com` and `proxy.uat.widevine.com` in that mode; when they fail the attempt falls back by itself.
- **Nothing may clip hardware-protected video.** Android draws it on its own layer above the page; rounded corners, `overflow`, a scroll box or effects on the video or its ancestors make it black for the student too (seen on a real L1 phone). A page cannot read protected pixels to notice, so keep **Question not showing? Tap here** (`ProtectedStage.switchToFallback`).
- **The licence routes are binary and return 502 when Google's proxy fails**: the player calls them with `fetch`, not `api()`, so a 502 does not mark the whole app offline and pause the quiz.
- **"OpenQZ was updated" on every page in the dev stack** after a dependency change means Vite's optimised deps are stale (504 "Outdated Optimize Dep"): `docker compose -f compose.yaml -f compose.dev.yaml restart vite`.

## Commits

Commit or push only when the maintainer asks. Commits use the maintainer's own git identity (`git config user.name` / `user.email`). AI agents must not add their own name, email or `Co-Authored-By` lines to commits, and must not put personal emails in package metadata or docs (use "OSSC DBIT" there).
