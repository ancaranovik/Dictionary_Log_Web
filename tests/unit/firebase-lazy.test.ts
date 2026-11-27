import { afterEach, describe, expect, it, vi } from "vitest";
import { firebaseConfig } from "../../src/firebase/config";
import { getFirebase, resetFirebaseForTests } from "../../src/firebase/app";
import { dayPath, daysPath, learningPath, profilePath } from "../../src/firebase/paths";

afterEach(() => {
  vi.unstubAllEnvs();
  resetFirebaseForTests();
});

describe("firebase lazy wiring", () => {
  it("getFirebase resolves null when config is missing", async () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "");
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "");
    vi.stubEnv("VITE_USE_EMULATORS", "");
    resetFirebaseForTests();
    await expect(getFirebase()).resolves.toBeNull();
  });

  it("firebaseConfig returns the demo config when VITE_USE_EMULATORS=1", () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "");
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "");
    vi.stubEnv("VITE_USE_EMULATORS", "1");
    expect(firebaseConfig()).toEqual({
      apiKey: "demo-key",
      projectId: "demo-lgx",
      authDomain: "demo-lgx.firebaseapp.com",
    });
  });

  it("path helpers build the documented paths", () => {
    expect(profilePath("u1")).toBe("users/u1");
    expect(learningPath("u1")).toBe("users/u1/state/learning");
    expect(dayPath("u1", "2026-11-27")).toBe("users/u1/days/2026-11-27");
    expect(daysPath("u1")).toBe("users/u1/days");
  });
});
