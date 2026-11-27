import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "../../src/local/db";
import { pending } from "../../src/local/queue";
import { createLearningStore, type LearningStore, type NewEvent } from "../../src/local/store";
import { addDays, localDay } from "../../src/learning/day";
import type { LearningEvent } from "../../src/learning/types";
import {
  EXPORT_FORMAT,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_EVENTS,
  MAX_EVENTS_PER_DAY,
  exportData,
  exportFileName,
  importEvents,
  parseImport,
  readBlobText,
  type ExportFileV1,
} from "../../src/data/exportImport";

const SID = "5f0c3a1e-7b2d-4c8e-9a6f-1d2e3f4a5b6c";
const choice = (termId: string, correct = true): NewEvent =>
  ({ kind: "answer", sessionId: SID, termId: termId as never, result: { game: "choice", correct, comboStep: 0 } }) as NewEvent;

const stores: LearningStore[] = [];

async function freshDevice(): Promise<void> {
  for (const s of stores.splice(0)) s.dispose();
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
}

async function guestStore(): Promise<LearningStore> {
  const s = await createLearningStore("guest", { timeZone: "UTC" });
  stores.push(s);
  return s;
}

const NOW = Date.now();
const TODAY = localDay(NOW, "UTC");

let n = 0;
function rawEvent(over: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    deviceId: "9b1c2d3e-4f5a-4b6c-8d7e-0f1a2b3c4d5e",
    seq: n,
    at: NOW - 60_000,
    day: TODAY,
    sessionId: SID,
    kind: "answer",
    termId: "demurrage",
    result: { game: "choice", correct: true, comboStep: 0 },
    ...over,
  };
}

function fileOf(body: unknown): File {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new File([text], "lgx.json", { type: "application/json" });
}

function exportFile(events: unknown[], over: Record<string, unknown> = {}): File {
  return fileOf({
    format: EXPORT_FORMAT,
    schemaVersion: 1,
    exportedAt: new Date(NOW).toISOString(),
    profile: { uiLanguage: "en", translationLanguage: "vi", timezone: "UTC", dailyGoalXp: 60 },
    events,
    ...over,
  });
}

beforeEach(freshDevice);
afterEach(freshDevice);

