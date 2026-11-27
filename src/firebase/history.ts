import { collection, getDocsFromServer } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import type { LearningEvent } from "../learning/types";
import { daysPath } from "./paths";

// Loaded lazily (static firebase/firestore import), like sync.ts.

/** Thrown when the history can't be read from the server (offline): an export would be partial. */
export class HistoryOfflineError extends Error {
  readonly code = "offline";
  constructor(cause?: unknown) {
    super("history: the server can't be reached", cause === undefined ? undefined : { cause });
    this.name = "HistoryOfflineError";
  }
}

/**
 * Every event of the account's synced history: the `events` list of each days/* doc. Read from the
 * SERVER only: the offline cache may hold just some days, and a partial export must never look whole.
 */
export async function readRemoteEvents(db: Firestore, uid: string): Promise<LearningEvent[]> {
  let snap;
  try {
    snap = await getDocsFromServer(collection(db, daysPath(uid)));
  } catch (err) {
    throw new HistoryOfflineError(err);
  }
  const out: LearningEvent[] = [];
  for (const d of snap.docs) {
    const events: unknown = d.data().events;
    if (!Array.isArray(events)) continue;
    for (const e of events) if (e && typeof e === "object" && typeof (e as { id?: unknown }).id === "string") out.push(e as LearningEvent);
  }
  return out;
}
