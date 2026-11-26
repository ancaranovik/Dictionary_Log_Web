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
