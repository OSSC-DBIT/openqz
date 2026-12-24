# Architecture

## Components

```mermaid
flowchart TB
    user["Browser / installed PWA<br/>(phone, laptop, lab PC)"]
    subgraph server["College server (Docker Compose)"]
        edge["edge nginx<br/>TLS, HSTS, rate limits<br/>deploy/edge"]
        web["web nginx<br/>React build + /api proxy, CSP<br/>frontend/nginx.conf"]
        api["FastAPI on gunicorn<br/>backend/app"]
        worker["ARQ worker<br/>imports, emails, auto-submit sweeper"]
        migrate["migrate<br/>alembic upgrade head, one shot"]
        db[("Postgres 16")]
        redis[("Redis 7<br/>job queue, rate-limit counters")]
        media[("media volume<br/>images, credential PDFs")]
    end
    google["Google Identity Services"]
    smtp["SMTP server (optional)"]

    user -- HTTPS --> edge --> web
    web -- /api --> api
    user -. ID token .-> google
    api --> db
    api --> redis
    api --> media
    worker --> db
    worker --> redis
    worker --> media
    web -. "images (X-Accel-Redirect), read-only" .-> media
    worker --> smtp
    migrate --> db
```

| Component | Role |
| --- | --- |
| `frontend/` | React 19 + TypeScript SPA, installable PWA. Built into the `web` image, which also proxies `/api`. |
| `backend/app/api/v1` | FastAPI routers: `auth`, `users` (+ `audit`), `org`, `imports`, `activities`, `results`, `play`, `live`, `media`, `integrity`, `stats` (admin statistics and export), `health`. |
| `backend/app/services` | Business logic: auth, Google token check, import parse / commit, credential PDF, grading, attempts, email, audit. |
| `backend/app/worker` | ARQ worker: import jobs, emails (reset, assigned, released), and a cron job that auto-submits expired attempts every minute. |
| `migrate` | One-shot `alembic upgrade head` before the API starts. |
| Postgres | All data. Redis: job queue and rate-limit counters. |

## Data model

```mermaid
erDiagram
    departments ||--o{ sections : has
    departments ||--o{ subjects : has
    sections ||--o{ student_sections : "has students"
    users ||--o{ student_sections : "student in"
    users ||--o{ user_departments : "belongs to (faculty: several)"
    departments ||--o{ user_departments : "has"
    users ||--o{ faculty_assignments : "faculty teaches"
    sections ||--o{ faculty_assignments : "taught in"
    subjects ||--o{ faculty_assignments : "subject"
    users ||--o{ refresh_tokens : "sessions"
    users ||--o{ password_reset_tokens : "resets"
    users ||--o{ audit_log : "actor"
    users ||--o{ activities : "owns"
    activities ||--o{ activity_sections : "for classes"
    sections ||--o{ activity_sections : "class"
    activities ||--o{ questions : "contains"
    activities ||--o{ activity_assignments : "assigned as"
    activity_assignments ||--o{ assignment_targets : "section or student"
    activity_assignments ||--o{ attempts : "taken as"
    users ||--o{ attempts : "student takes"
    attempts ||--o{ attempt_answers : "answers"
    attempts ||--o{ integrity_events : "events"
```

