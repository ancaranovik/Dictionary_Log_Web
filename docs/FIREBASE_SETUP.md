# Creating the real Firebase project (Task 5.6)

This needs your Google account, so you do it. It takes about 15 minutes. **Never add a billing account or upgrade to Blaze.** Everything below works on the free Spark plan.

## 1. Create the project
1. Open https://console.firebase.google.com and sign in.
2. **Add project**. Suggested name: `logistics-glossary`. Note the **Project ID** it shows.
3. Google Analytics: **turn it off** (the app doesn't need it).
4. Once it's created, check the bottom of the left menu: it should say **Spark (no-cost)**. Don't press "Upgrade".

## 2. Turn on sign-in
1. **Build → Authentication → Get started**.
2. **Sign-in method** tab:
   - **Email/Password**: Enable the first switch only. Leave "Email link (passwordless)" off, since we agreed not to use magic links.
   - **Google**: Enable, choose a "Project support email", then Save.
3. **Settings → Authorized domains**:
   - Click **Add domain** and enter `<your-github-username>.github.io`.
   - `localhost` is already in the list; keep it for development.

## 3. Create the Firestore database
1. **Build → Firestore Database → Create database**.
2. Choose **Standard edition**.
3. Location: **asia-southeast1 (Singapore)**, closest to Vietnam. *You can't change this later.*
4. Choose **Production mode**. The app's rules will replace the default rules; production mode starts with nothing open, which is the safe choice.

## 4. Register the web app and get the config
1. **Project settings** (gear icon) → **General** → **Your apps** → the **`</>`** (Web) icon.
2. Nickname: `web`. **Don't** tick Firebase Hosting (we use GitHub Pages).
3. Firebase shows a `firebaseConfig` block. Copy these 4 values and send them to me:
   - `apiKey`
   - `authDomain`
   - `projectId`
   - `appId`

> These values are **public by design**: they end up in the website's source anyway. Security comes from the Security Rules, not from hiding the key. They're safe to paste into the chat.

## 5. Add a second owner (so the project can never be orphaned)
1. **Project settings → Users and permissions → Add member**.
2. Enter your friend's Google account email and choose the role **Owner**.

## 6. Deploy the Security Rules (one-time terminal step)
Run these in PowerShell inside `D:\Work\Web_Dictionary`:

```powershell
nvm use 22.23.5
npx firebase login
npx firebase deploy --only firestore:rules --project prod
```

- `firebase login` opens a browser for you to sign in. It's **your** action; I won't log in on your behalf.
- `prod` is the alias for the `logistics-glossary` project in `.firebaserc`. The `default` project stays the emulator (`demo-lgx`), so a stray command can never touch the real project by accident.
- Expected result: `Deploy complete!`.
- Afterwards you can run `nvm use 18.20.8` to switch back.

## 7. Restrict the API key (do this last, once the site works)

> **Deferred (user decision, 2026-11-28):** do this step only **after the site is deployed to GitHub Pages** (Task 6.2), once the final `https://<user>.github.io/<repo>/` address works. Claude will remind you after the deploy.
1. Open https://console.cloud.google.com → choose the same project → **APIs & Services → Credentials**.
2. Open the key named **Browser key (auto created by Firebase)**.
3. **Application restrictions → Websites**, then add:
   - `https://<your-github-username>.github.io/*`
   - `http://localhost:*/*`
4. Save.

## Also send me
- The **GitHub repository** name you want to publish to (for example `logistics-glossary`), for Task 6.2.
- I won't push or deploy anything until you confirm.
