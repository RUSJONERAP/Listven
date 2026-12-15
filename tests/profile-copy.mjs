// Supply a closed 0.2.2 E2E profile UUID. This never accepts a path to a personal profile.
import { DatabaseSync, backup } from "node:sqlite";
import { randomUUID, createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const [, , source, exe = "target/release/listven.exe"] = process.argv;
assert.match(source, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const base = join(tmpdir(), "Listven-E2E");
const id = randomUUID(),
  from = join(base, source),
  to = join(base, id);
mkdirSync(to);
const read = (file) => new DatabaseSync(file, { readOnly: true });
const db = read(join(from, "Listven.db"));
function fingerprint(c) {
  const tables = ["notes", "history", "blobs", "settings"];
  return tables.map((t) => {
    const where = t === "settings" ? " WHERE key IN ('folders','prefs')" : "";
    const rows = c
      .prepare("SELECT * FROM " + t + where + " ORDER BY rowid")
      .all();
    return [
      t,
      rows.length,
      createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    ];
  });
}
const expected = fingerprint(db);
await backup(db, join(to, "Listven.db"));
db.close();
cpSync(join(from, "WebView"), join(to, "WebView"), { recursive: true });
const result = spawnSync(process.execPath, ["tests/native.mjs"], {
  stdio: "inherit",
  env: {
    ...process.env,
    LISTVEN_EXE: exe,
    LISTVEN_PROFILE: id,
    VERIFY_RECOVERY: "1",
  },
});
assert.equal(result.status, 0);
const recovery = join(to, "Recovery");
for (const file of [
  join(to, "Listven.db"),
  join(
    recovery,
    readdirSync(recovery).find((f) => f.endsWith(".db")),
  ),
]) {
  const check = read(file);
  assert.deepEqual(fingerprint(check), expected);
  check.close();
}
console.log(
  "PASS migration and pre-upgrade snapshot",
  expected.map(([name, count]) => [name, count]),
);
