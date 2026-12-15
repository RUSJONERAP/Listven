import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
export async function inspectShell(page, ctx, profile, exe, app) {
  const invoke = (op, p) =>
    page.evaluate(
      ([op, p]) =>
        window.__TAURI_INTERNALS__.invoke("dispatch", {
          request: p === undefined ? { op } : { op, p },
        }),
      [op, p],
    );
  await wait(400);
  await assert.rejects(invoke("link", "file:///C:/Windows"));
  await assert.rejects(invoke("get", "../notes"));
  await assert.rejects(invoke("sql", "select 1"));
  await assert.rejects(
    invoke("open", { name: "../abc.pdf", hash: "0".repeat(64) }),
  );
  await assert.rejects(
    page.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("plugin:fs|read_file", {
        path: "test",
      }),
    ),
  );
  const prefs = {
    theme: "auto",
    lang: "ru",
    size: 15,
    sort: false,
    days: 30,
    hours: 24,
    keep: 7,
    hot: "N",
    tray: true,
    startup: false,
  };
  await invoke("prefs", prefs);
  // WebView2 can remain visible to the DOM while the native parent is hidden.
  const visible = () =>
    execFileSync("tasklist.exe", [
      "/FI",
      "PID eq " + app.pid,
      "/V",
      "/FO",
      "CSV",
      "/NH",
    ])
      .toString()
      .trim()
      .endsWith('"Listven"');
  assert.equal(visible(), true);
  await invoke("testClose");
  await wait(750);
  assert.equal(app.exitCode, null);
  assert.equal(visible(), false);
  const second = spawn(exe, ["--test", profile]);
  const [code] = await once(second, "exit", {
    signal: AbortSignal.timeout(6000),
  });
  assert.equal(code, 0);
  await wait(400);
  assert.equal(visible(), true);
  await invoke("prefs", { ...prefs, tray: false });
  const pending = ctx.waitForEvent("page", { timeout: 5000 });
  await invoke("quick");
  const q = await pending;
  await q.locator(".tiptap").waitFor();
  await wait(180);
  await q.keyboard.insertText("Мгновенная запись");
  await assert.rejects(invoke("restore"));
  await assert.rejects(
    q.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("dispatch", {
        request: { op: "backup" },
      }),
    ),
  );
  const done = once(app, "exit", { signal: AbortSignal.timeout(7000) });
  await invoke("testClose").catch(() => {});
  const [status] = await done;
  assert.equal(status, 0);
  console.log(
    "PASS denied IPC, tray hide, second launch, quick note restrictions, two-window close",
  );
}