| Table | Key columns |
| --- | --- |
| `users` | email (login id), username (USN or employee ID), role, department, password hash, `google_sub`, lockout fields |
| `import_jobs` | kind, status, header map, preview rows, error rows, credential PDF path |
| `activities` | owner, kind (quiz, assignment, poll, flashcards), status, department, subject, timer, `uses_points` (a club's activity, counted in points) |
| `questions` | type, stem, options, answer key, marks, explanation, tags, timer, rubric |
| `activity_assignments` | window, shuffle, feedback, review and marks release rules, notify, violation limit, `require_fullscreen`, `require_camera`, `join_code`, `accepting_joins` |
| `attempts` | student, frozen question snapshot, `deadline_at`, linear mode, late, violations, score, `needs_manual`, `unblocked_count`, pre-quiz checklist (`checklist_accepted_at`, `dnd_confirmed`) |
| `attempt_answers` | response, timers, locked, `submit_locked`, auto and manual score, rubric scores, feedback |
| `integrity_events` | user, attempt, session, kind, client time, meta |
| `media` | uploaded images: shrunk on upload to WebP, at most 1600 px, no EXIF (`services/images.py`); `GET /media/{id}` checks the user, then hands the file to the web nginx (`MEDIA_ACCEL`, internal `/_media/`), cached by browsers for a year (`immutable`) |

- `users.email` is the login id: lower-case, unique (functional index on `lower(email)`). `users.username` is the USN or employee ID, unique case-insensitively, shown in lists and reports. `users.google_sub` pins the linked Google account.
- Sections belong to an academic year (`2026-27`); a student has one section per year.
- An activity records the classes it is for (`activity_sections`, any number of sections across semesters and branches). Faculty may pick only sections they teach, in any branch (checked in `activities.resolve_classes`); `/me/classes` returns those classes plus `branches`. `activities.department_id` is the branch of its sections, or null when they mix branches. Admins may pick any sections. Club organisers pick none. The library filters by `department_id`, `semester` and `section_id`. Assigning to sections adds them to `activity_sections` (and recomputes the branch), so an activity's classes always include where it was given; migration 0010 back-filled this for older assignments.
- Marks are `NUMERIC`, never floats.

## Authentication

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant B as Browser (SPA)
    participant A as API
    participant G as Google
    alt Email and password
        U->>B: email + password
        B->>A: POST /auth/login
        A->>A: Argon2id check, lock after 5 failures
    else Continue with Google
        B->>G: Google Identity Services
        G-->>B: ID token
        B->>A: POST /auth/google with the ID token
        A->>A: verify signature, audience, expiry, email_verified, imported user
    end
    A-->>B: access JWT (15 min, in memory) + refresh cookie (httpOnly, SameSite=Strict)
    opt temporary password
        B->>U: change password first
    end
    B->>A: requests with Authorization: Bearer JWT
    B->>A: POST /auth/refresh with the cookie when the JWT expires
    A-->>B: new JWT + rotated cookie (reuse revokes the family)
```

- **Email + password:** Argon2id. Five failures lock the account for 15 minutes. Rate limits per IP (Redis and nginx) and identical errors and timing for unknown emails.
- **Google:** Google Identity Services gives the browser an ID token; `/auth/google` verifies signature (Google JWKS), audience, issuer, expiry and `email_verified`, then signs in the existing user with that email. First use stores `google_sub`; later logins must match. An unused temporary password is cancelled.
- **Tokens:** 15-minute access JWT in memory; rotating refresh token in an `httpOnly`, `SameSite=Strict` cookie, stored hashed; reuse revokes the family.
- **Forgot password:** single-use 30-minute token emailed by the worker; stored hashed; using it burns all outstanding tokens and revokes sessions.
- **Forced change:** temporary passwords block every route except `/auth/*` with `403 password_change_required`.
- **Roles:** `admin`, `faculty`, `student`, `club`. `CreatorUser` (admin, faculty, club) may build activities and host rooms; `StaffUser` (admin, faculty) may assign to classes and read class lists.
- **RBAC:** `require_roles(...)` per route; ownership checks for faculty and club data; students reach only their own attempts.

## Attempts, timers and integrity

```mermaid
stateDiagram-v2
    [*] --> not_started
    not_started --> in_progress: Start, snapshot frozen, deadline set
    in_progress --> in_progress: save answer or report a violation
    in_progress --> submitted: student submits
    in_progress --> submitted: deadline passed
    in_progress --> blocked: violation limit reached
    blocked --> in_progress: teacher unblocks, time given back
    submitted --> graded: auto-marked or teacher marks written answers
    graded --> released: marks shown now, after deadline or on release
    released --> [*]
    note right of blocked
        stored as submitted with submit_reason violations
    end note
```

```mermaid
sequenceDiagram
    autonumber
    actor S as Student
    participant P as Player (browser)
    participant A as API
    participant W as Worker
    S->>P: Start
    P->>S: Pre-quiz checklist (Do Not Disturb, rules, teacher's instructions)
    S->>P: Yes, it is on + I have read this
    P->>A: POST /me/assignments/{id}/start {checklist_accepted, dnd_confirmed}
    A-->>P: attempt state, no answer key
    opt require_fullscreen and the browser supports it
        P->>S: Full screen is required
        S->>P: Enter full screen
    end
    loop each question
        P->>A: GET /attempts/{id}/questions/{n} starts the question timer
        S->>P: answer (taps saved at once, typing after 1.2 s)
        P->>A: save answer, rejected after timer + 5 s grace
    end
    opt protect_questions
        P->>A: GET /attempts/{id}/protect (the attempt's key)
        P->>P: draw, encode, encrypt each question (no text in the page)
        P->>A: licence request, answered only while in progress
        P->>A: POST /attempts/{id}/protection (hardware, software or fallback)
    end
    P-)A: POST /attempts/{id}/violations (tab switch, Back, reload, full-screen exit)
    A->>A: count, auto-submit at the limit
    S->>P: Submit
    P->>A: POST /attempts/{id}/submit
    A->>A: grade auto-marked questions
    W->>A: every minute, auto-submit attempts past deadline_at
```

- On start the questions are **frozen into `attempts.snapshot`** (shuffled per student when enabled). The answer key and rubric never leave the server (`grading.strip_key`). Later edits to the activity do not affect existing attempts.
- **Server-side timers:** `deadline_at` = start + activity timer, capped by the deadline unless late work is allowed. A question timer starts when the question is first opened. Saves after a timer (plus 5 s grace) are rejected and the question locks. Any request after `deadline_at` auto-submits; the worker's cron sweeps abandoned attempts every minute.
- **Window:** an assignment is open from `start_at` (counted as open up to 5 s early, `OPEN_EARLY`, so a small server clock step never hides one assigned "now") to `due_at`, or later when late work is allowed.
- **Linear mode:** if any question has a timer, questions are answered in order with no going back.
- **Instant feedback:** an answer confirmed with `final: true` is graded at once and locked.
- **Unblock:** `POST /activity-assignments/attempts/{id}/unblock` reopens an attempt whose `submit_reason` is `violations` (and only if no newer attempt exists). `attempt_answers.submit_locked` marks answers closed only by the submit, so those reopen while timer and instant-feedback locks stay; the deadline and open question timers shift by the blocked time plus `extra_minutes`; violations reset; `attempts.unblocked_count` and the audit log record it.
- **Full screen:** `activity_assignments.require_fullscreen` (default true) makes the player hide the questions behind a gate until `document.fullscreenElement` is set, wherever the Fullscreen API exists (not on iPhone). Exits are reported as `fullscreen_exit` violations.
- **Integrity:** the player reports tab or app switch, focus loss (over 1.5 s), Back, reload and fullscreen exit to `POST /attempts/{id}/violations`. The server counts them and auto-submits at the assignment's limit. An `offline` event (seconds without a network) is logged but never counted (`attempt_service.NOT_COUNTED`).
- **Pre-quiz checklist:** a new attempt needs `checklist_accepted` and `dnd_confirmed` both true in the start body (409 `checklist_required` / `dnd_required`); resuming ignores them. Browsers cannot read Do Not Disturb, so it is the student's declaration, stored on the attempt and shown in the report, the attempt view, the Unblock dialog and the exports.
- **Camera proctoring:** `activity_assignments.require_camera` (default false). The checklist starts the camera (`src/student/camera.ts`, one `CameraProctor` for the whole attempt) and Start needs it running and calibrated; the start body then carries `camera_ready` (409 `camera_required` without it; stored on `attempts.camera_ready`). The player hides the questions behind a camera gate while it is off and turns it on again after a reload. On the device, `src/proctor/` (from quiz-proctor-vision) runs MediaPipe Face Landmarker, Hand Landmarker and EfficientDet-Lite2 on a 480 px frame every 0.25 s (phones every 0.5 s), corrects dark and backlit frames, also checks for phones on a copy tilted 35 degrees (alternating sides) and ignores sightings that are mostly skin or weak ones on the face (`tiles.countedPhoneScore`), opens the camera zoomed out (16:9 on computers), calibrates the student's own pose and turns frames into events (`cam_phone`, `cam_faces`, `cam_off`, `cam_look_down`, ...). They go through the same violations endpoint, queue and `eid` dedupe; only `cam_phone`, `cam_faces` and `cam_off` count. No frame leaves the device. The runtime and models are served from `/mediapipe/` (`pnpm models`), loaded only for camera quizzes (separate chunks).
- **Protected questions** (`services/protect.py`, `src/secure/`, design and browser code from [secure-exam](https://github.com/mithun50/secure-exam)): `activity_assignments.protect_questions` (default false). The question text still reaches the browser (it is drawn there), but never the page: `ProtectedQuestion.tsx` draws the question and its options on a canvas (`render.ts`), encodes one H.264 frame with WebCodecs, packages fragmented MP4 and encrypts it with Common Encryption (`cenc`, WebCrypto) using the attempt's key (`attempts.protect_key`, from `GET /attempts/{id}/protect`), then plays it through EME on one key session per attempt (`eme.ts`). Licences come from `POST /attempts/{id}/licence/{clearkey|widevine}`, which answer only while the attempt is in progress (submitted, expired or exempted: 403). `PROTECT_DRM=widevine-test` (default) gets each attempt's key from Google's public Widevine test key server and forwards the phone's licence request to Google's test proxy, accepting hardware levels only (`HW_SECURE_ALL`, `HW_SECURE_DECODE`): Android L1 phones show black in captures. `clearkey` (the dev stack) decrypts in software. Everything else, and every failure (no EME, no encoder, key or licence server down, a decode error mid-quiz, which redraws the current question), uses the split-frame canvas (`fallback.ts`). The device reports `hardware`, `software` or `fallback` (`POST /attempts/{id}/protection`); the attempt keeps the weakest. `plain_questions` rows (teacher, `PUT /activity-assignments/{id}/students/{sid}/plain-questions`) set `protection = "plain"` and the player shows ordinary text. The question is covered while the window is not in front. PlayReady and FairPlay are not used: they have no free licence server.
- **Review score** (`services/proctor_risk.py`): at report time, each shown attempt's events become features (phones, other faces, looks down per 30 minutes, glance bursts, absences merged within 10 s, seconds offline, ...) and go through the hand-written trees in `proctor_trees.json` (four areas: presence, gaze, leaving, answers; the score is 0.4 x mean + 0.6 x max of their votes). Bands: *review first* at 0.5, *worth a look* at 0.25. Shown in the report, the attempt view (with reasons) and the exports; it never changes marks or submits.
- **Guards** (`useIntegrity.ts`, `guards.ts`): copy, cut, paste, drop and right-click (mouse) are blocked and sent as `clipboard` / `context_menu`; `second_screen` (`screen.isExtended`, also blocks the start), `small_window` (layout viewport under 75% of the screen across, or under 60% of its height on computers and 45% on phones, for 3 s); `devtools` and `automation` (`navigator.webdriver`) are logged only.
- **Connection drops** (`src/api/connection.ts`): a fetch that fails without an answer (or 502/503/504) marks the app offline; `/api/v1/health` is asked every 3 s until it answers. The player then shows a pause screen over an `inert` question, retries question loads, answer saves (one at a time, kept in `sessionStorage` until the server has them) and the submit (`retrying`, which also waits out 429). Integrity events that cannot be sent wait in a `sessionStorage` queue and go on reconnect. On page load, `AuthProvider` waits for the network instead of treating a failed refresh as a sign-out, so a reload offline never lands on the sign-in page.

## Rooms (join with a code)

```mermaid
sequenceDiagram
    autonumber
    actor H as Host (faculty or club)
    actor S as Student
    participant A as API
    H->>A: assign with room: true
    A-->>H: 6-digit join code and QR on the lobby screen
    S->>A: GET /join/{code} preview
    S->>A: POST /join (20 tries per minute per user)
    A->>A: add an assignment_targets row for the student
    A-->>S: normal assignment from here: start, timers, review
    H->>A: stop joins or rotate the code (joined students keep access)
```

- An assignment created with `room: true` gets a unique 6-digit `join_code` (from `secrets`, retried on collision). It may have no class targets: it is reached only by code.
- `GET /join/{code}` returns a preview (title, host, question count, timer, deadline, open or not). `POST /join` adds the student as an `assignment_targets` row, after which everything (start, timers, violations, review, reports) is the normal assignment path.
- The host can stop new joins (`accepting_joins = false`) or rotate the code (`POST /activity-assignments/{id}/new-code`); students already joined keep access.
- Joining is rate-limited to 20 tries per minute per user, so codes cannot be guessed by brute force (10^6 codes).
- **Privacy consent:** `POST /auth/login` and `/auth/google` take `privacy_accepted`. After the password or Google identity is verified, `auth_service.record_privacy` lets the sign-in through if `users.privacy_version` equals `PRIVACY_VERSION` (`app/core/privacy.py`), else needs the tick (403 `privacy_required`) and saves `privacy_accepted_at`, `privacy_version` and an audit row. Migration `0016`. The policy itself is the web page `/privacy`.
- **Personal details are encrypted at rest** (`app/core/crypto.py`): `users.email`, `users.phone` and `import_jobs.preview_rows` / `error_rows` use AES-256-GCM column types (`Encrypted`, `EncryptedJSON`, stored as `v1:<base64>`); `users.email_hash` (unique) and `users.phone_hash` are HMAC-SHA256 blind indexes kept up to date by model validators. Every lookup by email (sign-in, Google, reset, imports, CLI) goes through `email_hash`; SQL never compares `users.email`. Migration `0015` encrypted existing rows.
- The host can take a student out (`POST /activity-assignments/{id}/room/players/{student}/remove`): their `assignment_targets` row goes, a `room_removals` row stops the code letting them back in (`room_removed`), and an attempt in progress is submitted with `submit_reason = removed`. `.../readmit` deletes the removal and adds the target again; a submitted attempt stays (one attempt per student). `GET .../room/players` lists joined and removed students.
- Club organisers can only host rooms; they never see class lists.
- **A club's room report is a leaderboard** (`results.build_report`, `leaderboard_key`): when the activity has `uses_points`, the report says `ranked: true` and lists students by points (most first), then `time_taken_seconds` (start to submit of the attempt that counts), then name; submitted students get `rank` 1, 2, 3 and so on. Students in progress, then not started, come after. The CSV and Excel follow the same order, say "points" (`results.unit_words`) and add a **Name / team** column. Reports of teachers' work stay in name order.
- **Clubs count in points**: `activities.uses_points` is set when a club organiser creates (or duplicates) an activity; migration `0017` set it for what clubs made before. The value per question stays in `questions.marks` and every rule is the same, except the limit: up to 1000 points per question (`POINTS_MAX`) where teachers have 100 marks (`MARKS_MAX`, checked in `activities._check_worth` for questions, imports and apply-all). The API sends `uses_points` (activity, assignment, attempt state, review, home list, room preview, live views) and the screens say "points" instead of "marks" (`frontend/src/components/units.ts`); the editor's `PointsSelect` adds **Custom...** for clubs.
- **Name or team name in a club's room**: `POST /join` takes `name`; for a `uses_points` room it is checked like a live nickname (`live_service.clean_nickname`) and must be free in the room (409 `name_taken`), and is kept in `assignment_targets.display_name`. Joining again changes it. Reports, `room/players` and exports show it with the real name and USN. Teachers' rooms ignore it.
- **Room instructions** are the assignment's `instructions` (set when hosting, changed later with `PATCH /activity-assignments/{id}` from the room banner); they show on the join preview, on the student home while a scheduled room waits to open, before the start and on the projector lobby.

## Live games (Kahoot-style)

The host's screen shows the question; players' phones show only the options. Everyone moves together: the host drives the state, phones poll it once a second.

```mermaid
sequenceDiagram
    autonumber
    actor H as Host screen
    participant A as API
    actor P as Phones (students or guests)
    H->>A: POST /live/games (activity, scoring, allow_guests)
    A-->>H: game + 6-digit code (unique among open games and room codes)
    P->>A: POST /live/join (code, nickname for guests)
    A-->>P: player (guests also get a player token, sent as X-Live-Player)
    loop each question
        H->>A: POST /live/games/{id}/start or next
        A->>A: status question, starts_at = now + 3 s, ends_at = starts_at + timer
        P->>A: GET /live/play/{id} every second: options only, no question text, no key
        P->>A: POST /live/play/{id}/answer (graded on arrival, once per question)
        H->>A: reveal (auto at time up, or 2 s after everyone answered), leaderboard
        P->>A: GET /live/play/{id}: correct_ids, my points, my rank
    end
    H->>A: end, then results and CSV
```

- Tables: `live_games` (status `lobby`, `question`, `reveal`, `leaderboard`, `ended`; `scoring`; `allow_guests`; frozen `snapshot` with the key; `version` bumped on every change), `live_players` (user or guest with a hashed token; nickname unique per game; points, marks, total answer time; `removed`), `live_answers` (one per player and question).
- Only `mcq`, `true_false` and `multi_select` questions are played; polls are always scored "for fun".
- Points (`live_service.points_for`): `1000 x fraction correct x (1 - 0.5 x answer time / timer)`, answer time measured on the server from `starts_at` and capped at the timer, so a right answer earns 500 to 1000. Marks use the normal grader (`grading.grade`), so partial credit for multi-select works the same. "Fun" scoring records no marks. Polls have no right answer, so they earn no points. The faculty guide and `frontend/src/live/PointsRule.tsx` (shown in the share dialog and on the results page) explain the same formula: keep the three in step.
- Order (`live_service.ranked`): `marks_speed` and `fun` by points, `marks` by marks; ties by total answer time, then nickname.
- **A club's game** (`live_games.uses_points`, copied from the activity): the score is the points set per question, kept in `live_players.marks` / `live_answers.marks`. `marks` scoring gives `P x C`; `marks_speed` gives `P x C x speed_factor`, where `speed_factor = 1 - 0.5 x answer time / timer` (`live_service.speed_factor`, the same curve as `points_for`), rounded to 0.01. A club cannot pick `fun` for a quiz (it becomes `marks`). The order is always by these points. Signed-in players may send a `nickname` (a name or team name), which must be free like a guest's. The 1000-scale `points` are still stored but not shown.
- **Instructions**: `live_games.instructions` (set in `POST /live/games`, changed with `PATCH /live/games/{id}`, which bumps `version`), shown on the host lobby, the join preview and the phones.
- Automatic reveal: the host view sends `question.reveal_at`, which is `ends_at`, or 2 s (`ALL_ANSWERED_PAUSE`) after the last answer once every player still in the game has answered, whichever is first (`live_service.reveal_at`). The host screen calls `reveal` at that moment on its server-synced clock.
- Rules on the server: answers only between `starts_at` and `ends_at` + 1 s, once per question; the key reaches phones only after the reveal; guests only when allowed; nicknames filtered (`live_service.clean_nickname`); joins and code lookups rate-limited per user or per IP; the host can remove a player.
- Capacity: polling at 1 s is about one light request per player per second; fine for a class or an event hall. Server-sent events would be the next step for very large audiences.

## Grading and reports

- `services/grading.py` (pure functions): MCQ / True-False exact; multi-select partial credit (right minus wrong, floor 0) or all-or-nothing; fill-in-the-blank per blank with alternatives, case and trailing-dot tolerant; justify and open answers wait for a teacher (empty answers score 0). Polls and flashcards are never scored.
- Manual grading takes one score or, with a rubric, marks per criterion (summed, each capped at its maximum).
- **One attempt per student**: `start` refuses a second attempt (`already_taken`); the Attempts setting was removed from the API. `max_attempts` stays in the table only so the load-test seed can allow unlimited starts. Reports use the submitted attempt. Exports: CSV and Excel (Summary, Students, Marks by question, Questions).
- Reports show **marks obtained** per student (overview grid of student x question cells: correct, partial, wrong, pending, blank), average and highest / lowest marks. Marks visibility: immediately, after the deadline, or when released. Review visibility: after submit, after the deadline, or never.

## Email

Optional (`SMTP_HOST`). Sent only by the worker, never inside a request. Messages: password reset, "new activity assigned", "marks released". Development and CI use Mailpit. Local setup with the real server: [email.md](email.md).

```mermaid
flowchart LR
    ev["API event<br/>forgot password, assign, release marks"] --> q[("Redis queue")]
    q --> w["ARQ worker"]
    w --> which{"Which stack?"}
    which -- "dev, default" --> mp["Mailpit<br/>localhost:8025"]
    which -- "dev + compose.mail.yaml" --> tun["cloudflared tunnel<br/>localhost:1587"] --> pf["Postfix<br/>mail.webuildnow.in"]
    which -- "staging, prod" --> pf
    pf --> inbox["Inbox"]
```

## Performance-relevant choices

- Hot student endpoints load only what they need (`raiseload` / `defer` on attempt listings and answer saves).
- The DB pool per process is configurable; keep total connections below Postgres `max_connections`.
- nginx re-resolves container names every 10 s, so a redeployed API is picked up without 502s.
- The web nginx gzips app files (main bundle about 430 kB to 136 kB) but **not** `/api` responses, which carry tokens (BREACH). Hashed `/assets/` are cached for a year; the service worker keeps them for repeat visits.

## Importing questions

`POST /question-import/google-form`, `/question-import/file` and `/question-import/text` read a source and return a preview: questions in the shape the editor saves, plus what was left out and why. Nothing is stored. The teacher reviews the preview in the browser (marks correct answers, unticks questions) and `POST /activities/{id}/questions/bulk` then appends the kept ones in one transaction: one invalid question refuses the lot.

```mermaid
flowchart LR
  T[Teacher] -->|link, sheet or text| P[Preview endpoint]
  P -->|Google Form only| G[(docs.google.com/forms)]
  P --> R[Review screen: tap correct tiles]
  R -->|kept questions| B[questions/bulk]
  B --> A[(Activity questions)]
```

The Google Form reader loads the form's public page and takes the questions from the data embedded in it (`FB_PUBLIC_LOAD_DATA_`). That page never holds the answer key, which is why review is a required step for quizzes. The fetch is pinned to `docs.google.com/forms` and `forms.gle` over https (redirects only between the two), capped at 3 MB and 12 a minute per person, and runs in a worker thread. All three readers are plain parsers (`services/question_import.py`); there is no AI in the path.

## Environments

```mermaid
flowchart LR
    dev["Developer laptop<br/>compose.dev.yaml, hot reload, Mailpit"] -- "git push" --> ci["GitHub Actions CI<br/>lint, types, pytest, vitest,<br/>Playwright desktop + mobile, image builds"]
    ci -- "images to GHCR" --> stg["Staging<br/>-p openqz-staging"]
    stg -- "same image tag" --> prod["Production<br/>-p openqz-prod"]
    edge["Shared TLS edge"] --> stg
    edge --> prod
```

See [runbook.md](runbook.md). Development uses `compose.dev.yaml` (bind mounts, reload, Mailpit). Staging and production use `compose.prod.yaml` with pinned GHCR images on one server, separated by Compose project name, behind the shared TLS edge.
