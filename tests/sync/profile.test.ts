import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, type Firestore } from "firebase/firestore";
import { createProfile, profileToPrefs, readProfile } from "../../src/firebase/profile";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-lgx",
    firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
});
afterAll(async () => {
  await env.cleanup();
});

const db = (uid: string, token: Record<string, unknown>) => env.authenticatedContext(uid, token).firestore() as unknown as Firestore;

describe("onboarding profile", () => {
  it("is accepted by the rules, with a canonical time zone and server stamps", async () => {
    const d = db("carol", { email_verified: true });
    expect(await readProfile(d, "carol")).toBeNull();
    await createProfile(d, "carol", { displayName: "  Carol Tran  ", uiLanguage: "vi", translationLanguage: "vi", timezone: "Asia/Saigon", dailyGoalXp: 120 });
    const raw = (await getDoc(doc(d, "users/carol"))).data();
    expect(raw).toMatchObject({ displayName: "Carol Tran", uiLanguage: "vi", translationLanguage: "vi", timezone: "Asia/Ho_Chi_Minh", dailyGoalXp: 120, schemaVersion: 1 });
    expect(raw?.onboardedAt?.toMillis()).toBeGreaterThan(0);
    expect(raw?.timezoneChangedAt?.toMillis()).toBeGreaterThan(0);
    const p = await readProfile(d, "carol");
    expect(p && profileToPrefs(p)).toEqual({ languageChosen: true, uiLanguage: "vi", translationLanguage: "vi", timeZone: "Asia/Ho_Chi_Minh", dailyGoalXp: 120 });
  });

  it("accepts UTC and a Google sign-in without email_verified", async () => {
    const d = db("dan", { firebase: { sign_in_provider: "google.com" } });
    await createProfile(d, "dan", { uiLanguage: "en", translationLanguage: "none", timezone: "UTC", dailyGoalXp: 60 });
    expect((await readProfile(d, "dan"))?.timezone).toBe("UTC");
  });

  it("is rejected for an unverified email account", async () => {
    const d = db("erin", { email_verified: false });
    await assertFails(createProfile(d, "erin", { uiLanguage: "en", translationLanguage: "vi", timezone: "UTC", dailyGoalXp: 60 }));
  });
});
