import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
export async function resize(page) {
  const warnings = [];
  await page.exposeFunction("resizeWarning", (m) => warnings.push(m));
  await page.evaluate(() =>
    window.addEventListener("error", (e) => {
      if (e.message.includes("ResizeObserver"))
        window.resizeWarning([
          innerWidth,
          innerHeight,
          document.querySelector(".choices")
            ? "select"
            : document.querySelector(".modal")
              ? "modal"
              : "list",
        ]);
    }),
  );
  await page.locator(".empty button").click();
  await page.locator(".tiptap").click();
  await page.keyboard.insertText("Проверка размеров окна");
  for (const w of [980, 850, 1150, 700, 1260, 800, 1200])
    await page.setViewportSize({ width: w, height: Math.round(w * 0.6) });
  await wait(350);
  await page.locator("footer button:last-child").click();
  for (const n of [1, 2, 0]) {
    await page.locator(".choice").nth(n).click();
    for (const w of [1000, 750, 690, 810, 1100])
      await page.setViewportSize({ width: w, height: Math.round(w * 0.57) });
    await page.keyboard.press("Escape");
    await wait(200);
  }
  await page.keyboard.press("Escape");
  await wait(350);
  console.log("ResizeObserver events", warnings.length, warnings.slice(0, 3));
  assert.equal(await page.locator(".error").count(), 0);
  await page.reload();
  await page
    .getByText("Проверка размеров окна", { exact: true })
    .last()
    .waitFor();
  if (process.env.BASELINE) return;
  await page.evaluate(() =>
    window.dispatchEvent(
      new ErrorEvent("error", {
        message:
          "ResizeObserver loop completed with undelivered notifications.",
      }),
    ),
  );
  await wait(120);
  assert.equal(await page.locator(".error").count(), 0);
  await page.evaluate(() =>
    window.dispatchEvent(
      new ErrorEvent("error", { message: "test: ordinary error" }),
    ),
  );
  await page.locator(".error").waitFor();
  assert.match(await page.locator(".error").innerText(), /ordinary error/);
  console.log("PASS resize and error handling");
}
