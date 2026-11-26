# Digital Logistics Glossary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the production web app for looking up and learning the 80-term logistics glossary. It runs as a static React site on GitHub Pages, with guest play, Firebase accounts, and cross-device sync of learning progress.

**Architecture:**
- **Static content:** terms, translations, examples, topics and pairs are files in the repo.
- **Scoring:** a pure TypeScript scoring engine turns *learning events* into state.
- **Local queue:** every mutation (answer, session end, bookmark) is an event with a UUID, persisted first in an IndexedDB queue.
- **Sync:** a sync service replays queued events into Firestore inside transactions, deduplicating by event ID.
- **Firebase isolation:** Firebase loads lazily, so guests (and everyone, if Firebase is down) keep a fully working app.

**Tech Stack:**
- App: Node 22 LTS, Vite, React, TypeScript (strict), React Router (`HashRouter`), i18next + react-i18next, `idb`, `zod`, Firebase JS SDK (Auth + Firestore).
- Tests: Vitest + Testing Library + `fake-indexeddb`, Playwright, Firebase Emulator Suite + `@firebase/rules-unit-testing`.
- CI/CD: GitHub Actions.

**Spec** (read all four before starting):
- `CLAUDE.md`: confirmed requirements, learning model, game rules, scoring, design system.
- `docs/architecture/2026-11-27-firebase-architecture.md`: backend, data model, sync, rules.
- `docs/architecture/2026-11-27-cloud-accounts-impact.md`: sections 5 (timezone), 6 (i18n), 7 (examples), 8 (motion/loading), 9 (preview mode) and 11 (guest mode) still apply.
- `mockups/`: approved visual design. Port it; don't redesign it.

## Global Constraints

**Platform and cost**
- Node ≥ 22.12 (Vite requirement). Use `nvm use 22` on the dev machine; CI uses Node 22.
- Java 21 is needed only for the Firestore/Auth emulators.
- Firebase **Spark plan only**. No Cloud Functions, no Cloud Storage, nothing that needs a billing account. Never upgrade to Blaze.
- GitHub Pages hosting. `HashRouter` only. Vite `base` = `/<repo-name>/`.
- Firebase loads via dynamic `import()` from `src/firebase/`. No other module imports `firebase/*` statically.

**Content**
- Source glossary text (term, IPA, EN definition, VN meaning) is **verbatim** and never edited by code or by hand. Topics, pairs, codes and examples live in separate fields or files.
- Examples have `status: "draft" | "reviewed"`. Production builds render only `reviewed`. Drafts appear only in DEV or under `?preview=`.

**Sync and data**
- Every learning event has `id = crypto.randomUUID()`. Scoring an event ID twice is a bug.
- An event is written to IndexedDB **before** the UI shows its result. Correctness never depends on a request sent at page close (`visibilitychange` flush is best-effort only).

**UI and language**
- UI language and translation language are separate settings. Ship `en` and `vi`. `zh ja ko de fr es` are listed as "coming soon" and can't be selected.
- Motion animates transform and opacity only, respects `prefers-reduced-motion`, and uses tokens from `src/styles/tokens.css`.
- Developer/preview controls exist only when `import.meta.env.DEV` or under `?preview=`. They never reset a running session.
- Fonts are self-hosted (Merriweather, Be Vietnam Pro, Big Shoulders Stencil, Andika; subsets latin, latin-ext, vietnamese). There is no runtime dependency on Google Fonts.
- Keep the scope to what's agreed. No leaderboards, social features or extra games.

**Workflow**
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

**Scoring values (`src/learning/scoring.config.ts`, verbatim from CLAUDE.md)**

| Setting | Value |
|---|---|
| Status thresholds | learning <40, familiar 40–79, mastered ≥80 **and** `typedUnaided` |
| Flashcards | again −3, hard +3, good +6 |
| Multiple Choice | correct +8, wrong −8 |
| Matching | first try `min(5, othersLeft)`; wrong −5 (once per word per session) |
| Typing | first try +15, after fix +8, after hint +4, wrong or skipped −10 |
| Daily cap per word | +20 / −20 |
| Review intervals | learning 1 day, familiar 3 days, mastered 7 days; wrong or again → due today |
| XP per answer | correct +10, typing correct +15, flashcard rating +5 (any rating) |
| XP bonuses | combo +2 per step (max +10), session complete +20, matching best time +30 |
| Streak | a day counts when ≥1 session completes |
| Weak word | a 0 in the last 3 results, or practised with score <40 |
| Smart Mix | overdue first, then recent mistakes, then New words (`smartMixNewShare: 0.2`) |
| Daily goal options (XP) | 30, 60, 120, 200; default 60 |

## Review Focus

These five failure modes aren't covered by any single feature test, but would hurt real users. Each has a pinned test in the task named.

1. **The same events are flushed twice** (retry after a timeout whose write actually succeeded). Expected: the second flush changes nothing. *Pinned in Task 5.3 `flush is idempotent when the first commit succeeded but the client never saw the ack`.*
2. **A session runs past midnight in the account timezone.** Expected: each answer counts toward its own day's cap; the streak counts both days only if a session completed on each. *Pinned in Task 2.3 `answers either side of midnight use separate daily caps`.*
3. **The browser reports a legacy timezone alias** (`Asia/Saigon`). Expected: it's treated as `Asia/Ho_Chi_Minh`, and never replaced by a different city with the same offset. *Pinned in Task 2.1 `canonicalTimeZone`.*
4. **Firebase blocked or offline at startup.** Expected: the boot screen still dismisses, and the Dictionary and all games work in guest mode. *Pinned in Task 6.1 e2e `app works with Firebase unreachable`.*
5. **A malformed or hostile import file** (wrong format, 50,000 events, future timestamps, unknown term IDs). Expected: it's rejected with a clear message, or only valid events are imported, and nothing crashes. *Pinned in Task 5.5 `import rejects …` and `import drops …` tests.*

---

## File Structure

