# Maintenance guide — Digital Logistics Glossary

For whoever looks after the site after hand-off. The app is designed to need almost nothing: it's a static site on GitHub Pages plus Firebase on the free **Spark** plan.

## Golden rules
- **Never add a billing account and never upgrade Firebase to Blaze.** Everything works on Spark. Cloud Functions are not used.
- **Keep at least 2 Owners** on the Firebase project (Project settings → Users and permissions). If every owner's Google account disappears, Google deletes the project.
- **Never commit secrets.** The values in `.env.production` are public web config and are fine. A *service account* JSON key is a secret and must never be in the repo.

## Accounts and places
| What | Where |
|---|---|
| Code | https://github.com/ancaranovik/Dictionary_Log_Web (branch `main`) |
| Live site | https://ancaranovik.github.io/Dictionary_Log_Web/ |
| Firebase project | `logistics-glossary`: https://console.firebase.google.com |
| Web config | `.env.production` (public values) |
| Security Rules | `firestore.rules` (deployed with the command below) |

## Developer setup (Windows)
- Node **22.23.5** via nvm: `nvm use 22.23.5`. Other projects can stay on Node 18 with `nvm use 18.20.8`.
- Java 21, needed only for the Firebase emulators in tests.
- `npm ci`, then:

| Command | What it does |
|---|---|
| `npm run dev` | Local dev server (guest mode, no Firebase) |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests in guest mode |
| `npm run test:rules` / `npm run test:sync` / `npm run test:e2e:emulator` | Firebase tests on the local emulator (project `demo-lgx`, never the real one) |
| `npm run build` then `npm run check:bundle` | Production build, plus a check that Firebase isn't in the main bundle |

## Deploying
- **The site:** GitHub Actions builds and publishes to GitHub Pages on every push to `main` (see `.github/workflows/deploy.yml`). Pages source: **GitHub Actions**..
- **The Security Rules** (only when `firestore.rules` changes):
  ```powershell
  npx firebase login
  npx firebase deploy --only firestore:rules --project prod
  ```
  The `prod` alias points at the real project. The default alias is the emulator, so a plain `firebase deploy` can't hit production by accident.
- Run `npm run test:rules` before deploying new rules.

## Content: terms, examples, translations
- The 80 terms come **verbatim** from the glossary document. Never edit `term`, `ipa`, `en` or the Vietnamese meaning by hand. Change the source document and re-run:
  ```powershell
  python -I tools/extract-glossary.py "<path to digital glossary.docx>"
  ```
  The unit tests check the content against `content/source/digital-glossary.txt`.
- **Topics and confusable pairs:** edit the `TOPIC_OF` / `PAIRS` lists in `tools/extract-glossary.py`, then re-run it.
- **Example sentences** live in `content/examples/en.json` and `vi.json`. Each one has a `status`:
  - `draft`: written by Claude and **not shown** on the live site;
  - `reviewed`: shown. A teacher or logistics expert checks a sentence, then changes its status to `reviewed` in a pull request.
- **A new translation language** goes in `content/translations/<lang>.json`, and `isSelectable` in `src/i18n/languages.ts` lists which languages are selectable. Only enable a language once **every** entry is reviewed.
- **Interface wording** is in `src/i18n/en.json` and `vi.json`. A unit test enforces that both have the same keys.

## Free-plan limits (Spark) and what users see
| Limit | Value | If exceeded |
|---|---|---|
| Firestore reads / writes / deletes | 50k / 20k / 20k per day (reset around midnight Pacific time) | Signed-in learners keep playing; answers wait in the browser queue and sync the next day. Guests are unaffected. |
| Firestore storage | 1 GiB | Writes fail until data is removed (see "Abuse" below). |
| New accounts | 100 per hour per IP address | A whole class signing up on one school Wi-Fi at the same moment may need to wait an hour. |
| Verification / password-reset emails | 1000 / 150 per day | Ask learners to retry the next day. |

To check usage: Firebase console → **Usage and billing**.

## Abuse or an account that misbehaves
1. Firebase console → **Authentication → Users**: find the user, then ⋮ → **Delete account**. This also signs them out.
2. **Firestore Database**: open `users/<uid>`, then delete the document and its subcollections `state` and `days`.
3. Optional hardening if spam ever becomes a problem: enable **App Check** with reCAPTCHA v3 (free) and enforce it for Firestore.

## Learner data requests
- **Export:** learners can download their own data at any time in **Settings → Your data**.
- **Deletion:** learners can delete their own account and all data in **Settings → Account**.
- For someone who can't sign in, use the console steps under "Abuse" above.

## Emergency: the project or site breaks
- Guest mode doesn't need Firebase. Even if Firebase is down, the Dictionary and all games keep working.
- Each learner can export their own progress (Settings → Your data). There's no automatic backup on Spark.
- If Google changes the free tier: the app's data is plain JSON (the export format `lgx-learning-export` v1). Moving to another backend means reimplementing `src/firebase/*` against the same data model.

## Still to do (as of 2026-11-28)
- **Restrict the browser API key** to the GitHub Pages domain and localhost (setup guide step 7). This is deliberately deferred until the site is live on GitHub Pages.
- **Review the 162 example sentences** and the Vietnamese interface wording.
