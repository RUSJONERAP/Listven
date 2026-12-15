import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { existsSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const old = process.argv[2] || "release/app-0.2.2/Listven.exe";
const rust = process.argv[3] || "target/release/listven.exe";
const profile = randomUUID(),
  root = join(tmpdir(), "Listven-E2E", profile);
console.log("Migration fixture", profile);
async function run(exe, test) {
  const port = 22000 + Math.floor(Math.random() * 1000);
  const child = spawn(exe, ["--test", profile], {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
    },
  });
  let browser;
  try {
    for (let i = 0; i < 100; i++) {
      try {
        await fetch("http://127.0.0.1:" + port + "/json/version");
        break;
      } catch {
        await wait(100);
      }
    }
    browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    const ctx = browser.contexts()[0];
    const p = ctx.pages()[0] || (await ctx.waitForEvent("page"));
    p.on("pageerror", (e) => console.error(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") console.error(m.text().slice(0, 200));
    });
    try {
      await p.locator(".list").waitFor({ timeout: 35000 });
      await test(p);
    } catch (e) {
      console.error(p.url(), (await p.locator("body").innerText()).slice(-400));
      throw e;
    }
  } finally {
    await browser?.close();
    child.kill();
    await wait(1300);
  }
}
let active;
await run(old, async (p) => {
  await p.locator(".list header button:last-of-type").click();
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("Версия 0.2.2 #переезд");
  await wait(850);
  active = await p.evaluate(() => {
    const id = crypto.randomUUID(),
      now = Date.now(),
      title = "Черновик 2026";
    const draft = {
      m: {
        v: 1,
        id,
        rev: crypto.randomUUID(),
        title,
        created: now,
        updated: now,
        deleted: 0,
        pin: false,
        preview: "",
        tasks: false,
        unfinished: false,
        tags: [],
        files: "",
      },
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: title }] },
        ],
      },
      body: title,
      baseRev: "",
      checkpoint: false,
    };
    localStorage.setItem("draft:" + id, JSON.stringify(draft));
    Object.assign(localStorage, {
      side: "false",
      fold: "true",
      left: "254",
      middle: "333",
      foreign: "skip",
    });
    return localStorage.active;
  });
  assert.ok(active);
  await wait(1200);
});
for (let pass = 0; pass < 2; pass++)
  await run(rust, async (p) => {
    await p.locator(".tiptap").waitFor();
    const storage = await p.evaluate(() => ({ ...localStorage }));
    console.log(Object.keys(storage));
    assert.equal(storage.active, active);
    assert.equal(storage.left, pass ? "261" : "254");
    assert.equal(storage.middle, "333");
    assert.equal(storage.side, "false");
    assert.equal(storage.fold, "true");
    assert.equal(storage.foreign, undefined);
    assert.ok(!Object.keys(storage).some((k) => k.startsWith("draft:")));
    assert.match(await p.locator(".tiptap").innerText(), /Версия 0.2.2/);
    assert.equal(await p.locator(".row").count(), 2);
    assert.equal(
      await p.locator(".row").filter({ hasText: "Черновик 2026" }).count(),
      1,
    );
    assert.equal(
      readdirSync(join(root, "Recovery")).filter((n) => n.endsWith(".db"))
        .length,
      1,
    );
    assert.ok(existsSync(join(root, ".tauri-v1")));
    await p.evaluate(() => (localStorage.left = "261"));
    await wait(900);
  });
console.log("PASS 0.2.2 profile, WAL snapshot, UI, draft and repeat launch");

await run(old, async (p) => {
  await p.locator(".tiptap").waitFor();
  assert.equal(await p.locator(".row").count(), 2);
  assert.match(await p.locator(".tiptap").innerText(), /Версия 0.2.2/);
  assert.equal(
    await p.locator(".row").filter({ hasText: "Черновик 2026" }).count(),
    1,
  );
  assert.equal(await p.locator(".error").count(), 0);
});
console.log("PASS 0.2.2 can reopen the migrated fixture");
