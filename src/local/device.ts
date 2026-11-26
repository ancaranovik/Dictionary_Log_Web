import { openDb } from "./db";

export async function getDeviceId(): Promise<string> {
  const db = await openDb();
  const tx = db.transaction("meta", "readwrite");
  const store = tx.objectStore("meta");
  let id = (await store.get("deviceId")) as string | undefined;
  if (!id) {
    id = crypto.randomUUID();
    await store.put(id, "deviceId");
  }
  await tx.done;
  return id;
}
