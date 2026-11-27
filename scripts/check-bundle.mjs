// Fails if an entry chunk referenced by dist/index.html contains Firebase endpoints.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dist = "dist";
const html = readFileSync(join(dist, "index.html"), "utf8");
const forbidden = ["firestore.googleapis.com", "identitytoolkit"];
const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+\.js)"/g)].map((m) => m[1]);
if (refs.length === 0) {
  console.error("check-bundle: no entry JS found in dist/index.html");
  process.exit(1);
}
let bad = false;
for (const ref of refs) {
  const rel = ref.replace(/^https?:\/\/[^/]+/, "").replace(/^\/[^/]*\/(?=assets\/)/, "").replace(/^\/+/, "");
  const file = join(dist, rel);
  if (!existsSync(file)) {
    console.error(`check-bundle: missing ${file}`);
    bad = true;
    continue;
  }
  const text = readFileSync(file, "utf8");
  const hit = forbidden.filter((s) => text.includes(s));
  console.log(`check-bundle: ${file} (${text.length} bytes) ${hit.length ? "FAIL " + hit.join(",") : "ok"}`);
  if (hit.length) bad = true;
}
process.exit(bad ? 1 : 0);
