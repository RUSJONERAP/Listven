import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

// Start from the synthetic 100-note fixture. No access to a normal profile.
export async function regression(p, ctx, invoke, log) {
  const at = (s) => p.locator(s);
  const insert = async (s) => {
    await at(".tiptap").focus();
    await p.keyboard.press("Control+End");
    await p.keyboard.insertText(s);
  };
  const select = async (i) => {
    await at(".row")
      .getByText("Запись " + i, { exact: true })
      .first()
      .click();
    await p.waitForFunction(
      (i) =>
        document.querySelector(".tiptap")?.firstElementChild.textContent ===
        "Запись " + i,
      i,
    );
  };
  await p.evaluate(() => {
    // Measure user actions without changing IPC handles or configuration.
    window.urls = new Set();
    const create = URL.createObjectURL,
      revoke = URL.revokeObjectURL;
    URL.createObjectURL = (b) => {
      const url = create.call(URL, b);
      window.urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      window.urls.delete(url);
      revoke.call(URL, url);
    };
  });
  const second = Number(
    (await at(".row b").nth(1).textContent()).split(" ")[1],
  );
  await select(second);
  await insert(" #тесткеш");
  await at("nav").getByText("#тесткеш", { exact: true }).waitFor();
  await p.waitForFunction(
    (i) => document.querySelector(".row b").textContent === "Запись " + i,
    second,
  );
  await insert("а");
  await at("nav").getByText("#тесткеша", { exact: true }).waitFor();
  await select(0);
  await at(".tiptap").focus();
  const before = await at(".tiptap").innerText();
  for (const key of ["Control+z", "Control+y"]) {
    await p.keyboard.press(key);
    assert.equal(await at(".tiptap").innerText(), before);
  }
  await select(second);
  assert.match(await at(".tiptap").innerText(), /#тесткеша/);
  const field = at("#search");
  for (const term of ["маркер", "маркер000010", "маркер", "маркер000011"])
    await field.fill(term);
  await p.waitForFunction(
    () =>
      document.querySelector(".tiptap")?.firstElementChild.textContent ===
      "Запись 11",
  );
  await wait(400);
  assert.equal(await at(".row").count(), 1);
  await field.fill("");
  await p.waitForFunction(() => document.querySelectorAll(".row").length > 1);
  const pending = ctx.waitForEvent("page", { timeout: 8000 });
  await invoke("quick");
  const q = await pending;
  await q.locator(".tiptap").waitFor();
  await q.locator(".tiptap").focus();
  await q.keyboard.insertText("#тестке");
  await q.locator(".suggest").waitFor();
  await q.keyboard.press("Tab");
  assert.match(await q.locator(".tiptap").innerText(), /#тесткеша/);
  await q.keyboard.press("Escape");
  await wait(800);
  await select(0);
  const pick = p.waitForEvent("filechooser");
  await at(".pill button:last-child").click();
  await (await pick).setFiles("docs/light.png");
  await at("figure img").waitFor();
  await wait(500);
  await select(second);
  await p.waitForFunction(
    () => !document.querySelector("figure img") && window.urls.size === 1,
  );
  await field.fill("маркер000011");
  await p.waitForFunction(
    () =>
      window.urls.size === 0 && document.querySelectorAll(".row").length === 1,
  );
  assert.equal(await at(".error").count(), 0);
  log("regression", 1);
}
