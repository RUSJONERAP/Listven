import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
export async function inspectFiles(page, profile) {
  const path = join(tmpdir(), "Listven-E2E", profile);
  const el = (s) => page.locator(s);
  const click = async (s) => {
    await (typeof s === "string" ? el(s).first() : s).click();
    await wait(180);
  };
  const menu = async (name) => {
    await click(".workspace header>button");
    await click(el(".menu").getByText(name, { exact: true }));
  };
  const prefs = async () => {
    await click("footer button:last-child");
    await click(".segments button:last-child");
  };
  const esc = async () => {
    await page.keyboard.press("Escape");
    await wait(220);
  };
  const type = (t) => page.keyboard.insertText(t);
  const choose = async () => {
    const p = page.waitForEvent("filechooser");
    await click(".pill button:last-child");
    await (await p).setFiles("docs/light.png");
    await el("figure img").waitFor();
  };
  await click(".empty button");
  await type("Байкал");
  await page.keyboard.press("Enter");
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData(
      "text/html",
      '<p><strong>Привет</strong> 🌿 <i>лето</i><img src="https://example.org/a.png" onerror="alert(1)"></p>',
    );
    document
      .querySelector(".tiptap")
      .dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }),
      );
  });
  await el(".tiptap strong").waitFor();
  assert.equal(await el(".tiptap img").count(), 0);
  await wait(500);
  await choose();
  await click("figure img");
  await click(".file .line button:first-child");
  await click(".file .line button:nth-child(2)");
  const png = readFileSync("docs/light.png");
  for (const dir of ["Preview", "Copies"])
    assert.deepEqual(readFileSync(join(path, dir, "light.png")), png);
  await esc();
  await menu("Экспорт Markdown");
  await wait(350);
  const files = () => readdirSync(join(path, "Exports"), { recursive: true });
  const exported = files().find((s) => s.endsWith(".md"));
  assert.match(
    readFileSync(join(path, "Exports", exported), "utf8"),
    /\*\*Привет\*\*/,
  );
  assert.deepEqual(
    readFileSync(
      join(
        path,
        "Exports",
        files().find((s) => s.endsWith(".png")),
      ),
    ),
    png,
  );
  console.log("PASS HTML paste, preview, copy, export");
  await prefs();
  await click(".backup-info button:first-child");
  await click(".backup-info button:nth-child(2)");
  await wait(240);
  assert.ok(
    readdirSync(join(path, "Snapshots")).some((x) => x.endsWith(".db")),
  );
  await esc();
  await click(".list header button:last-child");
  await type("Второй документ");
  await menu("Экспорт всех заметок");
  await wait(360);
  assert.equal(files().filter((s) => s.endsWith(".md")).length, 3);
  await prefs();
  await click(".backup-info button:last-child");
  await click(".ask button:first-child");
  assert.equal(await el(".prefs").count(), 1);
  await click(".backup-info button:last-child");
  const loaded = page.waitForEvent("load", { timeout: 6500 });
  await click(".ask .danger");
  await loaded;
  await el("figure img").waitFor();
  assert.equal(await el(".row").count(), 1);
  assert.equal(readdirSync(join(path, "Recovery")).length, 1);
  console.log("PASS backup, restore and recovery snapshot");
  await menu("История изменений");
  await click(".history .choice");
  await click(".choice-item:first-child");
  await wait(180);
  await click(".history > button:last-child");
  await wait(240);
  assert.equal(await el("figure").count(), 0);
  await menu("История изменений");
  await el(".version-paper figure img").waitFor();
  await page.screenshot({ path: "docs/history.png" });
  await click(".history > button:last-child");
  await el(".history").waitFor({ state: "hidden" });
  await el("figure img").waitFor();
  await click("figure img");
  await click(".file .line button:last-child");
  await el("figure").waitFor({ state: "hidden" });
  await click(".tiptap");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Зима\tЛето\nОсень\tВесна");
    document
      .querySelector(".tiptap")
      .dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }),
      );
  });
  await el("td").first().waitFor();
  assert.equal(await el("td").count(), 4);
  await page.reload();
  await el("td").first().waitFor();
  assert.match(await el("table").innerText(), /Весна/);
  assert.equal(await el(".error").count(), 0);
  console.log(
    "PASS history restore and undo, attachment deletion and TSV paste",
  );
}
