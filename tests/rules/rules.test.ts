import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Firestore,
} from "firebase/firestore";

const ALICE = "alice";
const BOB = "bob";
const HOUR = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR;

/** UTC calendar date `offsetDays` from now, as "YYYY-MM-DD" (the rules parse ids as UTC dates). */
function isoDay(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);
}
const TODAY = isoDay(0);
const YESTERDAY = isoDay(-1);

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-lgx",
    firestore: {
      rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
});

// --- contexts -------------------------------------------------------------

function verified(uid: string): Firestore {
  return env.authenticatedContext(uid, { email_verified: true }).firestore() as unknown as Firestore;
}
function unverified(uid: string): Firestore {
  return env.authenticatedContext(uid, { email_verified: false }).firestore() as unknown as Firestore;
}
function google(uid: string): Firestore {
  return env
    .authenticatedContext(uid, { firebase: { sign_in_provider: "google.com" } })
    .firestore() as unknown as Firestore;
}
function anon(): Firestore {
  return env.unauthenticatedContext().firestore() as unknown as Firestore;
}

// --- valid fixtures -------------------------------------------------------

function profile(): Record<string, unknown> {
  return {
    displayName: "Alice",
    uiLanguage: "en",
    translationLanguage: "vi",
    timezone: "Asia/Ho_Chi_Minh",
    dailyGoalXp: 60,
    schemaVersion: 1,
  };
}

function learning(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    words: { t1: { score: 10, status: "learning", typedUnaided: false, due: null, lastSeen: null, recent: [1] } },
    bookmarks: ["t1"],
    xpTotal: 120,
    streak: { current: 1, best: 2, lastActiveDate: "2026-11-27" },
    activity: { "2026-11-27": 120 },
    matchingBest: { "topic:a": 30000 },
    updatedAt: 1764200000000,
  };
}

function dayDoc(day = TODAY): Record<string, unknown> {
  return {
    day,
    xp: 40,
    sessions: 1,
    answers: 4,
    wordDaily: { t1: { plus: 6, minus: 0 } },
    matchingWrong: { "s1:t1": true },
    eventIds: ["e1", "e2"],
    events: [{ id: "e1", kind: "answer" }],
  };
}

async function seed(path: string, data: Record<string, unknown>): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, path), data);
  });
}

const PROFILE = (uid: string) => `users/${uid}`;
const LEARNING = (uid: string) => `users/${uid}/state/learning`;
const DAY = (uid: string, day = TODAY) => `users/${uid}/days/${day}`;

// --- tests ----------------------------------------------------------------

