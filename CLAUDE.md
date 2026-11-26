# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

Implementation is under way. **Read `docs/PROGRESS.md` first**: it covers the milestone status, the execution strategy, how to resume, and the Node 22 setup (this project uses Node 22.23.5 via nvm; the user's global default stays Node 18). The plan is `docs/superpowers/plans/2026-11-27-logistics-glossary.md`. Never push or deploy without asking the user.

## Product: Digital Logistics Glossary

A website for looking up and learning English logistics vocabulary. The design is still being brainstormed: do not write source code until the plan is agreed with the user.

### Confirmed requirements

- **Data source:** `digital glossary.docx` (the user's copy is in their Downloads folder) holds 80 terms. Each entry has a term, IPA, an English definition and a Vietnamese meaning, in the form `N. Term /IPA/ — EN: … | VN: …`.
- **Features:** Dictionary (search and look up), Flashcards, Multiple Choice quiz, Matching Game (term ↔ meaning), Typing Challenge (type the term from its definition), Learning Progress (personal progress tracking).
- **Hosting:** the frontend is a static build on GitHub Pages.
- **Accounts and cloud storage (changed 2026-11-27; replaces "no login, progress in the browser"):**
  - Users sign up and sign in. Each account's data is private and syncs across devices.
  - Stored per account: profile, Word Mastery, XP and streak, bookmarks, learning history, spaced-repetition state, language preferences, timezone, daily goal.
  - **Backend (APPROVED 2026-11-27): Firebase Authentication + Cloud Firestore on the Spark plan.** It costs nothing, needs no card, and isn't paused when idle. Supabase was dropped because free projects pause after about a week of low activity, and this site may sit unused for weeks.
  - Top priority: run long-term, free, with minimal maintenance after hand-off.
  - Never use Cloud Functions or any service that needs a billing account. Never upgrade to Blaze.
  - Sync requirements:
    - Every learning event has a globally unique ID, so it is never scored twice.
    - The sync queue persists in IndexedDB across reloads, offline periods and closed tabs.
    - Correctness never depends on sending a request at page close.
  - Required tests: concurrent multi-device learning, event resends and duplicates, and guest import.
  - Account deletion removes all user data, including every subcollection.
  - Users can export and import their learning data.
  - If Firebase is unavailable, the Dictionary and every game keep working in guest mode.
  - Don't expand the feature scope beyond what is agreed.
  - Design: `docs/architecture/2026-11-27-firebase-architecture.md`. It supersedes the Supabase backend parts of `2026-11-27-cloud-accounts-impact.md`; that doc's i18n, examples, motion, preview and guest sections still apply.
  - Do not create the Firebase project, scaffold or deploy until the user approves.
- **Framework (decided 2026-11-27):** React. The planned stack is Vite + TypeScript + React + i18next + Firebase (Auth + Firestore). Nothing is scaffolded until the architecture is approved.
- **Sign-in (decided 2026-11-27):** email + password, with email verification and password reset, and Google. No magic link. GitHub Pages is not Firebase Hosting, so Google sign-in uses `signInWithPopup` (redirect sign-in breaks on browsers that block third-party storage).
- **Guest mode (decided 2026-11-27):**
  - Without an account, users can use the Dictionary **and play every game**.
  - Guest progress lives in the browser, as events with a `client_event_id`.
  - On sign-up, those events are replayed into the account through the same scoring engine and sync transaction, not copied as totals.
  - On sign-in to an account that already has progress, ask the user before merging guest data. Never overwrite silently.
  - Prompts to create an account must never block play. Full rules are in section 11 of the analysis doc.
- **Scoring runs in the browser** (accepted by the user; Spark has no Cloud Functions).
  - A pure TypeScript scoring engine applies `scoring.config` and is fully unit-tested.
  - Answers are queued as events and synced to Firestore in batched transactions that replay events onto the latest state. This keeps multiple devices consistent and costs about 2–4 writes per session.
  - No anti-cheat beyond that: users can only affect their own data.
- **Security rules:**
  - Firestore Security Rules: only the signed-in owner can read or write `users/{uid}/**`. Validate field names, types and sizes. Deny everything else.
  - Never use test mode. Test the rules with the Firebase Emulator in CI.
  - Restrict the web API key by HTTP referrer (the GitHub Pages domain plus localhost).
  - Email/password accounts must verify their email before syncing.
  - Learning content is read-only static files in the repo, never stored in or editable through Firestore.
  - Keep at least 2 owners on the Firebase project so it can't become orphaned.
- **Timezone:**
  - Streak, daily mastery caps and daily goals use the **account's** IANA timezone (not the device's), computed in the browser with `Intl`.
  - Suggest the timezone from the browser and let users change it in Settings.
  - Handle timezone changes, midnight rollover and multiple devices (rules in the analysis doc). Security Rules enforce "change at most once per 24 hours".
  - Store canonical IANA names. Browsers may report legacy aliases (Edge: `Asia/Saigon`). Compare zones after normalising, and never substitute a different city that happens to share the offset.
- **Onboarding** after sign-up: interface language, timezone, daily goal.
- **i18n:**
  - **Interface language** and **vocabulary translation language** are separate settings.
  - Targets: en, vi first; later zh, de, fr, es, ja, ko, only once their translations are reviewed.
  - Never machine-translate at runtime. Never modify the source glossary data.
- **Vocabulary examples:**
  - 2–3 real-world logistics example sentences per term, with translations.
  - Stored separately from the source data, each with a `draft`/`reviewed` status. Only reviewed ones ship.
- **Motion and loading:**
  - One consistent motion system: page transitions, buttons, flashcard flip, answer feedback, combo, XP, summary.
  - Animate transform and opacity only. Respect reduced motion.
  - A branded loading screen and skeletons, with no artificial delays.
  - The Home illustration loops seamlessly (animated SVG/CSS, not GIF).
- **Developer controls** (state switchers, preview data) must never appear in normal use or in production builds. Mockups expose them only through `?preview=`.
- Modern, attractive, highly interactive UI that works on both desktop and mobile.
- Vocabulary data must be easy to extend later.
- Use the installed skills (design, UI/UX, testing) where they fit.
- **Audience:** students learning Logistics English, who use it both to look up terms and to memorize them through games. Balance learning and fun.
- **Look and feel:** it should feel like a real learning product with its own identity, not a simple homework site.
- **Language:** English UI by default, with the term's translation (Vietnamese first) shown alongside.
- **Games:** highly interactive, easy to understand, with instant feedback on every answer. Use the confusable pairs (e.g. Demurrage/Detention, Consignor/Consignee, Flotsam/Jetsam, Inward/Outward, Tare/Payload) to make better questions.
- **Topics:** group the 80 terms by topic.
- **Content is fixed:** keep the original term content (IPA, EN and VN text) exactly as in the source. Never rewrite definitions. Added fields such as topic are fine.
- **Out of scope:** social features (leaderboards, friends, sharing).

### Agreed learning model

- **Word Mastery:** each word has a status New → Learning → Familiar → Mastered. All games share it.
- **Weighted by game:** games count for different amounts. Recalling a term in the Typing Challenge counts more than choosing it in Multiple Choice or self-rating a Flashcard. The exact formula is not decided yet; agree on each game's rules first.
- **Nothing is locked:** users may play any game or topic at any time.
- **Review:** there is a "Review Weak Words" mode. Words the user often gets wrong, or hasn't reviewed in a while, come up first.
- **XP is separate from Mastery:** XP measures engagement (with a daily streak and in-game combos). Mastery measures how well a word is remembered. Never mix them.
- **Keep it simple:** avoid over-engineering.
- **Gamification must never distort Word Mastery.** Put the learning experience first, but it should still feel like a real game.

### Agreed game rules (MVP)

**Common to all games**
- No time limit in normal play.
- Instant feedback after every answer: correct/wrong, plus the right answer with its IPA and Vietnamese meaning.
- Combos give extra XP only.
- An end screen shows the score, XP earned, and words that moved up or down a level.

**Session setup**
- Number of words: 5, 10, 20, or all matching words.
- Source: All Words, Smart Mix, Weak Words, Bookmarked Words, or one topic.
- Matching has its own pair-count setting, sized to the screen.

**Flashcards**
- Front shows the term, IPA and a pronunciation button. Flip to see the EN definition and VN meaning.
- Self-rate with Again / Hard / Got it (buttons, or swipe on mobile).
- Optional reverse direction (meaning first).

**Multiple Choice**
- Question types: term → VN meaning, EN definition → term, term → EN definition. The user picks one type or Mixed.
- 4 options. Distractors come from confusable pairs first, then the same topic.

**Matching**
- Pairs are term ↔ VN meaning, with a count-up timer and best time per topic.
- A pair matched correctly on the first try earns a little Mastery, less as fewer options remain.
- The last pair earns nothing, since it can be solved by elimination.

**Typing Challenge**
- Show the EN definition; the user types the term.
- Tiered hints: VN meaning → first letter → letter count.
- Matching ignores case, spaces, hyphens and accents ("ad valorem" is accepted for "Advalorem").
- An answer one character off shows "Almost!" and allows one fix.
- Mastery tells apart: correct first try, correct after the fix, and correct after a hint.

**Dictionary**
- Search by term, EN text or VN text. VN search ignores diacritics ("thue" finds "Thuế").
- Filter by topic and by Mastery status.
- The word detail shows "Don't confuse with: …".
- Users can bookmark words and start a session from their bookmarks.

### Agreed scoring (gameplay is final)

All point values, thresholds, caps and review intervals live in **one central config file**. Never hardcode them across the source, so they can be rebalanced after real testing.

**Word Mastery: a score of 0–100 per word**

| Status | Condition |
|---|---|
| New | Never practised |
| Learning | Practised, below 40 points (0 points still counts as Learning) |
| Familiar | 40–79 points, or 80+ points without the Typing condition |
| Mastered | 80+ points **and** at least one Typing answer correct on the first try with no hints |

| Event | Points |
|---|---|
| Flashcard Again / Hard / Got it | −3 / +3 / +6 |
| Multiple Choice correct / wrong | +8 / −8 |
| Matching, first-try correct | +1 per other option left, max +5; the last pair gets +0 |
| Matching, wrong | −5 (at most once per word per session) |
| Typing correct first try / after the fix / after a hint | +15 / +8 / +4 |
| Typing wrong or skipped | −10 |

- **Daily caps per word:** at most +20 and at most −20 per day.

**Spaced repetition**
- After practice, the next review is due in 1 day (Learning), 3 days (Familiar) or 7 days (Mastered).
- A wrong answer or Flashcard "Again" makes the word due now.
- Overdue words are only flagged "Due"; their score never drops.
- **Practising early keeps the due date** (Claude's call). If a word is practised before it is due, its existing due date stays. A new due date is set only when the word was due, new, or answered wrong. This stops repeated practice from pushing reviews further out.
- **Smart Mix:** most-overdue words first, then recent mistakes, then a few New words.
- **Weak Words:** wrong in any of the last 3 attempts, or practised but below 40 points.

**XP and streak (engagement only; never touches Mastery, never locks or unlocks content)**
- Correct answer +10, Typing correct +15.
- Combo +2 per step, at most +10 per answer.
- Finishing a session +20. A Matching best time +30.
- Flashcards: +5 per card rated, the same for every rating so honest "Again" ratings are not penalised (Claude's call).
- Daily streak: a day counts when at least one session is finished.

### Design brief (from the user; the design itself is not final yet)

- **Three inspirations, none copied:**
  - **Logistics visual identity:** isometric illustrations of containers, ports, ships, warehouses and transport.
  - **Duolingo-style learning feel:** XP, streak, combo, progress indicators, micro-interactions, tactile buttons, answer feedback, and a rewarding summary screen.
  - **LeetCode-style functional feel:** a clear list and lookup layout, search, filters, topic tags, mastery indicators, a stats dashboard, and a focused practice space.
- **Palette:**
  - Main: indigo blue, royal blue, sky blue, white, soft lavender.
  - Accents: lime green, magenta, teal.
  - Gradients (teal/blue/violet) only in a few chosen places.
  - The user's reference image is the main source for colour and art direction, but it has not been received yet.
- **Tone:** modern, clean, playful and professional. Youthful but not childish.
- **Theme:** light, with white and lavender backgrounds.
- **Type:** modern and readable, with full Vietnamese and IPA support.
- **Quality bar:** responsive; smooth animation that doesn't hurt performance; one consistent design system across all pages.
- **Avoid:** templated AI-dashboard looks, overused gradients, glassmorphism, and grids of identical cards.

### Design system (draft: final once the user approves the mockups)

The reference image is `references/design-reference.png.png` (note the double extension). It is an isomorphic "Port Logistics" landing page:
- An airy periwinkle backdrop with a large white rounded panel.
- A navy serif headline.
- Pill-shaped buttons in periwinkle blue.
- Containers in sky blue, magenta and lime.
- A teal → blue → violet gradient used only in one corner.

**Colour tokens** (sampled from the image; contrast checked against WCAG AA)

| Token | Hex | Role |
|---|---|---|
| `bg` | `#E4E9FF` | Page backdrop (periwinkle-lavender) |
| `surface` | `#FFFFFF` | Main panels |
| `surface-soft` | `#F4F6FF` | Rows, inputs, quiet areas |
| `line` | `#DBDFF8` | Borders and dividers |
| `ink` | `#223075` | Headings and primary text (12:1 on white) |
| `ink-deep` | `#18105A` | Logo, strongest emphasis |
| `text` | `#4A5578` | Body text (7.3:1). The reference's grey `#8B96A3` is too faint for body text |
| `primary` | `#3F63E8` | Buttons with white text (5:1) |
| `primary-soft` | `#5177F6` | Large fills, selected states, focus ring |
| `sky` | `#5FBCFE` | Info, Learning status |
| `lime` | `#8EE65A` | Correct answers, Mastered. A fill only, always with `ink` text |
| `teal` | `#14B8A6` | Familiar status (a fill). Teal text uses `#0A7570` |
| `magenta` | `#E04FCF` | Decoration only (illustrations, streak, highlights). Never feedback |
| `rose` | `#E11D48` | Wrong answers and errors. Soft background `#FFF1F3`, text `#BE123C` |
| `gradient` | `#3DD69E → #4A7FF1 → #8972F6` | Only for the XP bar, the Mastered badge and Home art |

- **Mastery colours:** New (lavender grey) → Learning (sky) → Familiar (teal) → Mastered (lime). Every status also has an icon and a text label.

**Typography**
- **Headings: Merriweather** (variable). Matches the serif headline in the reference.
- **UI and body: Be Vietnam Pro.**
- **Big Shoulders Stencil:** only for the logo, container codes and a few big numbers (score, XP, streak).
- **IPA:** must render all 80 IPA strings correctly. Use Be Vietnam Pro if it covers every glyph, otherwise Andika (an SIL font with full IPA).
- All four fonts have Vietnamese subsets on Google Fonts.

**Identity and layout rules**
- **Container codes** (e.g. `LGX 025`) are a small secondary detail, not a main visual.
- **Navigation:** a sidebar on desktop, a bottom nav on mobile, and no navigation during play.
- **Page character:** Home carries the Logistics identity (isometric art). Dictionary is functional, LeetCode-style, with a two-column list and detail. Practice is a Duolingo-style learning space.
- **Illustrations:** none on focused learning screens. The summary screen has a "ship leaves port" animation.
- **Avoid:** grids of identical cards, gradients outside the three places above, glassmorphism.

**Later, not in MVP:** a Challenge Mode for Multiple Choice and Typing (e.g. as many answers as possible in 60 seconds).

## Mockups (design review stage)

`mockups/` holds static, high-fidelity prototypes for design review. They are not the app: there is no real scoring and no saved progress.
- Open `mockups/index.html` to switch between screens and Desktop/Tablet/Mobile sizes.
- Serve the folder over HTTP (the summary page fetches its SVG). The `mockups` entry in `.claude/launch.json` runs `python -m http.server 5180`.
- **Reuse candidates once approved:**
  - Design tokens: `assets/tokens.css`.
  - Components: `assets/components.css`.
  - Isometric art: `assets/art/*.svg`, generated by `_tools/iso.py`.
  - Glossary data: `assets/glossary.js`, generated from the .docx by `_tools/extract_glossary.py`. Topics and confusable pairs in that script are a draft for the user to review.
- Learner data (XP, streak, mastery) is mocked in `assets/shell.js`.
- **Screens:** auth, onboarding, home (with boot screen), dictionary (with draft examples), practice, flashcards, quiz, progress, summary, settings.
- **Shared assets:**
  - Motion system: `assets/motion.css` (tokens in `tokens.css`, page transitions via View Transitions) and `assets/motion.js` (XP fly-up, count-up, combo burst).
  - Boot screen: `assets/boot.*`.
  - Draft example sentences: `assets/examples.js` (status `draft`, not reviewed).
- **Preview states** exist only behind `?preview=` (`correct`, `wrong`, `loading`, `skeleton`) and are linked from the index. Normal screens never show developer controls.

## Agent skills

Project-scoped skills are managed with the `skills` CLI (`npx skills`):

- Skill sources live in `.agents/skills/`, and `.claude/skills/` holds symlinks to them. Edit the files in `.agents/skills/`, not the symlinks.
- `skills-lock.json` records the installed skills and their sources. Commit it alongside `.agents/skills/`.
- The `skills` CLI needs Node.js 20.12 or newer. The machine's default Node is 18 (managed by nvm4w), so run the CLI through a temporary Node 22 instead of switching the global version:

  ```powershell
  npx -y -p node@22 -p skills -- skills add <owner/repo> [--skill <name>]
  ```