```
package.json, vite.config.ts, tsconfig.json, playwright.config.ts, vitest.config.ts
firebase.json, firestore.rules, firestore.indexes.json, .firebaserc
.github/workflows/ci.yml, deploy.yml
content/
  source/digital-glossary.txt       verbatim extraction of the .docx (provenance)
  terms.json  topics.json  pairs.json
  translations/vi.json
  examples/en.json  examples/vi.json
tools/
  extract-glossary.py               (from mockups/_tools; writes content/*.json)
  art/iso.py                        (from mockups/_tools; writes src/assets/art/*.svg)
src/
  main.tsx  App.tsx  routes.tsx
  styles/   tokens.css components.css motion.css (ported from mockups/assets)
  assets/art/  port-hero.svg ship-departure.svg container-stack.svg favicon.svg
  content/  types.ts  load.ts  search.ts
  i18n/     index.ts  en.json  vi.json  languages.ts
  learning/ types.ts  scoring.config.ts  day.ts  engine.ts  select.ts  stats.ts
  local/    db.ts  queue.ts  store.ts  device.ts
  firebase/ app.ts  auth.ts  sync.ts  paths.ts  deleteAccount.ts  config.ts
  data/     exportImport.ts
  ui/       Shell.tsx BootScreen.tsx Icon.tsx StatusGlyph.tsx Skeleton.tsx motion.ts …
  screens/  Home Dictionary Practice Summary Progress Settings Auth Onboarding (one folder each)
  games/    flashcards/ choice/ matching/ typing/ session.ts
tests/
  unit/…   rules/…   sync/…   e2e/…
docs/MAINTENANCE.md
```

---

# Milestone 0: Repository and foundation

**Testable outcome:** `npm run build` and `npm test` pass in CI. The app shell (sidebar, bottom nav, empty routes) renders with the ported design tokens.

### Task 0.1: Repository, toolchain and app shell

**Files:**
- Create: `.gitignore` (node_modules, dist, coverage, .env.local, playwright-report, test-results, firebase-debug.log)
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `playwright.config.ts`, `index.html`
- Create: `src/main.tsx`, `src/App.tsx`, `src/routes.tsx`
- Create: `src/styles/tokens.css`, `components.css`, `motion.css` (copied from `mockups/assets/`; keep the `--primary-ink` and `--text-muted` contrast fixes)
- Create: `src/ui/Shell.tsx`, `src/ui/Icon.tsx` (port icon paths from `mockups/assets/shell.js`)
- Create: `.github/workflows/ci.yml`
- Test: `tests/unit/shell.test.tsx`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces:
  - Routes: `/`, `/dictionary`, `/dictionary/:termId`, `/practice`, `/play/:game`, `/summary`, `/progress`, `/settings`, `/auth`, `/onboarding`.
  - `<Shell>` wraps every route except `/play/*`, `/summary`, `/auth` and `/onboarding`.
  - `<Icon name="home"|… />`.

- [ ] **Step 1:** Ask the user before running `nvm install 22 && nvm use 22`. It changes their global Node version. Verify: `node --version` prints v22.x.
- [ ] **Step 2:** `git init`, add `.gitignore`, then commit the existing docs, mockups and CLAUDE.md: `chore: initial import of design docs and mockups`.
- [ ] **Step 3:** Scaffold Vite React-TS. Add Vitest, Testing Library, jsdom, Playwright, React Router and ESLint. Scripts: `dev`, `build`, `preview`, `test` (`vitest run`), `test:e2e` (`playwright test`), `lint`, `typecheck` (`tsc -b`).
- [ ] **Step 4:** Write `tests/unit/shell.test.tsx`:
  - `renders four nav links with accessible names Home, Dictionary, Practice, Progress`.
  - `marks the current route with aria-current="page"`.
- [ ] **Step 5:** Run `npx vitest run tests/unit/shell.test.tsx`. Expected: FAIL (no Shell).
- [ ] **Step 6:** Implement `Shell` (sidebar, mobile bar, bottom nav; markup from `mockups/assets/shell.js`) and the routes with placeholder screens. Use a `HashRouter`, and pass the `viewTransition` prop to nav links.
- [ ] **Step 7:** Run `npm test`. Expected: PASS.
- [ ] **Step 8:** Write `tests/e2e/smoke.spec.ts` against `npm run preview`: at 1440×900 and 390×844, each route loads with no console errors and `scrollWidth <= clientWidth`. Run `npm run build && npx playwright test smoke`. Expected: PASS.
- [ ] **Step 9:** Add `ci.yml` (on push/PR, Node 22): `npm ci`, `lint`, `typecheck`, `test`, `build`, Playwright with Chromium.
- [ ] **Step 10:** Commit `feat: app shell, design tokens and CI`.

### Task 0.2: Self-hosted fonts, boot screen and motion helpers

**Files:**
- Create: `public/fonts/*.woff2` and `src/styles/fonts.css` (`@font-face`, `font-display: swap`, unicode-ranges for latin, latin-ext, vietnamese)
- Create: `src/ui/BootScreen.tsx` (port `mockups/assets/boot.*`), `src/ui/motion.ts` (port `mockups/assets/motion.js` as typed `countUp`, `flyTo`, `burst`, `pulse`, `prefersReducedMotion`), `src/ui/Skeleton.tsx`
- Test: `tests/unit/boot.test.tsx`, `tests/unit/motion.test.ts`

**Interfaces:**
- Produces:
  - `<BootScreen ready: boolean />`: invisible for the first 300 ms (CSS delay), then fades out when `ready`, and unmounts on `animationend`. Rendered by `App` until `appReady` (fonts + content + auth state resolved, or auth timed out after 4 s → guest).
  - Motion helpers:
    - `countUp(el: HTMLElement, to: number, opts?)`
    - `flyTo(from: Element, to: Element, text: string): Promise<void>`
    - `burst(el: Element)`
    - `pulse(el: Element)`

- [ ] **Step 1:** Write the tests:
  - `boot screen is removed without ever becoming visible when ready before 300ms` (fake timers; assert the element is gone and computed opacity was never above 0).
  - `boot screen stays while not ready`.
  - `flyTo resolves immediately when reduced motion is set`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Download the woff2 subsets (Google Fonts, OFL licensed); add the licence files to `public/fonts/`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Then grep `dist/` for `fonts.googleapis.com`. Expected: 0 matches.
