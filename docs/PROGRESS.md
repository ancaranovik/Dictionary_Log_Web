# Implementation progress

Plan: `docs/superpowers/plans/2026-11-27-logistics-glossary.md`. The detailed per-task ledger is in `.superpowers/sdd/2026-11-27-logistics-glossary/progress.md` (git-ignored; `git log` is the fallback record).

## How to resume in a new session
1. Read `CLAUDE.md`, this file, then the plan.
2. Use Node 22 for this project. The global default stays Node 18 for other projects. Either:
   - run `nvm use 22.23.5` in a terminal before working (`nvm use 18.20.8` switches back), or
   - prefix commands with the Node 22 folder: `PATH="/c/Users/minhl/AppData/Local/nvm/v22.23.5:$PATH"` (bash).
3. Continue at the first milestone below that isn't ✅.

## Execution strategy (agreed 2026-11-27)

| Milestone | Mode |
|---|---|
| 0 Foundation | Native |
| 1 Content | Native + independent data-verification subagent |
| 2 Learning engine | Subagent-driven |
| 3 Local persistence | Subagent-driven |
| 4 Screens and games | Native + UI/UX review |
| 5 Firebase | Subagent-driven |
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
| 0 Foundation | 🔄 in progress | |
| 1 Content | ⏳ | |
| 2 Learning engine | ⏳ | |
| 3 Local persistence | ⏳ | |
| 4 Screens and games | ⏳ | |
| 5 Firebase | ⏳ | |
| 6 Hardening and release | ⏳ | |

## Decisions made during implementation
(Rulings that deviate from or refine the plan, newest last.)
