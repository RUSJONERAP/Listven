import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
export async function volume(page) {
  page.setDefaultTimeout(40000);
  const el = (s) => page.locator(s);
  const click = async (s) => el(s).first().click();
  await click(".workspace header>button");
  const pick = page.waitForEvent("filechooser");
  await page.getByText("Импорт из файлов", { exact: true }).click();
  const files = Array.from({ length: 2000 }, (_, i) => ({
    name: i + ".txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Запись " + i + "\nМетка " + i + " #проверка"),
  }));
  files.unshift({
    name: "large.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "Длинная запись\n" +
        (
          "Вечерняя прогулка по городу, заметки и зарисовки. ".repeat(5) + "\n"
        ).repeat(1000),
    ),
  });
  const chooser = await pick,
    start = performance.now();
  await chooser.setFiles(files);
  await el(".list header small").filter({ hasText: "2001" }).waitFor();
  await el(".tiptap").waitFor();
  console.log("Import via UI ms", Math.round(performance.now() - start));
  assert.ok((await el(".row").count()) < 40);
  await click(".tiptap");
  await page.keyboard.press("Control+End");
  const input = performance.now();
  await page.keyboard.insertText("КонецТекста");
  console.log("Large note insert ms", Math.round(performance.now() - input));
  await wait(600);
  const query = performance.now();
  await el("#search").fill("Метка 1764");
  await el(".tiptap").getByText("Запись 1764", { exact: true }).waitFor();
  console.log(
    "Keyboard search to editor ms",
    Math.round(performance.now() - query),
  );
  await el("#search").fill("КонецТекста");
  await el(".tiptap .hit").filter({ hasText: "КонецТекста" }).first().waitFor();
  await page.reload();
  await el(".tiptap")
    .getByText("КонецТекста", { exact: true })
    .first()
    .waitFor();
  assert.equal(await el(".error").count(), 0);
  console.log("PASS 2001 notes and large text persisted");
}