- [ ] **Step 5:** Commit `feat: self-hosted fonts, boot screen, motion helpers`.

---

# Milestone 1: Content

**Testable outcome:** content files load, type-check and pass integrity tests. Adding a term is documented and enforced by those tests.

### Task 1.1: Content files and loader

**Files:**
- Create: `tools/extract-glossary.py` (from `mockups/_tools/extract_glossary.py`; output `content/*.json` instead of a JS global; also write `content/source/digital-glossary.txt`)
- Create: `content/terms.json`, `topics.json`, `pairs.json`, `translations/vi.json`
- Create: `src/content/types.ts`, `src/content/load.ts`
- Test: `tests/unit/content.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type TermId = string; type TopicId = 'customs'|'ports'|'warehouse'|'road'|'cargo'|'docs';
  interface Term { id: TermId; code: string; term: string; ipa: string; en: string; topic: TopicId }
  interface Translation { termId: TermId; text: string; status: 'source'|'draft'|'reviewed' }
  interface Example { id: string; termId: TermId; en: string; status: 'draft'|'reviewed' }
  interface ExampleTranslation { exampleId: string; lang: string; text: string; status: 'draft'|'reviewed' }
  interface Content { terms: Term[]; byId: Record<TermId, Term>; topics: {id: TopicId; name: string}[];
    pairs: [TermId, TermId][]; pairOf: Record<TermId, TermId[]>;
    translation(lang: string, id: TermId): Translation | undefined;
    examples(id: TermId, opts: { includeDrafts: boolean }): Example[];
    exampleTranslation(exampleId: string, lang: string, opts: { includeDrafts: boolean }): ExampleTranslation | undefined }
  function loadContent(): Content   // static JSON imports, no network
  ```

- [ ] **Step 1:** Run the extractor on the user's .docx (path from CLAUDE.md). Commit its output, including `content/source/digital-glossary.txt`.
- [ ] **Step 2:** Write `tests/unit/content.test.ts`:
  - `has exactly 80 terms with unique ids and codes LGX 001…LGX 080`.
  - `term, ipa, en and vi text match content/source/digital-glossary.txt verbatim` (re-parse the txt in the test with the same line regex).
  - `every term has a valid topic`.
  - `every pair references existing terms and no term pairs with itself`.
  - `every vi translation has status "source"`.
- [ ] **Step 3:** Run it. Expected: FAIL (no loader).
- [ ] **Step 4:** Implement `types.ts` and `load.ts`.
- [ ] **Step 5:** Run it. Expected: PASS.
- [ ] **Step 6:** Commit `feat: content files and loader with verbatim checks`.

### Task 1.2: Draft examples for all 80 terms

**Files:**
- Create: `content/examples/en.json` and `content/examples/vi.json`. Start from `mockups/assets/examples.js` (9 terms); write 2–3 real-world sentences for every remaining term, all `status: "draft"`.
- Modify: `tests/unit/content.test.ts`

- [ ] **Step 1:** Add the tests:
  - `every term has 2 or 3 examples`.
  - `each example contains its term (case-insensitive, allowing plural -s)`.
  - `each example has a vi translation`.
  - `examples() hides drafts unless includeDrafts`.
- [ ] **Step 2:** Run them. Expected: FAIL. Write the examples. Run again. Expected: PASS.
- [ ] **Step 3:** Commit `content: draft examples for all terms (unreviewed)`.

### Task 1.3: Search

**Files:**
- Create: `src/content/search.ts`
- Test: `tests/unit/search.test.ts`

**Interfaces:**
- Produces: `fold(s: string): string` (NFD, strip combining marks, đ→d, lowercase) and `searchTerms(content: Content, query: string, lang: string): Term[]`. Results are ranked: term prefix, then term contains, then definition, then translation.

- [ ] **Step 1:** Write the tests:
  - `"thue" finds the 9 terms whose vi text contains "thuế"/"thuê"`. This matches the mockup result; assert the exact count against the fixture.
  - `"DEMUR" ranks Demurrage first`.
  - `empty query returns all 80 in glossary order`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: diacritic-insensitive search`.

---

# Milestone 2: Learning engine (pure TypeScript)

**Testable outcome:** every agreed learning rule is covered by unit tests, with no browser APIs involved.

### Task 2.1: Types, config and day/timezone helpers

**Files:**
- Create: `src/learning/types.ts`, `src/learning/scoring.config.ts`, `src/learning/day.ts`
- Test: `tests/unit/day.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type Status = 'new'|'learning'|'familiar'|'mastered';
  type GameId = 'flashcards'|'choice'|'matching'|'typing';
  type AnswerResult =
    | { game: 'flashcards'; rating: 'again'|'hard'|'good' }
    | { game: 'choice'; correct: boolean; comboStep: number }
    | { game: 'matching'; outcome: 'first-try'|'wrong'; othersLeft: number; comboStep: number }
    | { game: 'typing'; outcome: 'first-try'|'after-fix'|'after-hint'|'wrong'; comboStep: number };
  interface EventBase { id: string; deviceId: string; seq: number; at: number; day: string; sessionId: string }
  type LearningEvent = EventBase & (
    | { kind: 'answer'; termId: TermId; result: AnswerResult }
    | { kind: 'session'; game: GameId; matchingTimeMs?: number; matchingKey?: string }
    | { kind: 'bookmark'; termId: TermId; on: boolean });
  interface WordState { score: number; status: Status; typedUnaided: boolean; due: string | null;
    lastSeen: number | null; recent: (0|1)[] }
  interface DayDoc { day: string; xp: number; sessions: number; answers: number;
    wordDaily: Record<TermId, { plus: number; minus: number }>;
    matchingWrong: Record<string /*sessionId:termId*/, true>; eventIds: string[] }
  interface LearningState { schemaVersion: 1; words: Record<TermId, WordState>; bookmarks: TermId[];
    xpTotal: number; streak: { current: number; best: number; lastActiveDate: string | null };
    activity: Record<string, number>; matchingBest: Record<string, number>; updatedAt: number }
  const SCORING = { … } as const; type ScoringConfig = typeof SCORING   // values from Global Constraints
  function canonicalTimeZone(tz: string, supported: string[]): string
  function localDay(at: number, timeZone: string): string      // 'YYYY-MM-DD' via Intl
  function addDays(day: string, n: number): string
  function dayDiff(a: string, b: string): number               // b - a in whole days
  function emptyState(): LearningState
  ```

- [ ] **Step 1:** Write `tests/unit/day.test.ts`:
  - `localDay(2026-11-27T16:59:00Z, 'Asia/Ho_Chi_Minh') === '2026-11-27'` and `localDay(2026-11-27T17:00:00Z, same) === '2026-11-28'`.
  - `localDay` across the US DST change: `America/New_York` 2026-11-01 05:30Z → `2026-11-01`.
  - `canonicalTimeZone('Asia/Saigon', ['Asia/Ho_Chi_Minh']) === 'Asia/Ho_Chi_Minh'`.
  - `canonicalTimeZone('Asia/Ho_Chi_Minh', ['Asia/Saigon']) === 'Asia/Saigon'` (reverse lookup).
  - `canonicalTimeZone('Asia/Saigon', ['Asia/Bangkok']) !== 'Asia/Bangkok'` (never substitute by offset).
  - `addDays('2026-02-28', 1) === '2026-03-01'`.
  - `dayDiff('2026-12-31','2027-01-01') === 1`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement; use the alias table from `mockups/settings.html` as `TZ_ALIASES`. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: learning types, scoring config, day helpers`.

