import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
const exe = process.argv[2] || "release/app-0.4.1/Listven.exe";
async function run(options) {
  const child = spawnSync(process.execPath, ["tests/native.mjs"], {
    stdio: "inherit",
    env: { ...process.env, LISTVEN_EXE: exe, ...options },
  });
  if (child.status !== 0)
    throw child.error ?? new Error("Failed " + JSON.stringify(options));
  await wait(900);
}
for (const INSPECT of ["dark", "light"]) await run({ INSPECT });
for (const mode of ["CLOSE_TEST", "CRASH_TEST"]) {
  const LISTVEN_PROFILE = randomUUID();
  await run({ LISTVEN_PROFILE, [mode]: "1" });
  await run({ LISTVEN_PROFILE, VERIFY_RECOVERY: "1" });
}
await run({ MCP_TEST: "1" });
await run({ FILES: "1" });
await run({ SHELL_TEST: "1" });
await run({ RESIZE: "1" });
await run({ VOLUME: "1" });
console.log("PASS Windows release suite");
