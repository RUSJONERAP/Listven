import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { statSync } from "node:fs";
const exe = process.argv[2],
  profile = randomUUID();
for (const phase of ["fresh", "repeat"]) {
  const port = 20000 + Math.floor(Math.random() * 2000);
  const start = performance.now();
  const child = spawn(exe, ["--test", profile], {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
    },
  });
  let browser;
  try {
    for (let i = 0; i < 200; i++) {
      try {
        await fetch("http://127.0.0.1:" + port + "/json/version");
        break;
      } catch {
        await wait(50);
      }
    }
    browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    const ctx = browser.contexts()[0];
    const p = ctx.pages()[0] || (await ctx.waitForEvent("page"));
    await p.locator(".list").waitFor({ timeout: 10000 });
    console.log(
      phase,
      statSync(exe).size,
      "start ms",
      Math.round(performance.now() - start),
    );
    await wait(4000);
    console.log(
      execFileSync("pwsh", [
        "-NoProfile",
        "-File",
        "tests/tree.ps1",
        String(child.pid),
      ])
        .toString()
        .trim(),
    );
    if (phase === "repeat") {
      const pick = p.waitForEvent("filechooser");
      await p.locator(".workspace header>button").click();
      await p.getByText("Импорт из файлов", { exact: true }).click();
      await (
        await pick
      ).setFiles(
        Array.from({ length: 100 }, (_, i) => ({
          name: i + ".txt",
          mimeType: "text/plain",
          buffer: Buffer.from("Запись " + i + "\nМетка " + i),
        })),
      );
      await p.locator(".row").first().waitFor();
      console.log(
        await p.evaluate(async () => {
          const timings = [];
          const tick = () => new Promise((r) => requestAnimationFrame(r));
          for (let i = 0; i < 20; i++) {
            const rows = document.querySelectorAll(".row");
            const r = rows[(i % 2) + 1],
              title = r.querySelector("b").textContent,
              start = performance.now();
            r.click();
            while (
              document.querySelector(".tiptap")?.innerText.split("\n")[0] !==
                title &&
              performance.now() - start < 2000
            )
              await tick();
            timings.push(performance.now() - start);
          }
          return timings.sort((a, b) => a - b).map(Math.round);
        }),
      );
      const s = performance.now();
      await p.locator("#search").fill("метка 79");
      await p
        .locator(".tiptap")
        .getByText("Запись 79", { exact: true })
        .waitFor();
      console.log("UI search ms", Math.round(performance.now() - s));
    }
  } finally {
    await browser?.close();
    child.kill();
    await wait(1100);
  }
}
