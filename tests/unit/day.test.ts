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

describe("localDay around DST and invalid zones", () => {
  const ny = "America/New_York";
  it("uses EDT (UTC-4) before the fall-back instant on 2026-11-01", () => {
    // DST ends at 06:00Z, so 04:30Z is 00:30 EDT on Nov 1 (not Oct 31).
    expect(localDay(Date.parse("2026-11-01T04:30:00Z"), ny)).toBe("2026-11-01");
    expect(localDay(Date.parse("2026-11-01T03:59:00Z"), ny)).toBe("2026-10-31");
    expect(localDay(Date.parse("2026-11-01T04:00:00Z"), ny)).toBe("2026-11-01");
  });
  it("rolls over at 05:00Z after fall-back (UTC-5)", () => {
    expect(localDay(Date.parse("2026-11-02T04:59:00Z"), ny)).toBe("2026-11-01");
    expect(localDay(Date.parse("2026-11-02T05:00:00Z"), ny)).toBe("2026-11-02");
  });
  it("handles spring-forward", () => {
    // DST starts at 07:00Z on 2026-03-08; local midnight on Mar 9 (EDT, UTC-4) is 04:00Z.
    expect(localDay(Date.parse("2026-03-09T03:59:00Z"), ny)).toBe("2026-03-08");
    expect(localDay(Date.parse("2026-03-09T04:00:00Z"), ny)).toBe("2026-03-09");
  });
  it("adds across a leap day", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
  it("throws a RangeError for an invalid time zone", () => {
    expect(() => localDay(0, "Not/AZone")).toThrow(RangeError);
  });
});
