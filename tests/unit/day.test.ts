import { describe, expect, it } from "vitest";
import { addDays, canonicalTimeZone, dayDiff, localDay } from "../../src/learning/day";
import { emptyState } from "../../src/learning/types";

describe("localDay", () => {
  it("rolls over at local midnight in Ho Chi Minh", () => {
    const tz = "Asia/Ho_Chi_Minh";
    expect(localDay(Date.parse("2026-11-27T16:59:00Z"), tz)).toBe("2026-11-27");
    expect(localDay(Date.parse("2026-11-27T17:00:00Z"), tz)).toBe("2026-11-28");
  });
  it("handles the US DST change", () => {
    expect(localDay(Date.parse("2026-11-01T05:30:00Z"), "America/New_York")).toBe("2026-11-01");
  });
});

describe("canonicalTimeZone", () => {
  it("maps a legacy name to the canonical one", () => {
    expect(canonicalTimeZone("Asia/Saigon", ["Asia/Ho_Chi_Minh"])).toBe("Asia/Ho_Chi_Minh");
  });
  it("falls back to the legacy alias when only it is supported", () => {
    expect(canonicalTimeZone("Asia/Ho_Chi_Minh", ["Asia/Saigon"])).toBe("Asia/Saigon");
  });
  it("never substitutes a different city by offset", () => {
    expect(canonicalTimeZone("Asia/Saigon", ["Asia/Bangkok"])).not.toBe("Asia/Bangkok");
  });
  it("keeps an unaliased supported zone", () => {
    expect(canonicalTimeZone("Europe/Paris", ["Europe/Paris"])).toBe("Europe/Paris");
  });
});

describe("addDays / dayDiff", () => {
  it("adds across month ends", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("diffs across year ends", () => {
    expect(dayDiff("2026-12-31", "2027-01-01")).toBe(1);
    expect(dayDiff("2027-01-01", "2026-12-31")).toBe(-1);
  });
});

describe("emptyState", () => {
  it("has the initial shape", () => {
    expect(emptyState()).toEqual({
      schemaVersion: 1,
      words: {},
      bookmarks: [],
      xpTotal: 0,
      streak: { current: 0, best: 0, lastActiveDate: null },
      activity: {},
      matchingBest: {},
      updatedAt: 0,
    });
  });
});
