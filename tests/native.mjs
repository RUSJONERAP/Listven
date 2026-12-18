import { chromium } from "playwright";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { randomUUID } from "node:crypto";

const exe = "target/release/listven.exe";
const port = 19000 + Math.floor(Math.random() * 1000);
const start = performance.now();
const profile = process.env.LISTVEN_PROFILE || randomUUID();
const app = spawn(process.env.LISTVEN_EXE || exe, ["--test", profile], {
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
  },
});
let browser;
try {
  for (let i = 0; i < 60; i++) {
    try {
      await fetch("http://127.0.0.1:" + port + "/json/version");
      break;
    } catch {
      await wait(160);
    }
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
  const ctx = browser.contexts()[0];
  const page =
    ctx.pages()[0] ?? (await ctx.waitForEvent("page", { timeout: 5000 }));
  page.on("pageerror", (e) => console.error(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 200));
  });
  page.setDefaultTimeout(3500);
  const at = (s) => page.locator(s),
    click = (s) => at(s).first().click(),
    key = (s) => page.keyboard.press(s),
    type = (s) => page.keyboard.insertText(s);
  await at(".list").waitFor({ timeout: 10000 });
  if (process.env.MCP_TEST) {
    const { inspectMcp } = await import("./mcp.mjs");
    await inspectMcp(page);
    await browser.close();
    app.kill();
    process.exit(0);
  }
  if (process.env.SHELL_TEST) {
    const { inspectShell } = await import("./shell.mjs");
    await inspectShell(page, ctx, profile, process.env.LISTVEN_EXE || exe, app);
    await browser.close();
    process.exit(0);
  }
  if (process.env.RESIZE) {
    const { resize } = await import("./resize.mjs");
    await resize(page);
    await browser.close();
    app.kill();
    process.exit(0);
  }
  if (process.env.VOLUME) {
    const { volume } = await import("./volume.mjs");
    await volume(page);
    await browser.close();
    app.kill();
    process.exit(0);
  }
  if (process.env.FILES) {
    const { inspectFiles } = await import("./files.mjs");
    await inspectFiles(page, profile);
    await browser.close();
    app.kill();
    process.exit(0);
  }
  if (process.env.INSPECT) {
    const { inspect } = await import("./inspection.mjs");
    await inspect(page, process.env.INSPECT);
    await browser.close();
    app.kill();
    process.exit(0);
  }
  if (process.env.VERIFY_RECOVERY) {
    await at(".tiptap").waitFor();
    assert.match(await at(".tiptap").innerText(), /Мгновенная запись/);
    console.log("PASS recovery");
    await browser.close();
    app.kill();
    process.exit(0);
  }
  console.log("Launch ms", Math.round(performance.now() - start));
  if (process.env.CRASH_TEST) {
    await click(".list header button:last-of-type");
    await at(".tiptap").click();
    await type("Мгновенная запись");
    app.kill();
    console.log("Forced termination");
    process.exit(0);
  }
  async function chooseOption(n, value) {
    await at(".modal .choice").nth(n).click();
    await at('.choice-item[data-value="' + value + '"]').click();
    await at(".choices").waitFor({ state: "hidden" });
  }
  const name = "Маршрут выходного дня";
  await click(".list header button:last-of-type");
  await at(".tiptap").click();
  await type(name);
  assert.equal(await at("h1").innerText(), name);
  await key("Enter");
  await type("Собрать рюкзак #поездки");
  await key("Enter");
  await click(".pill button:nth-child(2)");
  await type("Карта");
  await key("Enter");
  await type("Термос");
  await click("li input");
  await page.mouse.move(1, 1);
  await wait(450);
  const geometry = await page.evaluate(() =>
    ["aside", ".list", ".workspace header", "li input"].map((s) => {
      const b = document.querySelector(s).getBoundingClientRect();
      return [Math.round(b.width), Math.round(b.height)];
    }),
  );
  assert.equal(geometry[0][0], 214);
  assert.equal(geometry[1][0], 298);
  assert.equal(geometry[2][1], 56);
  assert.equal(geometry[3][1], 18);
  assert.equal(
    await at(".selected")
      .first()
      .evaluate((n) => getComputedStyle(n).backgroundColor),
    "rgb(252, 230, 155)",
  );
  await page.screenshot({ path: "docs/light.png" });
  await key("Control+n");
  await wait(150);
  await type("Расписание поездов");
  await key("Enter");
  await click(".pill button:nth-child(3)");
  await type("Город");
  await key("Tab");
  await type("Тверь");
  await page.reload();
  await at("td").first().waitFor();
  assert.match(await at(".tiptap").innerText(), /Тверь/);
  await at("#search").fill(name.toUpperCase());
  await at("li input").first().waitFor();
  assert.equal(await at("li input").first().isChecked(), true);
  assert.equal(await at(".row").count(), 1);
  await click(".list header button:first-of-type");
  await wait(250);
  await click("nav>button:nth-of-type(2)");
  await wait(200);
  assert.match(await at(".tiptap").innerText(), /Термос/);
  await click(".list header button:first-of-type");
  await wait(200);
  await click("nav>button:first-of-type");
  await wait(220);
  await at(".row").last().click({ button: "right" });
  await click(".menu button:first-child");
  await at(".pin").waitFor();
  await wait(250);
  await click("footer button:last-of-type");
  await at(".modal .choice").nth(1).click();
  await wait(300);
  await page.screenshot({ path: "docs/settings.png" });
  await key("Escape");
  await at(".choices").waitFor({ state: "hidden" });
  assert.equal(await at(".prefs").count(), 1);
  await at(".modal .choice").nth(1).press("Space");
  await at(".choices").waitFor();
  await key("End");
  await wait(80);
  await key("Enter");
  await at(".choices").waitFor({ state: "hidden" });
  await wait(210);
  await at(".modal .choice").first().click();
  await wait(250);
  await page.screenshot({ path: "docs/settings-dark.png" });
  await key("Escape");
  await at(".choices").waitFor({ state: "hidden" });
  await wait(200);
  await key("Escape");
  await at(".row").filter({ hasText: "Расписание поездов" }).click();
  await wait(250);
  assert.equal(
    await at("body").evaluate((n) => getComputedStyle(n).backgroundColor),
    "rgb(30, 30, 30)",
  );
  await page.screenshot({ path: "docs/dark.png" });
  await click("footer button:last-of-type");
  await chooseOption(1, "auto");
  await wait(200);
  await key("Escape");
  const smallWait = ctx
    .waitForEvent("page", { timeout: 4500 })
    .catch(() => ctx.pages().find((x) => x !== page));
  await key("Control+Shift+n");
  const small = await smallWait;
  assert.ok(small);
  await small.locator(".tiptap").waitFor({ timeout: 5000 });
  await wait(150);
  await small.keyboard.insertText("Быстрая запись");
  await small.locator(".workspace header>button").click();
  await at(".tiptap").getByText("Быстрая запись").waitFor();
  await at(".tiptap").click();
  await key("Control+End");
  await key("Enter");
  const chooser = page.waitForEvent("filechooser");
  await click(".pill button:nth-child(4)");
  await (await chooser).setFiles("docs/light.png");
  await at("figure img").waitFor();
  await wait(420);
  await page.reload();
  await at("figure img").waitFor();
  await click("figure img");
  await at(".file img").waitFor();
  await click(".file .line button:last-child");
  await at("figure").waitFor({ state: "detached" });
  await click(".workspace header>button");
  await page.getByText("История изменений", { exact: true }).click();
  await at(".history .choice").waitFor();
  await key("Escape");
  await click("footer button:last-of-type");
  await chooseOption(0, "en");
  await at(".modal label").filter({ hasText: "Appearance" }).waitFor();
  await key("Escape");
  await click("footer button:last-of-type");
  await chooseOption(0, "ru");
  await wait(120);
  await key("Escape");
  await click(".workspace header>button");
  const importChooser = page.waitForEvent("filechooser");
  await page.getByText("Импорт из файлов", { exact: true }).click();
  await (
    await importChooser
  ).setFiles([
    {
      name: "Sample.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(
        "# Покупки\n\n- [x] Хлеб\n- [ ] Сыр\n\n**Молоко** #магазин",
      ),
    },
    {
      name: "Plain.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Образец\nПривет 👋"),
    },
  ]);
  await at("li input").first().waitFor();
  assert.equal(await at("li input").first().isChecked(), true);
  await page.getByText("#магазин", { exact: true }).first().click();
  await wait(100);
  assert.equal(await at(".row").count(), 1);
  await click("nav>button:first-of-type");
  await wait(150);
  await click("footer button:first-child");
  await at(".folder input").first().fill("Список дел");
  await at(".folder input[type=checkbox]").last().check();
  await click(".folder>button");
  await page.getByText("Список дел", { exact: true }).click();
  await wait(160);
  assert.equal(await at(".row").count(), 2);
  await click("nav>button:first-of-type");
  await wait(120);
  for (let n = 0; n < 4; n++) {
    await key("Control+n");
    await wait(90);
    await type("Запись " + n);
  }
  await key("Control+n");
  await wait(150);
  await type("Мгновенная запись");
  assert.equal(await at(".error").count(), 0);
  if (process.env.CLOSE_TEST) {
    await page
      .evaluate(() => {
        // The archived 0.2.2 fixture predates the typed Tauri bridge.
        if (location.origin === "https://listven.invalid")
          return window.chrome.webview.postMessage({
            id: -1,
            op: "testClose",
            p: null,
          });
        return window.__TAURI_INTERNALS__.invoke("dispatch", {
          request: { op: "testClose" },
        });
      })
      .catch(() => {});
    await Promise.race([
      new Promise((r) => {
        if (app.exitCode !== null) r();
        else app.once("exit", r);
      }),
      wait(4000).then(() => {
        throw Error("Close timeout");
      }),
    ]);
  }
  console.log("PASS", name);
} catch (e) {
  const p = browser?.contexts()[0].pages()[0];
  if (p) {
    console.log(p.url(), (await p.locator("body").innerText()).slice(-600));
    await p.screenshot({ path: ".tools/error.png" });
  }
  throw e;
} finally {
  await browser?.close();
  app.kill();
}
