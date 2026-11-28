# Implementation progress

Plan: `docs/superpowers/plans/2026-11-27-logistics-glossary.md`. The detailed per-task ledger is in `.superpowers/sdd/2026-11-27-logistics-glossary/progress.md` (git-ignored; `git log` is the fallback record).

## How to resume in a new session
1. Read `CLAUDE.md`, this file, then the plan.
2. Use Node 22 for this project. The global default stays Node 18 for other projects. Either:
   - run `nvm use 22.23.5` in a terminal before working (`nvm use 18.20.8` switches back), or
   - prefix commands with the Node 22 folder: `PATH="/c/Users/<you>/AppData/Local/nvm/v22.23.5:$PATH"` (bash).
3. Continue at the first milestone below that isn't ✅.

## Execution strategy (agreed 2026-11-27)

| Milestone | Mode |
|---|---|
| 0 Foundation | Native |
| 1 Content | Native + independent data-verification subagent |
| 2 Learning engine | Subagent-driven |
| 3 Local persistence | Subagent-driven |
| 4 Screens and games | Native + UI/UX review |
| 5 Firebase | ✅ code done 2026-11-28; 5.6 done by the user (project `logistics-glossary`, sign-in methods, Firestore in asia-southeast1, 2nd owner, rules deployed). **API-key restriction (setup step 7) is deferred until after the GitHub Pages deploy; remind the user then.** | tag `m5-firebase-code` |
| 6 Resilience and deploy | ✅ 6.1 done 2026-11-28 (quarantine, systemic probe, per-flush budget, Try again, lazy auth/onboarding, resilience e2e). ✅ 6.2 deployed 2026-11-28 to https://ancaranovik.github.io/Dictionary_Log_Web/ (repo `ancaranovik/Dictionary_Log_Web`, Pages via Actions). Smoke: every route loads without errors; sign-in reaches Firebase. Still open: a real-account smoke test (needs a test email), and setup step 7 (API-key restriction) by the user. | tag `m6-resilience` |
| 6 Hardening and release | Native + independent final review |

**Rules**
- TDD for the engine and critical logic. Reuse the approved design and motion systems. Never ship UI below the prototype's quality.
- Don't change the agreed gameplay or architecture without a clear, recorded reason.
- **Keep Firestore documents bounded** (word map, activity window, per-day event history caps). **Keep local data separate per account** (guest vs each uid).
- No paid services; never upgrade to Blaze.
- Test and make a git checkpoint after each milestone. **Never push or deploy without asking.**
- Only stop for product, security or cost issues, or when an external account is needed.

## Status

| Milestone | Status | Checkpoint |
|---|---|---|
| 0 Foundation | ✅ done 2026-11-27 | tag `m0-foundation` |
| 1 Content | ✅ done 2026-11-27 | tag `m1-content` |
| 2 Learning engine | ✅ done 2026-11-27 | tag `m2-engine` |
| 3 Local persistence | ✅ done 2026-11-27 | tag `m3-local` |
| 4 Screens and games | ✅ done 2026-11-27 | tag `m4-screens` |
| 5 Firebase | ✅ code done 2026-11-28 (5.1–5.5); 🔄 5.6: real project `logistics-glossary` created, web config in `.env.production`; waiting on the user for rules deploy, 2nd owner, GitHub repo name. **API-key restriction (setup step 7) is deferred until after the GitHub Pages deploy (Task 6.2); remind the user then.** | tag `m5-firebase-code` |
| 6 Hardening and release | ⏳ | |