describe("export / import", () => {
  it("export then import into an empty guest store reproduces the same state", async () => {
    const a = await guestStore();
    await a.record(choice("demurrage"));
    await a.record(choice("aisle", false));
    await a.record({ kind: "answer", sessionId: SID, termId: "arbitrage" as never, result: { game: "typing", outcome: "first-try", comboStep: 1 } } as NewEvent);
    await a.record({ kind: "bookmark", sessionId: "dictionary", termId: "aisle" as never, on: true } as NewEvent);
    await a.record({ kind: "session", sessionId: SID, game: "matching", matchingTimeMs: 41_000, matchingKey: "topic:customs:6" } as NewEvent);
    const before = a.getSnapshot();

    const blob = await exportData({ owner: "guest", prefs: before });
    const file = JSON.parse(await readBlobText(blob)) as ExportFileV1;
    expect(file.format).toBe(EXPORT_FORMAT);
    expect(file.schemaVersion).toBe(1);
    expect(file.profile).toEqual({ uiLanguage: before.uiLanguage, translationLanguage: before.translationLanguage, timezone: "UTC", dailyGoalXp: 60 });
    expect(file.events).toHaveLength(5);
    expect(exportFileName(Date.UTC(2026, 10, 27, 23, 30), "Asia/Ho_Chi_Minh")).toBe("lgx-learning-2026-11-28.json");

    const text = await readBlobText(blob);
    await freshDevice();
    const b = await guestStore();
    expect(b.getSnapshot().state.xpTotal).toBe(0);

    const parsed = await parseImport(fileOf(text));
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.dropped).toBe(0);
    const res = await importEvents(parsed.events, { owner: "guest", store: b });
    expect(res).toEqual({ added: 5, duplicates: 0 });

    const after = b.getSnapshot();
    expect(after.state).toEqual(before.state);
    expect(after.days).toEqual(before.days);
    // The original ids, devices, seqs, times and days are kept.
    const kept = await pending("guest");
    expect(kept.map((e) => e.id).sort()).toEqual(file.events.map((e) => e.id).sort());
    expect(kept).toEqual(expect.arrayContaining(file.events));
  });

  it('import rejects a file with format "other"', async () => {
    expect(await parseImport(exportFile([rawEvent()], { format: "other" }))).toEqual({ ok: false, reason: "wrong-format" });
    expect(await parseImport(exportFile([rawEvent()], { schemaVersion: 2 }))).toEqual({ ok: false, reason: "newer-version" });
    expect(await parseImport(exportFile([rawEvent()], { schemaVersion: "1" }))).toEqual({ ok: false, reason: "wrong-version" });
    expect(await parseImport(exportFile([rawEvent()], { schemaVersion: 0 }))).toEqual({ ok: false, reason: "wrong-version" });
    expect(await parseImport(fileOf("not json {"))).toEqual({ ok: false, reason: "not-json" });
    expect(await parseImport(fileOf([1, 2, 3]))).toEqual({ ok: false, reason: "wrong-format" });
    expect(await parseImport(fileOf(null))).toEqual({ ok: false, reason: "wrong-format" });
  });

  it("import rejects more than 20,000 events", async () => {
    const one = rawEvent();
    const many = Array.from({ length: MAX_IMPORT_EVENTS + 1 }, () => one);
    expect(await parseImport(exportFile(many))).toEqual({ ok: false, reason: "too-many" });
  });

  it("import drops events with future timestamps or unknown termIds and reports the count", async () => {
    const good = [rawEvent(), rawEvent({ kind: "bookmark", termId: "aisle", on: true, result: undefined }), rawEvent({ kind: "session", game: "choice", termId: undefined, result: undefined })];
    const bad = [
      rawEvent({ at: NOW + 10 * 60_000 }), // future timestamp
      rawEvent({ termId: "no-such-term" }), // unknown term
      rawEvent({ day: "2026-02-31" }), // not a real date
      rawEvent({ day: "26-11-27" }), // malformed day
      rawEvent({ result: { game: "choice", correct: "yes", comboStep: 0 } }), // wrong result shape
      rawEvent({ kind: "teleport" }), // unknown kind
      "a string",
      null,
    ];
    const res = await parseImport(exportFile([...good, ...bad]));
    if (!res.ok) throw new Error(res.reason);
    expect(res.dropped).toBe(bad.length);
    expect(res.events.map((e) => e.id)).toEqual(good.map((e) => e.id));
    // undefined keys were dropped by JSON; the kept events carry only known fields.
    expect(Object.keys(res.events[1]!).sort()).toEqual(["at", "day", "deviceId", "id", "kind", "on", "seq", "sessionId", "termId"]);
  });

  it("importing the same file twice adds nothing the second time", async () => {
    const store = await guestStore();
    const file = exportFile([rawEvent(), rawEvent({ termId: "aisle" }), rawEvent({ termId: "arbitrage" })]);
    const first = await parseImport(file);
    if (!first.ok) throw new Error(first.reason);
    expect(await importEvents(first.events, { owner: "guest", store })).toEqual({ added: 3, duplicates: 0 });
    const xp = store.getSnapshot().state.xpTotal;
    expect(xp).toBeGreaterThan(0);

    const second = await parseImport(file);
    if (!second.ok) throw new Error(second.reason);
    expect(await importEvents(second.events, { owner: "guest", store })).toEqual({ added: 0, duplicates: 3 });
    expect(store.getSnapshot().state.xpTotal).toBe(xp);
    expect(await pending("guest")).toHaveLength(3);
  });

  it("counts an id repeated inside one file once, and skips ids the account already has", async () => {
    const store = await guestStore();
    const e = rawEvent();
    const known = rawEvent({ termId: "aisle" });
    const parsed = await parseImport(exportFile([e, e, known]));
    if (!parsed.ok) throw new Error(parsed.reason);
    const res = await importEvents(parsed.events, { owner: "guest", store, knownIds: new Set([known.id as string]) });
    expect(res).toEqual({ added: 1, duplicates: 2 });
  });

  it("rejects a file larger than 10 MB before parsing it", async () => {
    const big = new File(["x".repeat(MAX_IMPORT_BYTES + 1)], "big.json");
    expect(await parseImport(big)).toEqual({ ok: false, reason: "too-large" });
  });

  it("survives __proto__ keys and deep nesting without throwing or polluting prototypes", async () => {
    let deep: unknown = 1;
    for (let i = 0; i < 100; i++) deep = { a: deep };
    const hostileEvent = `{"__proto__":{"polluted":true},${JSON.stringify(rawEvent()).slice(1)}`;
    const nested = JSON.stringify(rawEvent({ result: deep }));
    const ok = JSON.stringify(rawEvent());
    const body = `{"format":"${EXPORT_FORMAT}","schemaVersion":1,"exportedAt":"x","profile":${JSON.stringify(deep)},"events":[${hostileEvent},${nested},${ok}]}`;
    const res = await parseImport(fileOf(body));
    if (!res.ok) throw new Error(res.reason);
    expect(res.dropped).toBe(2);
    expect(res.events).toHaveLength(1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(res.events[0])).toBe(Object.prototype);

    // A hostile key at the top level rejects the file, and still pollutes nothing.
    const top = await parseImport(fileOf(`{"__proto__":{"polluted":true},"format":"${EXPORT_FORMAT}","schemaVersion":1,"exportedAt":"x","profile":{},"events":[]}`));
    expect(top).toEqual({ ok: false, reason: "wrong-format" });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // Nesting deep enough to overflow JSON.parse is a rejection, not a crash.
    const abyss = "[".repeat(200_000) + "]".repeat(200_000);
    const res2 = await parseImport(fileOf(abyss));
    expect(res2.ok).toBe(false);

    // Huge strings in an event are dropped.
    const huge = await parseImport(exportFile([rawEvent({ sessionId: "s".repeat(100_000) }), rawEvent()]));
    expect(huge.ok && huge.dropped).toBe(1);
  });

  it("drops events older than 799 days (they could never sync)", async () => {
    const old = addDays(localDay(NOW, "UTC"), -800);
    const edge = addDays(localDay(NOW, "UTC"), -798);
    const res = await parseImport(exportFile([rawEvent({ day: old, at: NOW - 800 * 86_400_000 }), rawEvent({ day: edge, at: NOW - 798 * 86_400_000 })]));
    if (!res.ok) throw new Error(res.reason);
    expect(res.dropped).toBe(1);
    expect(res.events[0]?.day).toBe(edge);
  });

  it("exports an account's remote history plus pending events, deduped by id", async () => {
    const store = await createLearningStore("u1", { timeZone: "UTC" });
    stores.push(store);
    const local = await store.record(choice("demurrage")).then(() => pending("u1"));
    const remote = [rawEvent() as unknown as LearningEvent, local[0]!];
    const blob = await exportData({ owner: "u1", prefs: store.getSnapshot(), remoteEvents: () => Promise.resolve(remote) });
    const file = JSON.parse(await readBlobText(blob)) as ExportFileV1;
    expect(file.events.map((e) => e.id).sort()).toEqual([remote[0]!.id, local[0]!.id].sort());
  });
});

