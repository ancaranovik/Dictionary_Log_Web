import { openDb } from "./db";
import type { Owner } from "./db";

/** IndexedDB meta key of an account deletion that started but has not finished (value: the uid). */
export const PENDING_DELETION_KEY = "pendingDeletion";

export async function setPendingDeletion(uid: string): Promise<void> {
  const db = await openDb();
  await db.put("meta", uid, PENDING_DELETION_KEY);
}

export async function getPendingDeletion(): Promise<string | null> {
  const db = await openDb();
  const v = await db.get("meta", PENDING_DELETION_KEY);
  return typeof v === "string" && v ? v : null;
}

export async function clearPendingDeletion(): Promise<void> {
  const db = await openDb();
  await db.delete("meta", PENDING_DELETION_KEY);
}

/** Deletes every queued event of `owner`. Returns how many rows went. */
export async function deleteOwnerEvents(owner: Owner): Promise<number> {
  const db = await openDb();
  const tx = db.transaction("events", "readwrite");
  let n = 0;
  let cursor = await tx.store.index("byOwner").openCursor(owner);
  while (cursor) {
    await cursor.delete();
    n++;
    cursor = await cursor.continue();
  }
  await tx.done;
  return n;
}

/**
 * Everything this browser holds for `owner`: queued events, cached learning snapshot and prefs,
 * in one transaction. Other owners (the guest, other accounts) are untouched.
 */
export async function clearOwnerData(owner: Owner): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["events", "snapshot", "meta"], "readwrite");
  let cursor = await tx.objectStore("events").index("byOwner").openCursor(owner);
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.objectStore("snapshot").delete(`learning:${owner}`);
  await tx.objectStore("meta").delete(`prefs:${owner}`);
  await tx.done;
}