### Task 2.2: Mastery and spaced repetition

**Files:**
- Create: `src/learning/engine.ts`
- Test: `tests/unit/engine.mastery.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface EngineCtx { state: LearningState; days: Record<string, DayDoc>; dailyGoalXp: number }
  interface ApplyOutcome { ctx: EngineCtx; applied: boolean; xp: number; masteryDelta: number;
    statusBefore?: Status; statusAfter?: Status }
  function applyEvent(ctx: EngineCtx, ev: LearningEvent, cfg?: ScoringConfig): ApplyOutcome   // pure; never mutates input
  function applyEvents(ctx: EngineCtx, evs: LearningEvent[], cfg?): { ctx: EngineCtx; outcomes: ApplyOutcome[] }
      // sorted by (at, deviceId, seq); skips ids already in days[ev.day].eventIds
  function statusOf(w: WordState, cfg?): Status
  ```

- [ ] **Step 1:** Write the tests. One per rule; the names state the expected value:
  - `typing first-try on a new word gives +15 and status learning`.
  - `flashcard again gives -3 but score never below 0`.
  - `score 100 without typedUnaided stays familiar`.
  - `typing after-fix does not set typedUnaided`.
  - `typing first-try sets typedUnaided and score>=80 becomes mastered`.
  - `matching first-try with othersLeft 7 gives +5, with othersLeft 2 gives +2, last pair (0) gives 0`.
  - `matching wrong twice for the same word in one session subtracts 5 once`.
  - `daily plus cap: four typing first-tries in one day add exactly +20`.
  - `daily minus cap: three wrong answers subtract at most -20`.
  - `new word gets due = day + 1 after a correct answer`.
  - `practising before due keeps the existing due date`.
  - `wrong answer or again sets due = event day`.
  - `due word answered correctly as familiar gets day + 3`.
  - `recent keeps the last 3 results; matching last pair records nothing`.
  - `applying the same event id twice is a no-op (applied=false)`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: mastery and spaced repetition engine`.

### Task 2.3: XP, combo, streak, bookmarks, sessions

**Files:**
- Modify: `src/learning/engine.ts`
- Test: `tests/unit/engine.xp-streak.test.ts`

- [ ] **Step 1:** Write the tests:
  - `choice correct with comboStep 0 gives 10 XP, comboStep 3 gives 16, comboStep 9 gives 20 (bonus capped at +10)`.
  - `typing correct gives 15 + combo bonus`.
  - `flashcard any rating gives 5 XP`.
  - `wrong answers give 0 XP`.
  - `session event gives 20 XP and increments days[day].sessions`.
  - `matching session with a new best time for its key gives +30 and stores matchingBest`.
  - `streak: first session sets current 1; next-day session 2; same-day session unchanged; gap of 2 days resets to 1; best keeps max`.
  - `streak: an event day earlier than lastActiveDate (timezone moved west) counts as lastActiveDate, no double count`.
  - `answers either side of midnight use separate daily caps` (Review Focus 2).
  - `bookmark on/off events toggle bookmarks idempotently`.
  - `activity[day] accumulates XP`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: XP, combo, streak, bookmarks`.

### Task 2.4: Word selection and derived stats

**Files:**
- Create: `src/learning/select.ts`, `src/learning/stats.ts`
- Test: `tests/unit/select.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type Source = { kind: 'all' } | { kind: 'smart' } | { kind: 'weak' } | { kind: 'saved' } | { kind: 'topic'; topic: TopicId };
  function selectWords(content: Content, state: LearningState, today: string, source: Source,
    count: 5|10|20|'all', rng?: () => number): TermId[]
  function isWeak(w: WordState | undefined): boolean
  function isDue(w: WordState | undefined, today: string): boolean
  function displayStreak(state: LearningState, today: string): number   // 0 if lastActive < yesterday
  function masteryCounts(state: LearningState, ids: TermId[]): Record<Status, number>
  function choiceOptions(content: Content, termId: TermId, rng?): TermId[]   // 4, pairs first, then topic, then any
  ```

