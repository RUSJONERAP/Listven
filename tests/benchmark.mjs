import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { statSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const [, , exe, repeat = "3", sizes = "0,100,10000,50000"] = process.argv;
const sampler =
  process.env.DEEP === "launch"
    ? null
    : spawn("pwsh", ["-NoProfile", "-File", "tests/sample-tree.ps1"], {
        stdio: ["pipe", "pipe", "inherit"],
      });
const lines =
  sampler && createInterface({ input: sampler.stdout })[Symbol.asyncIterator]();
function seed(profile, n) {
  const root = join(tmpdir(), "Listven-E2E", profile);
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(join(root, "Listven.db"));
  db.exec(readFileSync("crates/listven-core/src/schema.sql", "utf8"));
  db.exec("BEGIN");
  const note = db.prepare("INSERT INTO notes VALUES(?,?,?,?,?,0)"),
    fts = db.prepare("INSERT INTO search VALUES(?,?,?,?,?)");
  for (let i = 0; i < n; i++) {
    const title = "Запись " + i,
      preview = "маркер" + String(i).padStart(6, "0") + " #тег" + (i % 12),
      id = randomUUID(),
      rev = randomUUID(),
      updated = Date.now() - ((i * 7919) % n) * 60000;
    const m = {
      id,
      rev,
      title,
      preview,
      created: updated,
      updated,
      pin: false,
      deleted: 0,
      tags: ["тег" + (i % 12)],
      files: "",
      tasks: false,
      unfinished: false,
      v: 1,
    };
    const para = (text) => ({
      type: "paragraph",
      content: [{ type: "text", text }],
    });
    const body = title + "\n" + preview;
    note.run(
      id,
      rev,
      JSON.stringify(m),
      JSON.stringify({
        type: "doc",
        content: [
          { ...para(title), type: "heading", attrs: { level: 1 } },
          para(preview),
        ],
      }),
      body,
    );
    fts.run(id, title, body, m.tags[0], "");
  }
  db.exec("COMMIT");
  db.close();
  writeFileSync(join(root, ".tauri-v1"), "0.3.0");
}
async function run(n, round, profile, phase) {
  const port = 20000 + Math.floor(Math.random() * 9000),
    url = "http://127.0.0.1:" + port;
  const log = (key, value, extra = {}) =>
    console.log(JSON.stringify({ n, round, key, value, ...extra }));
  const start = performance.now(),
    app = spawn(exe, ["--test", profile], {
      env: {
        ...process.env,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
          "--remote-debugging-port=" + port,
      },
    });
  let browser, client;
  try {
    for (let i = 0; i < 400; i++) {
      if (app.exitCode !== null)
        throw Error(
          "Test process exited before CDP. Check for another --test instance.",
        );
      try {
        await fetch(url + "/json/version");
        break;
      } catch {
        await wait(25);
      }
    }
    browser = await chromium.connectOverCDP(url);
    const ctx = browser.contexts()[0],
      p = ctx.pages()[0] || (await ctx.waitForEvent("page"));
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => console.error(e.message));
    await p
      .locator(n ? ".tiptap" : ".list")
      .first()
      .waitFor();
    log(phase, performance.now() - start, { bytes: statSync(exe).size });
    if (process.env.DEEP === "launch") return;
    const invoke = (op, data) =>
      p.evaluate(
        ([op, data]) =>
          window.__TAURI_INTERNALS__.invoke("dispatch", {
            request: data === null ? { op } : { op, p: data },
          }),
        [op, data ?? null],
      );
    if (!n)
      assert.equal(
        (await invoke("init")).root,
        join(tmpdir(), "Listven-E2E", profile),
      );
    const sample = async (key) => {
      sampler.stdin.write(
        [app.pid, ...(client ? [client.pid] : [])].join(",") + "\n",
      );
      const s = JSON.parse((await lines.next()).value);
      assert(s.rows.some((x) => x.id === app.pid));
      for (const k of ["ws", "private"])
        log(
          key + "." + k,
          s.rows.reduce((a, b) => a + b[k], 0) / 1048576,
          k === "ws" ? { processes: s.rows } : {},
        );
      return s;
    };
    const cpu = async (key, fn) => {
      const a = await sample(key + "Start");
      await fn();
      const b = await sample(key);
      const delta = b.rows.reduce(
        (t, x) => t + x.cpu - (a.rows.find((y) => y.id === x.id)?.cpu ?? x.cpu),
        0,
      );
      log(key + ".coreMs", delta);
      log(key + ".cpu", (100 * delta) / (b.ms - a.ms));
    };
    if (!n) {
      if (phase === "repeat") {
        await wait(process.env.DEEP === "settled" ? 6000 : 1200);
        await cpu("idle", () => wait(3000));
        if (process.env.DEEP === "settled") return;
        await invoke("mcpAccess", {
          enabled: true,
          read: true,
          search: true,
          edit: false,
          create: false,
        });
        const { command, env } = await invoke("mcpCredentials");
        client = spawn(command, [], { env: { ...process.env, ...env } });
        const replies = createInterface({ input: client.stdout })[
          Symbol.asyncIterator
        ]();
        const rpc = async (method, params, id) => {
          client.stdin.write(
            JSON.stringify({ jsonrpc: "2.0", method, params, id }) + "\n",
          );
          if (id) return JSON.parse((await replies.next()).value).result;
        };
        await rpc(
          "initialize",
          {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "bench", version: "1" },
          },
          1,
        );
        await rpc("notifications/initialized", {});
        await cpu("mcpIdle", () => wait(2000));
        await cpu("mcp", async () => {
          for (let i = 0; i < 40; i++) {
            const t = performance.now();
            assert.equal(
              (
                await rpc(
                  "tools/call",
                  { name: "list_notes", arguments: {} },
                  i + 2,
                )
              ).isError,
              false,
            );
            log("rpc", performance.now() - t);
          }
        });
        client.kill();
        client = null;
        await invoke("mcpAccess", {
          enabled: false,
          read: false,
          search: false,
          edit: false,
          create: false,
        });
        await invoke("prefs", {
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
        });
        await invoke("testClose");
        await wait(1200);
        await cpu("tray", () => wait(3000));
      }
      return;
    }
    await wait(process.env.DEEP === "settled" ? 5500 : 1400);
    await sample("loaded");
    if (process.env.DEEP === "react") {
      await (await import("./perf-probes.mjs")).profileCommits(p, log);
      return;
    }
    if (process.env.DEEP === "regression") {
      await (
        await import("./perf-regression.mjs")
      ).regression(p, ctx, invoke, log);
      return;
    }
    if (process.env.DEEP === "storage") {
      await (await import("./perf-probes.mjs")).storageProbe(p, invoke, log, n);
      return;
    }
    const cdp = await ctx.newCDPSession(p);
    await cdp.send("Performance.enable");
    const dom = async (key) => {
      for (const x of (await cdp.send("Performance.getMetrics")).metrics)
        if (
          [
            "Nodes",
            "JSHeapUsedSize",
            "JSEventListeners",
            "LayoutCount",
          ].includes(x.name)
        )
          log(key + "." + x.name, x.value);
    };
    await dom("first");
    const lifetime = process.env.DEEP === "lifetime";
    const retention = lifetime || process.env.DEEP === "retention";
    if (retention)
      await p.evaluate(() => {
        window.refs = [];
        const original = URL.createObjectURL,
          revoke = URL.revokeObjectURL;
        window.blobs = new Set();
        URL.createObjectURL = (b) => {
          const x = original.call(URL, b);
          window.blobs.add(x);
          return x;
        };
        URL.revokeObjectURL = (x) => {
          window.blobs.delete(x);
          revoke.call(URL, x);
        };
      });
    await p.evaluate(() => {
      window.tick = () => new Promise((r) => requestAnimationFrame(r));
      window.spans = {};
      const wrap = (obj, k) => {
        const fn = obj[k];
        obj[k] = function (...args) {
          const t = performance.now();
          const result = fn.apply(this, args);
          const d = performance.now() - t;
          if (d > 0.05) (window.spans[k] ??= []).push(d);
          return result;
        };
      };
      wrap(Array.prototype, "sort");
      wrap(Storage.prototype, "setItem");
      wrap(JSON, "stringify");
    });
    const switches = async (count) => {
      for (const d of await p.evaluate(async (count) => {
        const times = [];
        for (let i = 0; i < count; i++) {
          const rows = document.querySelectorAll(".row"),
            r = rows[1 + (i % 2)],
            title = r.querySelector("b").textContent,
            t = performance.now();
          if (window.refs)
            window.refs.push(
              new WeakRef(document.querySelector(".tiptap").editor),
            );
          r.click();
          while (
            document.querySelector(".tiptap")?.firstElementChild
              ?.textContent !== title
          ) {
            if (performance.now() - t > 8000) throw Error("switch " + title);
            await window.tick();
          }
          await window.tick();
          times.push(performance.now() - t);
        }
        return times;
      }, count))
        log("switch", d);
    };
    if (lifetime) {
      for (let i = 1; i <= 4; i++) {
        await switches(400);
        await wait(500);
        const { live, old } = await p.evaluate(() => ({
          live: window.refs.filter((r) => r.deref()).length,
          old: window.refs.slice(0, -400).filter((r) => r.deref()).length,
        }));
        log("stillReachable" + i, live);
        log("previousBatch" + i, old);
        await dom("batch" + i);
        await sample("batch" + i);
      }
      return;
    }
    await switches(10);
    const edit = async (key) => {
      await p.locator(".tiptap").focus();
      await p.keyboard.press("Control+End");
      for (let i = 0; i < 16; i++) {
        const t = performance.now();
        await p.keyboard.insertText("я");
        await p.evaluate(() => window.tick().then(() => window.tick()));
        log(key, performance.now() - t);
      }
    };
    await cpu("edit", () => edit("input"));
    await wait(700);
    await cpu("search", async () => {
      for (let i = 10; i < 16; i++) {
        const t = performance.now();
        await p.locator("#search").fill("маркер" + String(i).padStart(6, "0"));
        await p.waitForFunction(
          (i) =>
            document.querySelector(".tiptap")?.firstElementChild
              ?.textContent ===
            "Запись " + i,
          i,
        );
        log("searchUI", performance.now() - t);
      }
    });
    if (process.env.DEEP === "settled") return;
    await p.locator("#search").fill("");
    await wait(900);
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      assert.equal((await invoke("search", "маркер")).length, n);
      log("broadIPC", performance.now() - t);
    }
    for (const d of await p.evaluate(async () => {
      const el = document.querySelector(".rows"),
        times = [];
      for (let i = 0; i < 35; i++) {
        const t = performance.now();
        el.scrollTop = ((el.scrollHeight - el.clientHeight) * i) / 35;
        await window.tick();
        times.push(performance.now() - t);
      }
      el.scrollTop = 0;
      return times;
    }))
      log("scrollFrame", d);
    await wait(600);
    const pending = ctx.waitForEvent("page", { timeout: 15000 }),
      t = performance.now();
    await invoke("quick");
    const q = await pending;
    await q.locator(".tiptap").waitFor();
    log("quick", performance.now() - t);
    await wait(650);
    await sample("quickOpen");
    await q.keyboard.press("Escape");
    await wait(950);
    if (n === 100) {
      const pick = p.waitForEvent("filechooser");
      await p.locator(".workspace header>button").click();
      await p.getByText("Импорт из файлов", { exact: true }).click();
      const chooser = await pick,
        t = performance.now();
      await chooser.setFiles({
        name: "large.txt",
        mimeType: "text/plain",
        buffer: Buffer.from(
          "Большая\n" + ("текст ".repeat(40) + "\n").repeat(1000),
        ),
      });
      await p
        .locator(".tiptap")
        .getByText("Большая", { exact: true })
        .waitFor();
      log("largeImport", performance.now() - t);
      if (process.env.DEEP === "editor")
        await (await import("./perf-probes.mjs")).profileEditor(p, log, edit);
      await edit("largeInput");
      await wait(650);
      const pick2 = p.waitForEvent("filechooser");
      await p.locator(".pill button:last-child").click();
      const file = await pick2,
        t2 = performance.now();
      await file.setFiles({
        name: "test.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.alloc(4 * 1024 * 1024, 65),
      });
      await p.locator("figure").first().waitFor();
      log("attach", performance.now() - t2);
      await wait(900);
      await sample("large");
      await switches(Number(process.env.SOAK || 100));
    }
    await wait(600);
    await dom("end");
    await sample("end");
    if (retention) {
      for (const target of ["window", "document"]) {
        const { result } = await cdp.send("Runtime.evaluate", {
          expression: target,
        });
        const { listeners } = await cdp.send("DOMDebugger.getEventListeners", {
          objectId: result.objectId,
        });
        log(target + "Listeners", listeners.length);
      }
      log(
        "liveEditors",
        await p.evaluate(() => window.refs.filter((ref) => ref.deref()).length),
      );
      log("liveBlobUrls", await p.evaluate(() => window.blobs.size));
      await invoke("prefs", {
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
      });
      await invoke("testClose");
      await wait(5000);
      await sample("loadedTray");
      const wake = spawn(exe, ["--test", profile]);
      await once(wake, "exit", { signal: AbortSignal.timeout(8000) });
      await wait(500);
      await sample("wake");
      await p.locator(".tiptap").focus();
      await p.keyboard.insertText("проверка");
      await p.waitForFunction(() =>
        document.querySelector(".tiptap").textContent.includes("проверка"),
      );
    }
    for (const [k, values] of Object.entries(
      await p.evaluate(() => window.spans),
    ))
      log(
        "profile." + k,
        values.reduce((a, b) => a + b, 0),
        { calls: values.length },
      );
    assert.equal(await p.locator(".error").count(), 0);
  } finally {
    client?.kill();
    await browser?.close();
    app.kill();
    if (app.exitCode === null && !app.signalCode) await once(app, "exit");
    await wait(600);
  }
}
try {
  for (let round = 1; round <= Number(repeat); round++)
    for (const n of sizes.split(",").map(Number)) {
      const profile = randomUUID();
      if (n) seed(profile, n);
      await run(n, round, profile, n ? "populated" : "fresh");
      if (!n) await run(n, round, profile, "repeat");
    }
} finally {
  if (sampler && sampler.exitCode === null) {
    const done = once(sampler, "exit");
    sampler.stdin.end();
    await done;
  }
}