describe("ownership and access", () => {
  it("owner can read and write own docs", async () => {
    const db = verified(ALICE);
    await assertSucceeds(setDoc(doc(db, PROFILE(ALICE)), profile()));
    await assertSucceeds(getDoc(doc(db, PROFILE(ALICE))));
    await assertSucceeds(setDoc(doc(db, LEARNING(ALICE)), learning()));
    await assertSucceeds(getDoc(doc(db, LEARNING(ALICE))));
    await assertSucceeds(setDoc(doc(db, DAY(ALICE)), dayDoc()));
    await assertSucceeds(getDoc(doc(db, DAY(ALICE))));
    await assertSucceeds(updateDoc(doc(db, PROFILE(ALICE)), { dailyGoalXp: 120 }));
    await assertSucceeds(updateDoc(doc(db, LEARNING(ALICE)), { xpTotal: 130 }));
    await assertSucceeds(updateDoc(doc(db, DAY(ALICE)), { xp: 50 }));
  });

  it("other user cannot read or write", async () => {
    await seed(PROFILE(ALICE), profile());
    await seed(LEARNING(ALICE), learning());
    await seed(DAY(ALICE), dayDoc());
    const db = verified(BOB);
    await assertFails(getDoc(doc(db, PROFILE(ALICE))));
    await assertFails(getDoc(doc(db, LEARNING(ALICE))));
    await assertFails(getDoc(doc(db, DAY(ALICE))));
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), profile()));
    await assertFails(setDoc(doc(db, LEARNING(ALICE)), learning()));
    await assertFails(setDoc(doc(db, DAY(ALICE)), dayDoc()));
    await assertFails(setDoc(doc(db, DAY(ALICE, isoDay(1))), dayDoc(isoDay(1))));
    await assertFails(deleteDoc(doc(db, PROFILE(ALICE))));
    await assertFails(deleteDoc(doc(db, DAY(ALICE))));
  });

  it("other user cannot delete my learning doc", async () => {
    await seed(LEARNING(ALICE), learning());
    await assertFails(deleteDoc(doc(verified(BOB), LEARNING(ALICE))));
  });

  it("collection-group query on days is denied", async () => {
    await seed(DAY(ALICE), dayDoc());
    await assertFails(getDocs(collectionGroup(verified(ALICE), "days")));
    await assertFails(getDocs(collectionGroup(verified(BOB), "days")));
  });

  it("verified user cannot run an unfiltered query on users", async () => {
    await seed(PROFILE(ALICE), profile());
    await assertFails(getDocs(collection(verified(BOB), "users")));
  });

  it("another user cannot list my days", async () => {
    await seed(DAY(ALICE), dayDoc());
    await assertFails(getDocs(collection(verified(BOB), `users/${ALICE}/days`)));
  });

  it("unauthenticated cannot read anything", async () => {
    await seed(PROFILE(ALICE), profile());
    await seed(LEARNING(ALICE), learning());
    await seed(DAY(ALICE), dayDoc());
    const db = anon();
    await assertFails(getDoc(doc(db, PROFILE(ALICE))));
    await assertFails(getDoc(doc(db, LEARNING(ALICE))));
    await assertFails(getDoc(doc(db, DAY(ALICE))));
    await assertFails(getDocs(collection(db, `users/${ALICE}/days`)));
    await assertFails(getDocs(collection(db, "users")));
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), profile()));
  });

  it("unverified email user is denied, google user allowed", async () => {
    await assertFails(setDoc(doc(unverified(ALICE), PROFILE(ALICE)), profile()));
    await assertFails(setDoc(doc(unverified(ALICE), DAY(ALICE)), dayDoc()));
    await seed(PROFILE(ALICE), profile());
    await assertFails(getDoc(doc(unverified(ALICE), PROFILE(ALICE))));

    const g = google(BOB);
    await assertSucceeds(setDoc(doc(g, PROFILE(BOB)), profile()));
    await assertSucceeds(getDoc(doc(g, PROFILE(BOB))));
    await assertSucceeds(setDoc(doc(g, LEARNING(BOB)), learning()));
    await assertSucceeds(setDoc(doc(g, DAY(BOB)), dayDoc()));
  });

  it("deny-by-default on a random top-level collection", async () => {
    await seed("misc/x", { a: 1 });
    const db = verified(ALICE);
    await assertFails(getDoc(doc(db, "misc/x")));
    await assertFails(setDoc(doc(db, "misc/y"), { a: 1 }));
    await assertFails(setDoc(doc(db, `users/${ALICE}/other/x`), { a: 1 }));
    await assertFails(setDoc(doc(db, `users/${ALICE}/state/other`), learning()));
  });

  it("owner can list and delete own days", async () => {
    await seed(DAY(ALICE), dayDoc());
    await seed(DAY(ALICE, YESTERDAY), dayDoc(YESTERDAY));
    const db = verified(ALICE);
    await assertSucceeds(getDocs(collection(db, `users/${ALICE}/days`)));
    await assertSucceeds(deleteDoc(doc(db, DAY(ALICE))));
    await assertSucceeds(deleteDoc(doc(db, DAY(ALICE, YESTERDAY))));
  });
});

