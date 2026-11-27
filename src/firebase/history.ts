import { collection, getDocs } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import type { LearningEvent } from "../learning/types";
import { daysPath } from "./paths";

// Loaded lazily (static firebase/firestore import), like sync.ts.

/** Every event of the account's synced history: the `events` list of each days/* doc. */
export async function readRemoteEvents(db: Firestore, uid: string): Promise<LearningEvent[]> {
  const snap = await getDocs(collection(db, daysPath(uid)));
  const out: LearningEvent[] = [];
  for (const d of snap.docs) {
    const events: unknown = d.data().events;
    if (!Array.isArray(events)) continue;
    for (const e of events) if (e && typeof e === "object" && typeof (e as { id?: unknown }).id === "string") out.push(e as LearningEvent);
  }
  return out;
}