- [ ] **Step 1:** Write the tests:
  - `smart mix of 10 puts the most-overdue first, then recent mistakes, and includes at most 2 new words`.
  - `weak source returns only weak words`.
  - `saved source returns bookmarks`.
  - `topic source stays in topic`.
  - `count all returns every matching word`.
  - `choiceOptions for demurrage includes detention and 4 unique ids including demurrage`.
  - `displayStreak is 0 when last active was two days ago`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement (seedable `rng` for determinism). Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: word selection and stats`.

---

# Milestone 3: Local persistence (guest mode foundation)

**Testable outcome:** progress survives reload, offline periods and closed tabs, with no Firebase code involved.

### Task 3.1: IndexedDB event queue and device identity

**Files:**
- Create: `src/local/db.ts` (`idb`, DB `lgx`, version 1, stores `events` keyPath `id` with index `byStatus`, `snapshot` key `learning`, `meta`), `src/local/queue.ts`, `src/local/device.ts`
- Test: `tests/unit/queue.test.ts` (uses `fake-indexeddb/auto`)

**Interfaces:**
- Produces:
  ```ts
  function getDeviceId(): Promise<string>         // UUID stored in meta, created once
  function nextSeq(): Promise<number>             // monotonic, stored in meta, atomic within one IDB transaction
  interface QueuedEvent { event: LearningEvent; owner: 'guest' | string /*uid*/; synced: boolean }
  function enqueue(ev: Omit<LearningEvent,'id'|'deviceId'|'seq'>, owner): Promise<LearningEvent>  // persists before resolving
  function pending(owner): Promise<LearningEvent[]>
  function markSynced(ids: string[]): Promise<void>     // deletes them
  function reassignOwner(from: 'guest', to: string): Promise<number>
  function allEvents(owner): Promise<LearningEvent[]>   // guest history for export
  ```

- [ ] **Step 1:** Write the tests:
  - `enqueued event survives closing and reopening the db` (simulates a reload).
  - `ids are unique across 1,000 enqueues`.
  - `seq is strictly increasing even with 50 concurrent enqueue calls`.
  - `deviceId is stable across reopen`.
  - `markSynced removes only the given ids`.
  - `reassignOwner moves guest events to the uid`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: persistent IndexedDB event queue`.

### Task 3.2: Learning store

**Files:**
- Create: `src/local/store.ts`
- Test: `tests/unit/store.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface LearningStore {
    getSnapshot(): { state: LearningState; today: string; pendingCount: number; syncStatus: SyncStatus };
    subscribe(cb: () => void): () => void;                // for useSyncExternalStore
    record(e: NewEvent): Promise<ApplyOutcome>;           // enqueue (await IDB) → apply locally → notify
    setBase(remote: { state: LearningState; days: Record<string, DayDoc> }): void  // from sync; re-applies pending on top
    setTimeZone(tz: string): void; setDailyGoal(xp: number): void;
  }
  type SyncStatus = 'guest' | 'synced' | 'pending' | 'offline' | 'error' | 'unverified';
  type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never  // in learning/types.ts
  type NewEvent = DistributiveOmit<LearningEvent, 'id'|'deviceId'|'seq'|'day'>  // day is filled from the account time zone
  function createLearningStore(owner: 'guest' | string): Promise<LearningStore>
  function useLearning(): ReturnType<LearningStore['getSnapshot']>   // React hook
  ```
  - Guest base state (`{ state, days }`) is persisted to the `snapshot` store after each `record`. For the guest, pending events are never deleted, because they are the import source.

- [ ] **Step 1:** Write the tests:
  - `record persists the event before resolving` (spy: IDB put completes before the promise resolves).
  - `state after reload equals state before` (create store, record 5 events, create a new store, compare).
  - `setBase with remote state re-applies only events not in remote eventIds`.
  - `today follows the account time zone, not the device`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: learning store with local persistence`.

---

# Milestone 4: Screens and games (fully usable as guest)

**Testable outcome:** the whole product works offline as a guest in EN/VI. Every e2e test passes with no Firebase configured.

### Task 4.1: i18n

**Files:**
- Create: `src/i18n/index.ts`, `src/i18n/en.json`, `src/i18n/vi.json`, `src/i18n/languages.ts`
- Test: `tests/unit/i18n.test.ts`

**Interfaces:**
- Produces:
  - `LANGUAGES: { code; native; english; ui: boolean; translation: boolean }[]` for the 8 languages; only `en` and `vi` are enabled.
  - `usePrefs(): { uiLanguage; translationLanguage; setUi(l); setTranslation(l) }`. Guest preferences are stored in IDB `meta`; account preferences come from the profile.
  - A first-run language prompt: dismissible, defaulting to `navigator.language`.

- [ ] **Step 1:** Write the tests:
  - `en and vi have identical key sets`.
  - `no string in en.json is empty`.
  - `pluralised strings render "1 term"/"80 terms"`.
  - `coming-soon languages cannot be selected`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement, and move every UI string from the mockups into keys. The Vietnamese UI copy is written by Claude; flag it in `docs/MAINTENANCE.md` for the user to proofread. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: i18n en/vi with separate translation language`.

### Task 4.2: Dictionary

**Files:**
- Create: `src/screens/Dictionary/*` (port `mockups/dictionary.html`: list, filters, two-column detail, mobile slide-in, confusable box, mastery block, examples with translation toggle, speak button, bookmark)
- Test: `tests/unit/dictionary.test.tsx`, `tests/e2e/dictionary.spec.ts`

**Interfaces:**
- Consumes: `searchTerms`, `useLearning`, `store.record({kind:'bookmark'})`, `content.examples(id, {includeDrafts: import.meta.env.DEV || preview})`.

