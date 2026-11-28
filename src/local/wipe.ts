import { openDb } from "./db";
import type { Owner } from "./db";
import { quarantineOwner } from "./queue";

/** IndexedDB meta key of an account deletion that started but has not finished. */
export const PENDING_DELETION_KEY = "pendingDeletion";

/**
 * - "started": re-authenticated; Firestore data and the auth user may still exist. Finished at the
 *   next start signed in as that uid (resumePendingDeletion).
 * - "auth-deleted": the auth user is gone; only this browser's copy of its data may remain. Cleared
 *   at the next start whoever is signed in (finishLocalWipe).
 */
export type DeletionStage = "started" | "auth-deleted";
export interface DeletionMarker {
  uid: string;
  stage: DeletionStage;
}

export async function setPendingDeletion(uid: string, stage: DeletionStage = "started"): Promise<void> {
  const db = await openDb();
  await db.put("meta", { uid, stage } satisfies DeletionMarker, PENDING_DELETION_KEY);
}

export async function readDeletionMarker(): Promise<DeletionMarker | null> {
  const db = await openDb();
  const v: unknown = await db.get("meta", PENDING_DELETION_KEY);
  if (typeof v === "string" && v) return { uid: v, stage: "started" }; // first marker format
  if (v && typeof v === "object") {
    const { uid, stage } = v as Partial<DeletionMarker>;
    if (typeof uid === "string" && uid && (stage === "started" || stage === "auth-deleted")) return { uid, stage };
  }
  return null;
}

/** The uid whose deletion still has to be finished while signed in (stage "started"). */
export async function getPendingDeletion(): Promise<string | null> {
  const m = await readDeletionMarker();
  return m?.stage === "started" ? m.uid : null;
}

/**
 * App start: a deletion whose auth user is already gone but whose local wipe did not run (tab
 * closed in between) is completed here, signed in or not. Returns the uid it wiped, if any.
 */
export async function finishLocalWipe(): Promise<string | null> {
  const m = await readDeletionMarker();
  if (m?.stage !== "auth-deleted") return null;
  await clearOwnerData(m.uid);
  await clearPendingDeletion();
  return m.uid;
}

export async function clearPendingDeletion(): Promise<void> {
  const db = await openDb();
  await db.delete("meta", PENDING_DELETION_KEY);
}

/** Deletes every queued event of `owner`, quarantined ones included. Returns how many rows went. */
export async function deleteOwnerEvents(owner: Owner): Promise<number> {
  const db = await openDb();
  const tx = db.transaction("events", "readwrite");
  let n = 0;
  for (const key of [owner, quarantineOwner(owner)]) {
    let cursor = await tx.store.index("byOwner").openCursor(key);
    while (cursor) {
      await cursor.delete();
      n++;
      cursor = await cursor.continue();
    }
  }
  await tx.done;
  return n;
}

/**
 * Everything this browser holds for `owner`: queued and quarantined events, cached learning
 * snapshot and prefs, in one transaction. Other owners (the guest, other accounts) are untouched.
 */
export async function clearOwnerData(owner: Owner): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["events", "snapshot", "meta"], "readwrite");
  for (const key of [owner, quarantineOwner(owner)]) {
    let cursor = await tx.objectStore("events").index("byOwner").openCursor(key);
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
  }
  await tx.objectStore("snapshot").delete(`learning:${owner}`);
  await tx.objectStore("meta").delete(`prefs:${owner}`);
  await tx.done;
}
