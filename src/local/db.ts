import { openDB } from "idb";
import type { DBSchema, IDBPDatabase } from "idb";
import type { LearningEvent } from "../learning/types";

export type Owner = "guest" | (string & {});

/** One row per learning event. Synced rows are deleted, so there is no status flag. */
export interface QueuedEvent {
  event: LearningEvent;
  /** The owner, or `quarantine:<owner>` for an event the server permanently rejected. */
  owner: Owner;
  /** Set on quarantined rows: when, and the Firestore error code that rejected the event. */
  quarantinedAt?: number;
  reason?: string;
}

export interface LgxDB extends DBSchema {
  events: {
    key: string;
    value: QueuedEvent & { id: string };
    indexes: { byOwner: string };
  };
  meta: {
    key: string;
    value: unknown;
  };
  /** Used by the learning snapshot (key `learning:<owner>`). */
  snapshot: {
    key: string;
    value: unknown;
  };
}

export const DB_NAME = "lgx";
export const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<LgxDB>> | null = null;

export function openDb(): Promise<IDBPDatabase<LgxDB>> {
  dbPromise ??= openDB<LgxDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      const events = db.createObjectStore("events", { keyPath: "id" });
      events.createIndex("byOwner", "owner");
      db.createObjectStore("meta");
      db.createObjectStore("snapshot");
    },
    blocking() {
      // Another tab wants to upgrade the schema: release the connection.
      const p = dbPromise;
      dbPromise = null;
      void p?.then((db) => db.close()).catch(() => undefined);
    },
    terminated() {
      dbPromise = null;
    },
  }).catch((err: unknown) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

export async function closeDb(): Promise<void> {
  const p = dbPromise;
  dbPromise = null;
  if (p) (await p.catch(() => null))?.close();
}
