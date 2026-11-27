import { doc, getDoc } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { markSynced, pending, reassignOwner } from "../local/queue";
import { clearSnapshot } from "../local/store";
import type { LearningStore } from "../local/store";
import { learningPath } from "./paths";
import { createSync } from "./sync";
import type { FlushResult } from "./sync";

// Loaded lazily (it imports firebase/firestore statically), like sync.ts.

/**
 * - "auto": at sign-in. A new account (no learning doc) takes the guest events silently;
 *   an account that already has progress returns "ask" so the UI can show MergePrompt.
 * - "add": move the guest events to the account and sync them (the learner said yes).
 * - "discard": delete the guest events (the learner said no).
 */
export type GuestDecision = "auto" | "add" | "discard";

export type GuestImportResult =
  | { kind: "none" }
  | { kind: "ask"; count: number }
  | { kind: "added"; count: number; flush: FlushResult }
  | { kind: "discarded"; count: number };

export interface GuestImportDeps {
  db: Firestore;
  uid: string;
  /** The account's learning store (owner === uid). */
  store: LearningStore;
  decision: GuestDecision;
  /** The running sync's flush, so the import joins its queue; defaults to a one-off sync. */
  flush?: () => Promise<FlushResult>;
}

/**
 * Guest progress is imported as EVENTS, replayed by the sync transaction through the scoring
 * engine (so daily caps are recomputed against the account), never copied as totals.
 * Safe to run twice at once (two tabs): the move is one IndexedDB transaction, and the sync
 * skips any event id the account already has.
 */
export async function importGuestProgress({ db, uid, store, decision, flush }: GuestImportDeps): Promise<GuestImportResult> {
  const guestEvents = await pending("guest");
  if (guestEvents.length === 0) return { kind: "none" };

  if (decision === "discard") {
    await markSynced(guestEvents.map((e) => e.id));
    await clearSnapshot("guest");
    return { kind: "discarded", count: guestEvents.length };
  }

  if (decision === "auto") {
    const learning = await getDoc(doc(db, learningPath(uid)));
    if (learning.exists()) return { kind: "ask", count: guestEvents.length };
  }

  const moved = await reassignOwner("guest", uid);
  if (moved === 0) return { kind: "none" }; // another tab moved them first; its flush sends them
  // The guest's cached totals now belong to the account; the guest starts clean.
  await clearSnapshot("guest");
  const result = await (flush ?? createSync({ db, uid, store }).flush)();
  return { kind: "added", count: moved, flush: result };
}
