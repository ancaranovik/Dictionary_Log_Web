import type { DistributiveOmit, LearningEvent } from "../learning/types";
import { openDb } from "./db";
import type { Owner, QueuedEvent } from "./db";

export type { Owner, QueuedEvent };

export type NewEvent = DistributiveOmit<LearningEvent, "id" | "deviceId" | "seq">;

function byAtSeq(a: LearningEvent, b: LearningEvent): number {
  return a.at - b.at || a.seq - b.seq;
}

/**
 * Persists the event. Reads/bumps `seq`, reads/creates `deviceId` and writes
 * the row in ONE readwrite transaction, and resolves only after it commits.
 */
export async function enqueue(ev: NewEvent, owner: Owner): Promise<LearningEvent> {
  const db = await openDb();
  const tx = db.transaction(["events", "meta"], "readwrite", { durability: "strict" });
  const meta = tx.objectStore("meta");
  const seq = ((await meta.get("seq")) as number | undefined) ?? 0;
  await meta.put(seq + 1, "seq");
  let deviceId = (await meta.get("deviceId")) as string | undefined;
  if (!deviceId) {
    deviceId = crypto.randomUUID();
    await meta.put(deviceId, "deviceId");
  }
  const full = { ...ev, id: crypto.randomUUID(), deviceId, seq } as LearningEvent;
  await tx.objectStore("events").put({ id: full.id, event: full, owner });
  await tx.done;
  return full;
}

/**
 * Puts already-complete events (an import) under `owner` AS THEY ARE: id, deviceId, seq, at and
 * day are kept, so the engine and the sync dedupe them by id. An id already queued (under any
 * owner) is skipped. One transaction; resolves after it commits.
 */
export async function enqueueExisting(events: readonly LearningEvent[], owner: Owner): Promise<{ added: number; duplicates: number }> {
  const db = await openDb();
  const tx = db.transaction("events", "readwrite", { durability: "strict" });
  let added = 0;
  let duplicates = 0;
  for (const ev of events) {
    if ((await tx.store.getKey(ev.id)) !== undefined) {
      duplicates++;
      continue;
    }
    await tx.store.put({ id: ev.id, event: ev, owner });
    added++;
  }
  await tx.done;
  return { added, duplicates };
}

export async function nextSeq(): Promise<number> {
  const db = await openDb();
  const tx = db.transaction("meta", "readwrite");
  const store = tx.objectStore("meta");
  const seq = ((await store.get("seq")) as number | undefined) ?? 0;
  await store.put(seq + 1, "seq");
  await tx.done;
  return seq;
}

/** All unsynced events of one owner, ordered by (at, seq). */
export async function pending(owner: Owner): Promise<LearningEvent[]> {
  const db = await openDb();
  const rows = await db.getAllFromIndex("events", "byOwner", owner);
  return rows.map((r) => r.event).sort(byAtSeq);
}

/**
 * The owner key under which `owner`'s quarantined events are kept. A quarantined row is out of
 * `pending(owner)` (so the sync never retries it automatically) but is never deleted, except
 * together with the owner's other local data (account deletion). Firebase uids contain no ":".
 */
export function quarantineOwner(owner: Owner): string {
  return `quarantine:${owner}`;
}

/**
 * Moves the given events of `owner` out of its pending queue into its quarantine (one
 * transaction). Ids that are not `owner`'s pending rows (already synced, another owner's,
 * already quarantined) are left alone. Returns how many moved.
 */
export async function quarantine(ids: readonly string[], owner: Owner, reason = "rejected"): Promise<number> {
  const db = await openDb();
  const tx = db.transaction("events", "readwrite", { durability: "strict" });
  const at = Date.now();
  let n = 0;
  for (const id of ids) {
    const row = await tx.store.get(id);
    if (!row || row.owner !== owner) continue;
    await tx.store.put({ ...row, owner: quarantineOwner(owner), quarantinedAt: at, reason });
    n++;
  }
  await tx.done;
  return n;
}

/**
 * "Try again": moves every quarantined event of `owner` back into its pending queue (one
 * transaction), so the next flush retries it; one still rejected is simply quarantined again.
 * Returns how many moved.
 */
export async function releaseQuarantine(owner: Owner): Promise<number> {
  const db = await openDb();
  const tx = db.transaction("events", "readwrite", { durability: "strict" });
  let n = 0;
  let cursor = await tx.store.index("byOwner").openCursor(quarantineOwner(owner));
  while (cursor) {
    const { id, event } = cursor.value;
    await cursor.update({ id, event, owner });
    n++;
    cursor = await cursor.continue();
  }
  await tx.done;
  return n;
}

/** `owner`'s quarantined events, ordered by (at, seq). */
export async function quarantined(owner: Owner): Promise<LearningEvent[]> {
  const db = await openDb();
  const rows = await db.getAllFromIndex("events", "byOwner", quarantineOwner(owner));
  return rows.map((r) => r.event).sort(byAtSeq);
}

export async function quarantinedCount(owner: Owner): Promise<number> {
  const db = await openDb();
  return db.countFromIndex("events", "byOwner", quarantineOwner(owner));
}

/** Same set as `pending` (synced rows are deleted); used for guest history export. */
export function allEvents(owner: Owner): Promise<LearningEvent[]> {
  return pending(owner);
}

export async function markSynced(ids: string[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("events", "readwrite");
  await Promise.all(ids.map((id) => tx.store.delete(id)));
  await tx.done;
}

/** Moves every event of `from` to `to`; returns how many moved. */
export async function reassignOwner(from: "guest", to: string): Promise<number> {
  const db = await openDb();
  const tx = db.transaction("events", "readwrite");
  const index = tx.store.index("byOwner");
  let n = 0;
  let cursor = await index.openCursor(from);
  while (cursor) {
    await cursor.update({ ...cursor.value, owner: to });
    n++;
    cursor = await cursor.continue();
  }
  await tx.done;
  return n;
}
