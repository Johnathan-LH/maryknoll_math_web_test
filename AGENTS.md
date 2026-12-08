# AGENTS.md — Classroom Live Tracker V0.1

Guide for AI agents working in `classroom-live-tracker-poc/`. Language: 香港繁體中文 for all user-facing UI and teacher docs; Asia/Hong_Kong (`+08:00`) timestamps.

## Context pointers

- **Read [`docs/ADD-OR-REPLACE-ACTIVITY.md`](docs/ADD-OR-REPLACE-ACTIVITY.md)** whenever the user asks to add, convert, or replace an HTML learning activity.
- **Read [`docs/MAINTENANCE.md`](docs/MAINTENANCE.md)** when editing Dashboard/SDK/GAS logic, troubleshooting bugs, or migrating the backend (e.g. Supabase / Cloudflare).
- **Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)** when modifying the API envelope, error codes, `section_states_json` schema, 10 s grace-window rules, or polling behavior.
- **Read [`docs/SDK-INTEGRATION.md`](docs/SDK-INTEGRATION.md)** when building new student HTML activities or editing `sdk/classroom-tracker.js`.
- **Read [`docs/SECURITY.md`](docs/SECURITY.md)** before touching token auth, `CacheService`, `TextFinder`, formula escaping, or teacher authorization.
- **Read [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)** when redeploying GAS Web Apps or running cross-device acceptance.

## Architectural invariants (do not break)

1. **Single source of truth for activities**: `activities/registry.json` is canonical. `activities/registry.js` is auto-generated from it by `npm run build:gas` (`tools/build-gas.mjs`). `index.html`, `teacher/dashboard.js` (even inside GAS `Dashboard.html` via `studentSiteBase`), and `activities/math-demo.js` fetch `activities/registry.json` dynamically so adding/replacing activities never requires redeploying Google Apps Script.
   - **Readable answer & option mapping requirement**: Whenever a question passes an option ID/code (e.g. `std`, `diff`, `A`) or structured/encoded string (e.g. `(0,0),r=3`) to `Classroom.recordAnswer({ answer })`, its entry in `activities/registry.json` **MUST** include `answerLabel` (teacher-readable standard answer) and, for all choice/MC/true-false questions, a complete `options` map (`{ "<raw_code>": "<readable_label>" }`) covering **both correct and every wrong/distractor option**, with keys matching `recordAnswer({ answer })` verbatim (case-sensitive). `teacher/stats.js` (`CLTStats.formatAnswerDisplay` / `formatCorrectAnswer` / `summarizeQuestionWrongAnswers` / `buildWrongSummaryText`) uses `options` and `answerLabel` for the Teacher Dashboard detail panel, matrix header top-wrong row, live wrong-answer summary cards, Area D stats, and CSV export, and `tests/unit/registry.test.js` validates their schema.
2. **Two isolated GAS projects + single-writer partition**: `CLT_Teacher_App` writes only `Sessions`, `ClassroomState`, `ControlLogs` (plus cell `token_hash = "RELEASED"` on `releaseStudent`). `CLT_Student_App` writes only `Participants` and `Answers`. Keep `StudentCore` and `TeacherCore` strictly separated; never expose teacher actions or `TEACHER_EMAIL` in student bundles or GitHub Pages.
3. **Cross-origin GAS transport (`Mode A`)**: Student pages call the GAS `/exec` endpoint with `POST` + `Content-Type: text/plain;charset=utf-8` + `redirect: 'follow'` and parse JSON (`res.ok && body.ok === true`). GAS cannot answer CORS `OPTIONS` preflights (so never add custom headers or `application/json`) and opaque `no-cors` responses must never be treated as writes.
4. **GAS runtime & load-order rules**: Files in `backend/shared/` and `backend/gas/` run unchanged in Node, Browser, and GAS V8. Never reference another file's global at top level (GAS file load order is undefined); resolve sibling globals lazily inside functions. Always chain `.matchCase(true)` on GAS `TextFinder` (defaults to case-insensitive) and format ID/class/timestamp columns as `'@'` in `setupSheets()` (prevents `1E02` turning into `100`).
5. **Token revocation & rate-limit pacing**: Never refresh `'tok:'` cache TTL in `processSync` (`tok:` has an un-refreshed 15 s TTL; throttling uses `'seen:'`). SDK timers (`ackTimer`, `answerTimer`, `rerun`) must maintain `>= 1150 ms` gap from `lastSyncRequestAt` to avoid colliding with the server's `1000 ms` per-participant rate limit.
6. **Zero-cost & secret boundary**: Keep external hosting cost at HK\$0 (no paid APIs/DBs). Never commit `SPREADSHEET_ID`, personal emails, or secrets; `assets/config.js` holds only public URLs (`studentEndpoint`, `studentSiteBase`). Never run cloud deployments, OAuth, or live GAS stress tests without explicit user approval.

## Verification & completion gate

Before reporting any code or registry change as done:
1. If you modified `sources/circle-eq/*`, run `npm run build:circle` first so `activities/circle-eq.html` is rebuilt.
2. Run `npm run build:gas` (regenerates `activities/registry.js` and `backend/dist/{student-app,teacher-app}/`).
3. Run `npm run test:unit` (all tests in `tests/unit/*.test.js` must pass).
4. Run `npx playwright test` (or targeted `tests/e2e/classroom.spec.mjs` / `tests/e2e/circle-eq.spec.mjs` for UI/SDK changes, plus full suite when touching sync/perf).
5. If you modified `backend/shared/*`, `backend/gas/*`, `teacher/*`, or `sdk/*`, inform the user which GAS project (`CLT_Teacher_App` and/or `CLT_Student_App`) needs its `backend/dist/` file(s) re-pasted and redeployed—HTML-only activity additions require only `git push` to GitHub Pages.
