import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const initializeApp = vi.fn();
const getAuth = vi.fn();
const connectAuthEmulator = vi.fn();
const getFirestore = vi.fn();
const connectFirestoreEmulator = vi.fn();

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  initializeApp.mockReturnValue({ name: "app" });
  getAuth.mockReturnValue({ kind: "auth" });
  getFirestore.mockReturnValue({ kind: "db" });
  vi.doMock("firebase/app", () => ({ initializeApp }));
  vi.doMock("firebase/auth", () => ({ getAuth, connectAuthEmulator }));
  vi.doMock("firebase/firestore", () => ({ getFirestore, connectFirestoreEmulator }));
  vi.stubEnv("VITE_USE_EMULATORS", "1");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.doUnmock("firebase/app");
  vi.doUnmock("firebase/auth");
  vi.doUnmock("firebase/firestore");
});

describe("getFirebase with a mocked SDK", () => {
  it("connects to the emulators when VITE_USE_EMULATORS=1", async () => {
    const { getFirebase } = await import("../../src/firebase/app");
    const handles = await getFirebase();
    expect(handles).toEqual({ auth: { kind: "auth" }, db: { kind: "db" } });
    expect(connectAuthEmulator).toHaveBeenCalledTimes(1);
    expect(connectAuthEmulator).toHaveBeenCalledWith({ kind: "auth" }, "http://127.0.0.1:9099", {
      disableWarnings: true,
    });
    expect(connectFirestoreEmulator).toHaveBeenCalledTimes(1);
    expect(connectFirestoreEmulator).toHaveBeenCalledWith({ kind: "db" }, "127.0.0.1", 8080);
    expect(await getFirebase()).toBe(handles);
    expect(initializeApp).toHaveBeenCalledTimes(1);
  });

  it("getFirebase resolves null and warns when the SDK import fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    initializeApp.mockImplementation(() => {
      throw new Error("boom");
    });
    const { getFirebase } = await import("../../src/firebase/app");
    await expect(getFirebase()).resolves.toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it("getFirebase retries after a failed init", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    initializeApp.mockImplementationOnce(() => {
      throw new Error("flaky");
    });
    const { getFirebase } = await import("../../src/firebase/app");
    await expect(getFirebase()).resolves.toBeNull();
    await expect(getFirebase()).resolves.toEqual({ auth: { kind: "auth" }, db: { kind: "db" } });
    expect(initializeApp).toHaveBeenCalledTimes(2);
  });
});