- [ ] **Step 1:** Write the tests:
  - Unit: `filters by topic, status and saved`, `bookmark toggles via a bookmark event`.
  - Unit: `drafts hidden in production mode` (mock `import.meta.env.DEV=false`).
  - E2E: `"thue" shows 9 rows`, `empty state offers Clear filters`, `deep link #/dictionary/detention opens detention`.
  - E2E: `mobile: tapping a row opens detail, Back closes it`.
  - E2E: `skeleton shows under ?preview=skeleton (dev only)`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: dictionary`.

### Task 4.3: Session framework and Practice hub

**Files:**
- Create: `src/games/session.ts`, `src/screens/Practice/*` (port `mockups/practice.html`: game list with impact bars, setup panel/sheet, Quick review), `src/ui/PlayLayout.tsx` (top bar, progress segments, combo, XP counter, feedback footer from `mockups/assets/play.css`)
- Test: `tests/unit/session.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface SessionConfig { game: GameId; source: Source; count: 5|10|20|'all';
    choiceType?: 'mixed'|'term-vn'|'def-term'|'term-def'; flashFront?: 'term'|'meaning'; matchingPairs?: 4|6|8 }
  function useSession(cfg: SessionConfig): { sessionId; words: TermId[]; index; combo; xp;
    answer(termId, result: AnswerResult): Promise<ApplyOutcome>; finish(extra?): Promise<void> }
      // comboStep comes from consecutive correct answers; finish() records the session event, then navigates to /summary
  ```
  - Route: `/play/:game?cfg=<base64url JSON>`. The summary reads the session's outcomes from router state.
  - `matchingPairs` default: 4 below 480 px wide, 6 otherwise.
  - Under `term-vn`, if the translation language has no translation, the question falls back to `def-term` (CLAUDE.md i18n rule).

- [ ] **Step 1:** Write the tests:
  - `combo resets on a wrong answer`.
  - `comboStep passed to events equals consecutive corrects before this answer`.
  - `finish records exactly one session event`.
  - `answer awaits persistence before returning`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: session framework and practice hub`.

### Task 4.4: Multiple Choice

**Files:**
- Create: `src/games/choice/*` (port `mockups/quiz.html` without any state switcher; XP fly-up, combo burst, feedback sheet)
- Test: `tests/e2e/choice.spec.ts`

- [ ] **Step 1:** Write the e2e tests:
  - `plays 5 questions continuously and lands on summary` (keys 1–4 and Enter).
  - `Check with nothing picked shows "Pick an answer first."`.
  - `wrong answer shows the right term, its IPA, VN, and what was picked`.
  - `distractors for demurrage include detention`.
  - `reload mid-session keeps already-answered events` (assert via the dictionary mastery afterwards).
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: multiple choice`.

### Task 4.5: Flashcards

**Files:**
- Create: `src/games/flashcards/*` (port `mockups/flashcards.html`: stack, 3D flip, Again/Hard/Got it with keys 1–3, swipe after flip, reverse-front option)
- Test: `tests/e2e/flashcards.spec.ts`

- [ ] **Step 1:** Write the e2e tests:
  - `Space flips and shows ratings`.
  - `ratings are hidden before flipping`.
  - `rating 3 advances to the next card and records a flashcard event`.
  - `swipe right past 90px rates good (mobile viewport)`.
  - `meaning-first shows the definition on the front`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: flashcards`.

### Task 4.6: Matching

**Files:**
- Create: `src/games/matching/*` (term ↔ translation tiles; tap left then right; count-up timer; best time per `matchingKey` = source+count)
- Test: `tests/unit/matching.test.ts`, `tests/e2e/matching.spec.ts`

- [ ] **Step 1:** Write the tests:
  - Unit: `othersLeft equals remaining unmatched pairs minus one at the moment of a first-try match`.
  - Unit: `a pair first tried wrong is not first-try later`.
  - E2E: `completing a board records a session event with matchingTimeMs`.
  - E2E: `new best time shows the +30 XP reward`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: matching`.

### Task 4.7: Typing Challenge

**Files:**
- Create: `src/games/typing/normalize.ts`, `src/games/typing/*`
- Test: `tests/unit/typing.test.ts`, `tests/e2e/typing.spec.ts`

**Interfaces:**
- Produces: `normalizeAnswer(s): string` (fold + strip spaces and hyphens) and `judge(input, term): 'correct'|'almost'|'wrong'` ('almost' = Levenshtein distance 1 after normalising).

- [ ] **Step 1:** Write the tests:
  - `"ad valorem" is correct for Advalorem`.
  - `"Entrepôt" is correct for Entrepot`.
  - `"Demurage" is almost`.
  - `after "almost", one fix then correct records outcome after-fix`.
  - `using any hint then correct records after-hint`.
  - `hints reveal in order: vn meaning, first letter, letter count`.
  - `Skip records wrong`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: typing challenge`.

### Task 4.8: Summary, Progress, Home

**Files:**
- Create: `src/screens/Summary/*` (port `mockups/summary.html`: ship-departure animation, count-ups, moved-words list from the session's `ApplyOutcome`s)
- Create: `src/screens/Progress/*` (port `mockups/progress.html`: container yard, heatmap from `state.activity`, topic table, 7-day due forecast, weak list, and a skeleton while the account state is loading)
- Create: `src/screens/Home/*` (port `mockups/home.html` with the animated `port-hero.svg`, the due count, and the guest prompt banner)
- Copy: `tools/art/iso.py` and `src/assets/art/*.svg` from mockups
- Test: `tests/e2e/progress.spec.ts`, `tests/unit/summary.test.tsx`

- [ ] **Step 1:** Write the tests:
  - Unit: `summary lists only words whose score changed, with signed deltas`.
  - E2E: `after a session the yard shows the practised word filled`.
  - E2E: `home due count equals selectWords smart due count`.
  - E2E: `guest prompt appears on summary and never blocks Continue`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: summary, progress, home`.

### Task 4.9: Guest-mode quality gate

**Files:**
- Create: `tests/e2e/a11y-layout.spec.ts` (ports the audit from the mockup checks: no horizontal overflow, targets ≥ 40 px, accessible names, WCAG AA contrast, zero console errors; at 1440, 834 and 390 px for every route)

- [ ] **Step 1:** Run `npx playwright test a11y-layout`. Expected: PASS. Fix anything it reports in the owning screen.
- [ ] **Step 2:** Commit `test: layout and accessibility gate`.

---

# Milestone 5: Firebase accounts and sync

**Testable outcome:** the Rules tests and the sync tests pass against the local Emulator, and sign-in works in the browser against the emulator. No real Firebase project is needed until Task 5.6.

### Task 5.1: Firebase wiring (lazy, emulator-first)

**Files:**
- Create: `firebase.json` (emulators: auth 9099, firestore 8080; rules file), `.firebaserc`, `src/firebase/config.ts` (reads `VITE_FIREBASE_*`; when they're missing the app stays guest-only), `src/firebase/app.ts`, `src/firebase/paths.ts`
- Modify: `package.json` scripts: `emulators` (`firebase emulators:start`), `test:rules` and `test:sync` (`firebase emulators:exec --only auth,firestore "vitest run tests/rules|tests/sync"`)

**Interfaces:**
- Produces:
  - `getFirebase(): Promise<{ auth: Auth; db: Firestore } | null>`. It uses dynamic `import('firebase/…')`, resolves `null` on any failure or missing config, and connects to the emulators when `VITE_USE_EMULATORS=1`.
  - Paths: `profileDoc(uid)`, `learningDoc(uid)` (`users/{uid}/state/learning`), `dayDoc(uid, day)`, `daysCol(uid)`.

- [ ] **Step 1:** Write `tests/unit/firebase-lazy.test.ts`:
  - `getFirebase resolves null when config is missing`.
  - `main bundle has no firebase code` (build, then assert the entry chunk doesn't contain `firestore.googleapis.com`).
- [ ] **Step 2:** Run it. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: lazy firebase wiring with emulator support`.

### Task 5.2: Firestore Security Rules

**Files:**
- Create: `firestore.rules`, `firestore.indexes.json` (empty)
- Test: `tests/rules/rules.test.ts` (`@firebase/rules-unit-testing`)

**Rules to implement** (from the architecture doc, section 7):
- **Ownership:** only the owner may access `users/{uid}`, `users/{uid}/state/learning` and `users/{uid}/days/{day}`, and only with `email_verified == true` or `firebase.sign_in_provider == 'google.com'`. Everything else is denied.
- **Profile:** keys only from `displayName, uiLanguage, translationLanguage, timezone, timezoneChangedAt, dailyGoalXp, onboardedAt, schemaVersion`.
- **Field rules:**
  - `displayName` is a string of at most 60 characters.
  - `uiLanguage` is in `['en','vi']`. `translationLanguage` is in `['vi','none']`.
  - `dailyGoalXp` is in `[30,60,120,200]`.
  - `timezone` matches `^[A-Za-z_]+(/[A-Za-z0-9_+\\-]+){1,2}$`.
- **Timezone changes:** a change requires `timezoneChangedAt == request.time` and the previous `timezoneChangedAt` (if any) older than 24 h.
- **learning doc:** keys only from the `LearningState` fields; `words.size() <= 2000`, `bookmarks.size() <= 2000`, `activity.size() <= 800`.
- **days doc:** the id matches `^\\d{4}-\\d{2}-\\d{2}$`, `eventIds.size() <= 3000`, keys only from the `DayDoc` fields (plus `events` for history).

- [ ] **Step 1:** Write the tests:
  - `owner can read and write own docs`.
  - `other user cannot read or write`.
  - `unauthenticated cannot read anything`.
  - `unverified email user is denied, google user allowed`.
  - `unknown profile field rejected`.
  - `dailyGoalXp 45 rejected`.
  - `timezone change within 24h rejected, after 24h allowed`.
  - `day id "2026-13-1x" rejected`.
  - `owner can list and delete own days`.
- [ ] **Step 2:** Run `npm run test:rules`. Expected: FAIL. Write the rules. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: firestore security rules with emulator tests`.

### Task 5.3: Sync service

**Files:**
- Create: `src/firebase/sync.ts`
- Test: `tests/sync/sync.test.ts` (emulator; two independent Firebase app instances signed in as the same user simulate two devices)

**Interfaces:**
- Consumes: `pending(owner)`, `markSynced`, `applyEvents`, paths.
- Produces:
  ```ts
  interface FlushResult { applied: number; skippedDuplicates: number }
  function createSync(deps: { db: Firestore; uid: string; store: LearningStore; queue: typeof import('../local/queue') }): {
    flush(): Promise<FlushResult>;      // one runTransaction: read learning + day docs for pending days,
                                        // applyEvents (dedupe by eventIds), write; then markSynced
    pull(): Promise<void>;              // read learning + today's day → store.setBase
    start(): () => void }               // triggers: after every 10 events, session finish, 'online',
                                        // visibilitychange hidden (best effort), app start, every 60 s while pending; returns stop()
  ```
  - At most 200 events per transaction; loop until the queue is empty.
  - Day docs append `events` (history) and `eventIds`.
  - Errors set the store `syncStatus` (`offline` / `error`). Events stay queued.

- [ ] **Step 1:** Write the tests:
  - `single device: 12 events flush into learning and day docs; local queue empties`.
  - `two devices flushing concurrently converge: final score equals applying the union once`.
  - `flush is idempotent when the first commit succeeded but the client never saw the ack` (Review Focus 1: run flush, then restore the same events into the queue, flush again, and assert docs are unchanged and `skippedDuplicates === n`).
  - `events from 3 different days update 3 day docs and respect each day's cap`.
  - `network failure leaves events queued and syncStatus offline` (terminate the Firestore instance mid-flush).
  - `pull applies remote state and re-applies only unsynced local events`.
- [ ] **Step 2:** Run `npm run test:sync`. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: transactional event sync with dedupe`.

### Task 5.4: Auth, guest import and onboarding

**Files:**
- Create: `src/firebase/auth.ts`, `src/screens/Auth/*` (port `mockups/auth.html`), `src/screens/Onboarding/*` (port `mockups/onboarding.html`), `src/ui/MergePrompt.tsx`, `src/ui/VerifyEmailBanner.tsx`
- Test: `tests/sync/guest-import.test.ts`, `tests/e2e/auth.spec.ts` (against the emulators)

**Interfaces:**
- Produces:
  ```ts
  function signUpEmail(name, email, password): Promise<void>   // also sendEmailVerification
  function signInEmail(email, password): Promise<void>
  function signInGoogle(): Promise<void>                        // signInWithPopup; on popup-blocked → typed error, UI explains
  function resetPassword(email): Promise<void>
  function signOut(): Promise<void>                             // keeps nothing of the account locally except the queue if unsynced
  function useAuth(): { user: User | null; status: 'loading'|'guest'|'signed-in'; verified: boolean }
  ```
  - On first sign-in with no profile doc → `/onboarding`. Onboarding writes the profile with `canonicalTimeZone(detected)` and the chosen goal and languages.
  - **Guest import:**
    - When signing in to a new account (no learning doc): `reassignOwner('guest', uid)`, then `flush()`. No prompt.
    - When the account has a learning doc and there are guest events: show `MergePrompt` ("Add this device's guest progress to your account?"). Add → reassign and flush. Discard → delete the guest events.

- [ ] **Step 1:** Write the tests:
  - Sync: `guest events replay into a new account with caps recomputed`.
  - Sync: `merge into an existing account adds guest events once`.
  - Sync: `discard deletes guest events and leaves the account unchanged`.
  - Sync: `guest import twice (e.g. two tabs) does not double count`.
  - E2E: `sign-up validation messages`.
  - E2E: `sign-up → onboarding → home with a detected time zone`.
  - E2E: `unverified email shows the verify banner and does not sync`.
  - E2E: `password reset shows the check-your-email state`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: auth, onboarding, guest import`.

### Task 5.5: Settings, export/import, account deletion

**Files:**
- Create: `src/screens/Settings/*` (port `mockups/settings.html`), `src/data/exportImport.ts`, `src/firebase/deleteAccount.ts`
- Test: `tests/unit/exportImport.test.ts`, `tests/sync/delete.test.ts`, `tests/e2e/settings.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  interface ExportFileV1 { format: 'lgx-learning-export'; schemaVersion: 1; exportedAt: string;
    profile: { uiLanguage; translationLanguage; timezone; dailyGoalXp }; events: LearningEvent[] }
  function exportData(): Promise<Blob>                          // guest: IDB events; account: all days[].events + pending
  function parseImport(file: File): Promise<{ ok: true; events: LearningEvent[]; dropped: number } | { ok: false; reason: string }>
  function importEvents(events: LearningEvent[]): Promise<{ added: number; duplicates: number }>
      // enqueue under the current owner, keeping original ids → the engine/sync dedupe handles repeats
  function deleteAccount(password?: string): Promise<void>
      // reauthenticate → batch-delete days/* (≤ 400 per batch, loop) → state/learning → profile
      // → user.delete() → clear IDB. A marker in IDB meta resumes an interrupted deletion on the next start.
  ```
  - **Import validation** (zod):
    - The format and schema version must match.
    - At most 20,000 events per file.
    - Each event needs a known `termId`, `at <= now + 5 min`, and a well-formed `day`.
    - Invalid events are dropped and counted. A wrong format rejects the whole file.
  - **Time zone in Settings:** the change is offered at most once per 24 h, and the UI shows the next allowed time. "Use this device's time zone" is hidden when `sameTz`.

- [ ] **Step 1:** Write the tests:
  - Unit: `export then import into an empty guest store reproduces the same state`.
  - Unit: `import rejects a file with format "other"`.
  - Unit: `import rejects more than 20,000 events`.
  - Unit: `import drops events with future timestamps or unknown termIds and reports the count`.
  - Unit: `importing the same file twice adds nothing the second time`.
  - Sync: `deleteAccount removes profile, learning and every day doc (seed 40 days) and the auth user`.
  - Sync: `an interrupted deletion resumes on the next start`.
  - E2E: `goal change shows the toast`.
  - E2E: `delete requires typing DELETE`.
  - E2E: `time zone select shows Asia/Ho Chi Minh for Asia/Saigon devices` (Playwright `timezoneId: 'Asia/Saigon'`).
- [ ] **Step 2:** Run them. Expected: FAIL. Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit `feat: settings, export/import, account deletion`.

### Task 5.6: Real Firebase project (user-assisted)

**Files:**
- Create: `.env.production` (public web config only), `docs/MAINTENANCE.md`

- [ ] **Step 1: The user does this in the Firebase console;** Claude guides step by step.
  - Create the project on **Spark** (no billing account).
  - Enable the Email/Password and Google providers.
  - Add `<user>.github.io` to Authorized domains.
  - Create Firestore (Standard edition, production mode, region `asia-southeast1`).
  - Add a second Owner.
  - In Google Cloud Console → Credentials, restrict the browser API key by HTTP referrer to `https://<user>.github.io/*` and `http://localhost:*`.
- [ ] **Step 2:** Deploy the rules with `npx firebase deploy --only firestore:rules` (works on Spark). Expected: "Deploy complete".
- [ ] **Step 3:** Write `docs/MAINTENANCE.md`:
  - Owners and how to add one.
  - How to add terms, examples and reviews (status flip via PR).
  - How to deploy the app and the rules.
  - Quotas and what users see when one is hit.
  - "Never enable Blaze".
  - Emergency export.
- [ ] **Step 4:** Commit `docs: firebase setup and maintenance guide`.

---

# Milestone 6: Hardening and release

**Testable outcome:** the release checklist passes and the site is live on GitHub Pages.

### Task 6.1: Resilience and full e2e

**Files:**
- Create: `tests/e2e/resilience.spec.ts`

- [ ] **Step 1:** Write the tests:
  - `app works with Firebase unreachable` (route-abort `**googleapis.com**` and `**firebaseapp.com**`): the boot screen dismisses, the dictionary searches, and a 5-question Multiple Choice session completes (Review Focus 4).
  - `answers made offline sync after going online` (emulator; `context.setOffline(true/false)`).
  - `closing the tab mid-session loses no answered event` (close the page, reopen, assert the queue/learning state).
- [ ] **Step 2:** Run them. Expected: PASS (fix in the owning task's code if not).
- [ ] **Step 3:** Commit `test: resilience e2e`.

### Task 6.2: Deploy pipeline

**Files:**
- Create: `.github/workflows/deploy.yml` (on push to `main`: CI steps + `test:rules` + `test:sync` with Java 21 and `firebase-tools`, then `actions/upload-pages-artifact` + `actions/deploy-pages`)

- [ ] **Step 1:** Ask the user for the GitHub repository and get permission to push. Then push, enable Pages (source: GitHub Actions), and run the workflow. Expected: the site loads at `https://<user>.github.io/<repo>/`.
- [ ] **Step 2:** Production smoke: sign up a test account, finish one session, see the same progress in a second browser profile, delete the account.
- [ ] **Step 3:** Commit `ci: deploy to GitHub Pages`.

---

## Open items carried into execution

These don't block the start.

- **Who reviews examples and non-Vietnamese translations.** Until someone does, production shows no examples (all are `draft`).
- **Daily goal unit:** XP is assumed, as in the approved mockups.
- **Topic grouping and the 22 confusable pairs** are Claude's draft. Confirm them during Task 1.1.
- **Vietnamese UI copy** is to be proofread by the user (Task 4.1).
