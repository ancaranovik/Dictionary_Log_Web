import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, doc, getDoc, setDoc, type Firestore } from "firebase/firestore";
import { createProfile, profileToPrefs, readProfile, readProfileWithStamp, saveProfile } from "../../src/firebase/profile";
import { readRemoteEvents } from "../../src/firebase/history";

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

describe("settings profile", () => {
  const base = { displayName: "Fay", uiLanguage: "en", translationLanguage: "vi", timezone: "UTC", dailyGoalXp: 60 } as const;

  /** A profile whose time zone last changed `hoursAgo` hours ago (written with the rules off). */
  async function seeded(uid: string, hoursAgo: number) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `users/${uid}`), {
        ...base,
        schemaVersion: 1,
        onboardedAt: Timestamp.fromMillis(Date.now() - 100 * 3600_000),
        timezoneChangedAt: Timestamp.fromMillis(Date.now() - hoursAgo * 3600_000),
      });
    });
    return db(uid, { email_verified: true });
  }

  it("writes the full profile, keeps onboardedAt and the stamp when the zone is unchanged", async () => {
    const d = await seeded("fay", 1);
    const before = await readProfileWithStamp(d, "fay");
    await assertSucceeds(saveProfile(d, "fay", { ...base, displayName: "", dailyGoalXp: 120 }, { timezoneChanged: false }));
    const raw = (await getDoc(doc(d, "users/fay"))).data();
    expect(raw).toMatchObject({ dailyGoalXp: 120, timezone: "UTC", schemaVersion: 1 });
    expect(raw?.displayName).toBeUndefined();
    expect(raw?.onboardedAt).toBeDefined();
    expect((await readProfileWithStamp(d, "fay"))?.timezoneChangedAt).toBe(before?.timezoneChangedAt);
  });

  it("allows a time-zone change after 24 h (stored canonical) and rejects a second one within 24 h", async () => {
    const d = await seeded("gus", 25);
    await assertSucceeds(saveProfile(d, "gus", { ...base, timezone: "Asia/Saigon" }, { timezoneChanged: true }));
    const after = await readProfileWithStamp(d, "gus");
    expect(after?.profile.timezone).toBe("Asia/Ho_Chi_Minh");
    expect(Date.now() - (after?.timezoneChangedAt ?? 0)).toBeLessThan(60_000);
    await assertFails(saveProfile(d, "gus", { ...base, timezone: "Europe/Paris" }, { timezoneChanged: true }));
  });

  it("reads the synced history from every day doc", async () => {
    const d = db("hal", { email_verified: true });
    const today = new Date().toISOString().slice(0, 10);
    await setDoc(doc(d, `users/hal/days/${today}`), { day: today, events: [{ id: "a" }, { id: "b" }, "junk"] });
    expect((await readRemoteEvents(d, "hal")).map((e) => e.id)).toEqual(["a", "b"]);
  });
});