describe("profile validation", () => {
  it("unknown profile field rejected", async () => {
    const db = verified(ALICE);
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), isAdmin: true }));
    await seed(PROFILE(ALICE), profile());
    await assertFails(updateDoc(doc(db, PROFILE(ALICE)), { isAdmin: true }));
  });

  it("dailyGoalXp 45 rejected", async () => {
    const db = verified(ALICE);
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), dailyGoalXp: 45 }));
    await seed(PROFILE(ALICE), profile());
    await assertFails(updateDoc(doc(db, PROFILE(ALICE)), { dailyGoalXp: 45 }));
  });

  it("dailyGoalXp as a string rejected", async () => {
    await assertFails(setDoc(doc(verified(ALICE), PROFILE(ALICE)), { ...profile(), dailyGoalXp: "60" }));
  });

  it("single-segment timezone UTC accepted, 'Bad Zone' rejected", async () => {
    const db = verified(ALICE);
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), timezone: "Bad Zone" }));
    await assertSucceeds(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), timezone: "UTC" }));
  });

  it("create with a back-dated timezoneChangedAt rejected", async () => {
    await assertFails(
      setDoc(doc(verified(ALICE), PROFILE(ALICE)), {
        ...profile(),
        timezoneChangedAt: Timestamp.fromMillis(Date.now() - 48 * HOUR),
      }),
    );
  });

  it("update removing an existing timezoneChangedAt rejected", async () => {
    await seed(PROFILE(ALICE), { ...profile(), timezoneChangedAt: Timestamp.fromMillis(Date.now() - 1 * HOUR) });
    await assertFails(updateDoc(doc(verified(ALICE), PROFILE(ALICE)), { timezoneChangedAt: deleteField() }));
  });

  it("missing required profile field or bad field values rejected", async () => {
    const db = verified(ALICE);
    const noUi = profile();
    delete noUi.uiLanguage;
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), noUi));
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), uiLanguage: "zh" }));
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), translationLanguage: "en" }));
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), displayName: "x".repeat(61) }));
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), timezone: "Not a zone" }));
    await assertFails(setDoc(doc(db, PROFILE(ALICE)), { ...profile(), schemaVersion: 2 }));
    await assertSucceeds(
      setDoc(doc(db, PROFILE(ALICE)), {
        ...profile(),
        displayName: "x".repeat(60),
        timezone: "America/Argentina/Buenos_Aires",
        onboardedAt: serverTimestamp(),
        timezoneChangedAt: serverTimestamp(),
      }),
    );
  });

  it("timezone change within 24h rejected, after 24h allowed", async () => {
    const db = verified(ALICE);

    // Previous change 1h ago: a new change is rejected.
    await seed(PROFILE(ALICE), { ...profile(), timezoneChangedAt: Timestamp.fromMillis(Date.now() - 1 * HOUR) });
    await assertFails(
      updateDoc(doc(db, PROFILE(ALICE)), { timezone: "Asia/Tokyo", timezoneChangedAt: serverTimestamp() }),
    );

    // Previous change 25h ago: allowed, but only with timezoneChangedAt == request.time.
    await seed(PROFILE(ALICE), { ...profile(), timezoneChangedAt: Timestamp.fromMillis(Date.now() - 25 * HOUR) });
    await assertFails(updateDoc(doc(db, PROFILE(ALICE)), { timezone: "Asia/Tokyo" }));
    await assertFails(
      updateDoc(doc(db, PROFILE(ALICE)), {
        timezone: "Asia/Tokyo",
        timezoneChangedAt: Timestamp.fromMillis(Date.now()),
      }),
    );
    await assertSucceeds(
      updateDoc(doc(db, PROFILE(ALICE)), { timezone: "Asia/Tokyo", timezoneChangedAt: serverTimestamp() }),
    );

    // Immediately after that change, another change is rejected again.
    await assertFails(
      updateDoc(doc(db, PROFILE(ALICE)), { timezone: "Europe/London", timezoneChangedAt: serverTimestamp() }),
    );
  });

  it("first timezone change with no previous timezoneChangedAt is allowed", async () => {
    await seed(PROFILE(ALICE), profile());
    await assertSucceeds(
      updateDoc(doc(verified(ALICE), PROFILE(ALICE)), {
        timezone: "Asia/Tokyo",
        timezoneChangedAt: serverTimestamp(),
      }),
    );
  });

  it("timezoneChangedAt cannot be back-dated to dodge the 24h rule", async () => {
    await seed(PROFILE(ALICE), { ...profile(), timezoneChangedAt: Timestamp.fromMillis(Date.now() - 1 * HOUR) });
    await assertFails(
      updateDoc(doc(verified(ALICE), PROFILE(ALICE)), {
        timezoneChangedAt: Timestamp.fromMillis(Date.now() - 48 * HOUR),
      }),
    );
  });
});