describe("import never accepts events the sync could not store", () => {
  const uuid = (i: number) => `11111111-2222-4333-8444-${String(i).padStart(12, "0")}`;
  const session = (over: Record<string, unknown>) =>
    rawEvent({ kind: "session", game: "matching", termId: undefined, result: undefined, matchingTimeMs: 30_000, ...over });

  it("keeps only matching keys the app itself produces (201 distinct keys, a reserved __x__ key)", async () => {
    const valid = ["all:4", "smart:6", "weak:8", "saved:6", "topic:customs:4", "topic:docs:8"];
    const forged = Array.from({ length: 201 - valid.length }, (_, i) => `forged-${i}`);
    const events = [...valid, ...forged].map((k) => session({ matchingKey: k }));
    events.push(session({ matchingKey: "__name__" }));
    events.push(session({ matchingKey: "all:6", game: "choice" })); // only matching sessions carry a key
    events.push(session({ matchingKey: "topic:nowhere:6" }));
    const res = await parseImport(exportFile(events));
    if (!res.ok) throw new Error(res.reason);
    expect(res.events.map((e) => (e as { matchingKey?: string }).matchingKey)).toEqual(valid);
    expect(res.dropped).toBe(events.length - valid.length);
  });

  it("caps one day at 2,500 events (2,600 → 2,500 kept, 100 dropped)", async () => {
    const events = Array.from({ length: 2600 }, (_, i) => rawEvent({ id: uuid(i) }));
    const res = await parseImport(exportFile(events));
    if (!res.ok) throw new Error(res.reason);
    expect(res.events).toHaveLength(MAX_EVENTS_PER_DAY);
    expect(res.dropped).toBe(100);
  });

  it("drops an event whose time is far from its day (at = 0 with today's day)", async () => {
    const res = await parseImport(exportFile([rawEvent({ at: 0 }), rawEvent()]));
    if (!res.ok) throw new Error(res.reason);
    expect(res.dropped).toBe(1);
  });

  it("drops non-UUID ids, device ids and session ids", async () => {
    const res = await parseImport(
      exportFile([rawEvent({ id: "not-a-uuid" }), rawEvent({ deviceId: "__dev__" }), rawEvent({ sessionId: "s1" }), rawEvent({ sessionId: "dictionary" }), rawEvent()]),
    );
    if (!res.ok) throw new Error(res.reason);
    expect(res.dropped).toBe(3);
    expect(res.events).toHaveLength(2);
  });
});