## Decisions made during implementation
(Rulings that deviate from or refine the plan, newest last.)
- M0: `HashRouter` via `createHashRouter` (React Router 8.5) so `viewTransition` links work for page transitions.
- M0: Fonts are self-hosted with `@fontsource` npm packages (official OFL files) instead of hand-downloaded woff2 files. Same result, but updatable via npm.
- M0: Playwright uses the installed Microsoft Edge locally (`channel: msedge`) and downloads Chromium only in CI.
- M0: The boot screen's "never flashes" rule is time-based: it's shown only after 300 ms of real waiting. This makes it deterministic and testable.
- M1: An independent subagent verified the glossary: verbatim PASS (0 mismatches across 80 entries). Its 15 example corrections were applied.
- M1: Topic and pair curation updated after the review. Transit and Cabotage moved to Road & Intermodal. Staging/Slotting was replaced by Putaway/Replenishment. Added Tractor/Chassis, Dock/Berth, Dunnage/Stowage, Feeder/Transshipment and Quota/Tariff (27 pairs now).
- M1: The 162 example sentences are **drafts** and are hidden in production builds until a reviewer marks them `reviewed`.
- M1: Example highlighting must ignore spaces, hyphens and diacritics, because the glossary spells "Advalorem" while the examples use the standard "ad valorem".
- M2: The engine (`src/learning/`) is pure TypeScript: `applyEvent` folds learning events into state and dedupes by event id per day. Every number comes from `scoring.config.ts`. All four tasks went through an implementer + independent reviewer; one fix round, on Task 2.2.
- M2: Streaks count only days with a completed session. An event day earlier than the last active day (timezone moved west, or an old event from another device) never moves the streak backwards.
- M2: `activity` (XP per day for the heatmap) keeps at most the newest 800 days, to bound Firestore document size.
- M2: Smart Mix caps New words at 20% of the session, but tops up with New words when there aren't enough practised words (needed for beginners).
- M2: The last Matching pair (solvable by elimination) earns XP but never changes mastery. On a never-seen word it leaves the word "New".
- M3: IndexedDB database `lgx`. Every event is written in one strict-durability transaction (id = UUID, per-device seq) **before** the UI shows its result. Rows are scoped by owner (`guest` or uid), and snapshots and prefs are keyed `learning:<owner>` / `prefs:<owner>`, so accounts never see each other's local data.
- M3: The learning store (`src/local/store.ts`) = snapshot + re-applied pending events, deduped by event id. `record` and `setBase` are serialized. The React hooks are `useLearning` and `useLearningStore`.
- M3: Carried into M4: refresh mounted screens at local midnight; serialize and validate timezone/goal changes.
- M4: The store stores **canonical** IANA names (Asia/Saigon → Asia/Ho_Chi_Minh) even though Node's and Edge's zone lists only know the legacy name. UI language, translation language and the first-run language choice are per-owner prefs in the store.
- M4: Preview states (`?preview=skeleton|drafts`, inside the hash: `#/dictionary?preview=skeleton`) work only in dev and in the Playwright `e2e` build mode (`npm run build:e2e` → `dist-e2e`). The production build compiles them out.
- M4: Example highlighting matches the headword ignoring case, spaces, hyphens and diacritics, and allows -s/-es/-ed/-d/-ing (all 162 examples are covered by a test).
- M4: The whole product works as a guest, offline, in EN/VI: Dictionary, Practice hub, Flashcards, Multiple Choice, Matching, Typing, Summary, Progress, Home. The Settings, Auth and Onboarding routes are placeholders until M5.
- M4: Session results travel in router state as a compact `moves` list (not raw engine outcomes).
- M4: An independent UI/UX review against the mockups found 5 Important issues, all fixed: sticky desktop shell, Skip in Multiple Choice, guest Settings entry, non-stencil numbers (the stencil "0" read as "()"), solid mobile header.
- M4: Test gates: `tests/e2e/a11y-layout.spec.ts` audits every screen at 1440/834/390 (overflow, targets ≥ 40px, names, WCAG AA contrast, console errors).
- Housekeeping for the user: a screenshot script once created an empty stray folder `D:\d`. It's safe to delete (the files were moved).
- M5: Firebase is emulator-first (project `demo-lgx`, no real project needed for development). The SDK loads lazily, and `check:bundle` enforces that it stays out of the main entry chunk.
- M5: Security Rules: owner-only access, verified email or Google required, key allow-lists, size caps, day-doc ids limited to a ~799-day window (caps documents per account), timezone change at most once per 24 h with server timestamps. 33 emulator tests.
- M5: Sync: one transaction per ≤200 events, deduped by event id inside the transaction; events are marked synced only after commit. Two-device convergence and lost-ack idempotency are tested.
- M5: Accounts: email/password with verification (verification read from the ID token) and Google popup. Sign-out clears the account's local cache except unsynced events. Guest import: automatic for a new account, an Add/Discard prompt for an existing one.
- M5: Settings, Export/Import (zod-validated; hostile files are rejected or filtered, so they can't block sync) and account deletion (re-auth → server-only reads → purge every day doc → learning → profile → auth user → local wipe; resumable; unverified accounts skip the purge).
- M5: Every task got an independent review (most capable model for rules, sync, auth and deletion). Fix rounds: 5.1 ×1, 5.2 ×1, 5.4 ×1, 5.5 ×2.
- M6: A write the server permanently rejects is quarantined (bisection), so one bad event can't stall an account. A no-op probe first tells account/rules failures (status "error", nothing quarantined) from bad events. Each flush stops after 20 quarantined events or 60 rejected transactions to protect the Spark quota. Settings → Your data shows the count with "Try again".
- M6: Sign-in and onboarding load lazily (entry chunk 589 kB; the rest is React and the router). Resilience e2e: Firebase unreachable (guest and signed-in), offline then online, tab closed mid-session.
- M6: Deploy workflow: on push to `main`, all suites (unit, rules, sync, e2e, emulator e2e) then a build with `VITE_BASE=/<repo>/` published via GitHub Pages Actions. It refuses an emulator build. A local build under `/logistics-glossary/` was smoke-tested.
- M6 final numbers: unit 234, rules 33, sync 41, e2e 100 (+4 skips), emulator e2e 18.
- Final whole-branch review (2026-11-28, independent, most capable model): 0 Critical; all 5 Review Focus items pass. Fixed: background retries now back off while sync is in "error" (protects the shared Spark read quota), and older browsers that only know legacy zone names (e.g. Europe/Kiev) no longer fail to start. 10 minors deferred (listed in the ledger, "Final: minor").
- Deferred minors (6.1a review): no back-off while sync status is "error" (retries every 60 s, ≤62 transactions each); a device clock >2 days ahead quarantines valid events (recover with Try again); status says "synced" while quarantined answers exist (count shown in Settings); quarantine count is stale in other open tabs.
- Commands: `npm run emulators`, `npm run test:rules`, `npm run test:sync`, `npm run test:e2e:emulator` (need Java 21; first run downloads the emulator jars).

## Commands (Node 22)
- `npm run dev`: dev server.
- `npm test`: unit tests (Vitest).
- `npm run test:e2e`: Playwright. It builds the e2e mode and serves it on port 4173 automatically.
- `npm run lint` / `npm run typecheck` / `npm run build`.