describe("learning doc validation", () => {
  it("unknown key in the learning doc rejected", async () => {
    await assertFails(setDoc(doc(verified(ALICE), LEARNING(ALICE)), { ...learning(), cheat: 1 }));
  });

  it("update adding an unknown key to the learning doc rejected", async () => {
    await seed(LEARNING(ALICE), learning());
    await assertFails(updateDoc(doc(verified(ALICE), LEARNING(ALICE)), { cheat: 1 }));
  });

  it("xpTotal negative rejected", async () => {
    await assertFails(setDoc(doc(verified(ALICE), LEARNING(ALICE)), { ...learning(), xpTotal: -1 }));
  });

  it("schemaVersion other than 1 rejected", async () => {
    await assertFails(setDoc(doc(verified(ALICE), LEARNING(ALICE)), { ...learning(), schemaVersion: 2 }));
  });

  it("oversized words, bookmarks and activity rejected", async () => {
    const db = verified(ALICE);
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, 1]));
    await assertSucceeds(setDoc(doc(db, LEARNING(ALICE)), { ...learning(), activity: many(800) }));
    await assertFails(setDoc(doc(db, LEARNING(ALICE)), { ...learning(), activity: many(801) }));
    await assertFails(setDoc(doc(db, LEARNING(ALICE)), { ...learning(), words: many(2001) }));
    await assertFails(
      setDoc(doc(db, LEARNING(ALICE)), { ...learning(), bookmarks: Array.from({ length: 2001 }, (_, i) => `t${i}`) }),
    );
  });
});

describe("day doc validation", () => {
  it('day id "2026-13-1x" rejected', async () => {
    await assertFails(setDoc(doc(verified(ALICE), DAY(ALICE, "2026-13-1x")), dayDoc("2026-13-1x")));
  });

  it("day field that differs from the doc id rejected", async () => {
    await assertFails(setDoc(doc(verified(ALICE), DAY(ALICE, TODAY)), dayDoc(YESTERDAY)));
  });

  it("eventIds over 3000 rejected", async () => {
    const db = verified(ALICE);
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `e${i}`);
    await assertSucceeds(setDoc(doc(db, DAY(ALICE)), { ...dayDoc(), eventIds: ids(3000) }));
    await assertFails(setDoc(doc(db, DAY(ALICE)), { ...dayDoc(), eventIds: ids(3001) }));
  });

  it("update adding an unknown key to a day doc rejected", async () => {
    await seed(DAY(ALICE), dayDoc());
    await assertFails(updateDoc(doc(verified(ALICE), DAY(ALICE)), { extra: true }));
  });

  it("day 801 days ago rejected, 799 days ago accepted", async () => {
    const db = verified(ALICE);
    await assertFails(setDoc(doc(db, DAY(ALICE, isoDay(-801))), dayDoc(isoDay(-801))));
    await assertSucceeds(setDoc(doc(db, DAY(ALICE, isoDay(-799))), dayDoc(isoDay(-799))));
  });

  it("day 3 days ahead rejected, tomorrow accepted", async () => {
    const db = verified(ALICE);
    await assertFails(setDoc(doc(db, DAY(ALICE, isoDay(3))), dayDoc(isoDay(3))));
    await assertSucceeds(setDoc(doc(db, DAY(ALICE, isoDay(1))), dayDoc(isoDay(1))));
  });

  it('invalid calendar date "2026-02-31" rejected', async () => {
    await assertFails(setDoc(doc(verified(ALICE), DAY(ALICE, "2026-02-31")), dayDoc("2026-02-31")));
  });

  it("unknown key or negative counter in a day doc rejected", async () => {
    const db = verified(ALICE);
    await assertFails(setDoc(doc(db, DAY(ALICE)), { ...dayDoc(), extra: true }));
    await assertFails(setDoc(doc(db, DAY(ALICE)), { ...dayDoc(), xp: -5 }));
    await assertFails(setDoc(doc(db, DAY(ALICE)), { ...dayDoc(), sessions: 1.5 }));
  });
});
