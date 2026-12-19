import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
export async function inspect(page, theme) {
  const el = (s) => page.locator(s);
  const press = (k) => page.keyboard.press(k);
  const type = (t) => page.keyboard.insertText(t);
  let clicks = 0;
  async function click(s) {
    const n = typeof s === "string" ? el(s).first() : s;
    await n.click();
    clicks++;
    await wait(55);
  }
  const item = (name) =>
    click(
      el(".menu[data-state=open]").getByRole("menuitem", { name, exact: true }),
    );
  const right = async (s) => {
    await el(s).first().click({ button: "right" });
    clicks++;
  };
  const esc = async () => {
    await press("Escape");
    await wait(200);
  };
  const visible = (s) => el(s).first().waitFor();
  const hidden = (s) => el(s).first().waitFor({ state: "hidden" });
  const shot = (n) =>
    page.screenshot({ path: "docs/" + n + "-" + theme + ".png" });
  async function select(i, v) {
    await click(el(".modal .choice").nth(i));
    await click('.choice-item[data-value="' + v + '"]');
    await hidden(".choices");
  }
  const settings = "footer button:last-child",
    more = ".workspace header>button",
    compose = ".list header button:last-child";
  const check = async () => {
    assert.equal(await el(".error").count(), 0);
    assert.equal(await el(".busy").count(), 0);
  };
  const size = async (w, h) => {
    await page.setViewportSize({ width: w, height: h });
    await wait(340);
  };
  const format = async (name) => {
    await click(".pill button:first-child");
    await item(name);
    await wait(150);
  };
  const table = async (name) => {
    await click(".pill button:nth-child(3)");
    await item(name);
    await wait(155);
  };
  await size(1190, 760);
  await click(settings);
  await select(1, theme);
  const keys = el(".prefs .keys kbd");
  assert.deepEqual(await keys.allTextContents(), [
    "Ctrl + N",
    "Ctrl + F",
    "Ctrl + Shift + F",
  ]);
  assert.ok(
    await keys.evaluateAll((elements) =>
      elements.every(
        (key, i) =>
          !i ||
          key.getBoundingClientRect().left -
            elements[i - 1].getBoundingClientRect().right >
            10,
      ),
    ),
  );
  await el(".prefs .choice").first().hover();
  const arrowGap = await el(".prefs .choice")
    .first()
    .evaluate(
      (b) =>
        b.getBoundingClientRect().right -
        b.querySelector("svg").getBoundingClientRect().right,
    );
  assert.ok(arrowGap >= 10);
  await click(".modal .choice");
  await wait(190);
  await el(".choice-item").last().hover();
  await wait(160);
  await shot("choice");
  await esc();
  await select(2, "Q");
  await click(".prefs input[type=range]");
  await press("ArrowRight");
  for (const row of await el(".prefs input[type=checkbox]").all()) {
    await click(row);
    assert.ok(await row.isChecked());
    await click(row);
  }
  await click(".segments button:last-child");
  for (const field of await el("input[type=number]").all()) {
    await field.fill("9");
    await press("Tab");
  }
  await click(".backup-info button:nth-child(2)");
  await hidden(".busy");
  await shot("data");
  await click(".segments button:first-child");
  assert.match(await el(".shortcut").innerText(), /Q/);
  await click(".modal header button");
  await hidden(".modal");
  await click(".rail header button");
  await wait(290);
  assert.equal(await el(".rail").evaluate((x) => x.clientWidth), 0);
  await click(".list header button:first-child");
  await wait(280);
  for (const divider of await el(".divider").all()) {
    const box = await divider.boundingBox();
    await page.mouse.move(box.x + 0.5, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 18, box.y + 80, { steps: 5 });
    await page.mouse.up();
  }
  console.log(theme, clicks, "settings, backup, panels");
  await click(".empty button");
  await visible(".tiptap");
  await type("Мой маршрут");
  await press("Enter");
  await type("Озеро и лес #лето");
  await press("Home");
  await press("Shift+End");
  if (!process.env.SHORT) {
    for (const [command, tag] of [
      ["Жирный", "strong"],
      ["Курсив", "em"],
      ["Подчёркнутый", "u"],
      ["Зачёркнутый", "s"],
      ["Выделение", "mark"],
      ["Моноширинный", "code"],
      ["Цитата", "blockquote"],
      ["Маркированный список", "ul"],
      ["Нумерованный список", "ol"],
      ["Блок кода", "pre"],
    ]) {
      await format(command);
      await visible(".tiptap " + tag);
      await format(command);
      await hidden(".tiptap " + tag);
    }
    await click(".pill button:first-child");
    await el(".menu button").nth(3).hover();
    await wait(300);
    await shot("format");
    await esc();
    await format("Подзаголовок");
    await visible(".tiptap h2");
    await format("Основной текст");
    await visible(".tiptap p");
    await format("Заголовок");
    assert.equal(await el(".tiptap h1").count(), 2);
    await format("Основной текст");
    await press("Control+End");
    await press("Enter");
    await format("Ссылка");
    await el(".ask input").fill("https://example.org/");
    await click(".ask .primary");
    await hidden(".ask");
    await visible(".tiptap a");
    await press("Control+End");
    await format("Разделитель");
    await visible(".tiptap hr");
    await format("Отменить");
    await hidden(".tiptap hr");
    await format("Повторить");
    await visible(".tiptap hr");
    await press("Control+End");
    await press("Enter");
    await click(".pill button:nth-child(3)");
    await visible("td");
    await table("Строка снизу");
    await table("Строка сверху");
    await table("Столбец справа");
    await table("Столбец слева");
    assert.equal(await el("td").count(), 16);
    await table("Удалить строку");
    await table("Удалить столбец");
    assert.equal(await el("td").count(), 9);
    await right("td");
    await item("Удалить таблицу");
    await hidden("td");
  }
  await press("Control+End");
  await press("Enter");
  await type("Рюкзак");
  await click(".pill button:nth-child(2)");
  await press("End");
  await press("Enter");
  await type("Палатка");
  await click("li input");
  await wait(220);
  await click(more);
  await press("ArrowDown");
  await wait(120);
  assert.ok(await el(".menu button:focus").count());
  await esc();
  await click(more);
  await item("Настройки");
  await click(".modal header button");
  await hidden(".modal");
  await press("Control+f");
  await el("#find").fill("Рюкзак");
  await visible(".hit.current");
  await click(".find button:first-of-type");
  await click(".find button:last-of-type");
  await click(".date");
  assert.match(await el(".date").innerText(), /Создано/);
  await click(".date");
  await check();
  console.log(theme, clicks, "editor, lists, links, table, find");
  await right("nav section button");
  await item("Переименовать");
  await el(".ask input").fill("отпуск");
  await press("Enter");
  await hidden(".ask");
  await visible("nav section button");
  assert.match(await el(".tiptap").innerText(), /#отпуск/);
  await click(compose);
  await type("Планы на выходные");
  await press("Enter");
  await type("Суббота");
  await el(".row").first().dragTo(el("nav section button").first());
  await wait(350);
  assert.match(await el(".tiptap").innerText(), /#отпуск/);
  await right(".row");
  await item("Закрепить");
  await click(".rows h3");
  await wait(140);
  assert.equal(await el(".row").count(), 1);
  await click(".rows h3");
  await wait(140);
  assert.equal(await el(".row").count(), 2);
  await right(".row");
  await item("Открепить");
  await click("footer button:first-child");
  await el(".folder input").first().fill("Отпуск");
  await select(0, "1");
  await el(".folder input").nth(1).fill("#отпуск");

  for (const num of await el(".folder input[type=number]").all())
    await num.fill("3");
  const features = el(".folder-features input");
  const all = features.first();
  await click(all);
  assert.equal(await el(".folder-features input:checked").count(), 5);
  await click(features.nth(1));
  assert.equal(await all.isChecked(), false);
  assert.equal(await el(".folder-features input:checked").count(), 3);
  await click(all);
  await click(all);
  assert.equal(await el(".folder-features input:checked").count(), 0);
  await click(all);
  assert.equal(await el(".folder input").nth(1).inputValue(), "#отпуск");
  assert.equal(await el(".folder input[type=number]").last().inputValue(), "3");
  assert.ok(
    await el(".folder").evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
  );
  await wait(210);
  await shot("smart");
  await click(".folder>button");
  await hidden(".modal");
  await click("nav>button:nth-of-type(3)");
  assert.equal(await el(".row").count(), 2);
  await right("nav>button:nth-of-type(3)");
  await item("Изменить");
  assert.equal(await el(".folder-features input:checked").count(), 5);
  await el(".folder input").first().fill("Каникулы");
  await click(".folder>button");
  await hidden(".modal");
  await right("nav>button:nth-of-type(3)");
  await item("Удалить папку");
  await click(".ask .danger");
  await hidden(".ask");
  await right("nav section button");
  await item("Удалить тег");
  await click(".ask .danger");
  await hidden(".ask");
  await hidden("nav section button");
  console.log(theme, clicks, "folders, tags, drag, pin");
  await press("Control+Shift+f");
  await el("#search").fill("План");
  await wait(380);
  assert.equal(await el(".row").count(), 1);
  await click(".search button");
  await wait(300);
  await click(".rows");
  await press("Control+a");
  await wait(150);
  assert.equal(await el(".selected").count(), 2);
  await click(".list header button:first-of-type");
  await wait(160);
  await click("nav>button:nth-of-type(2)");
  assert.equal(await el(".row").count(), 2);
  await right(".row");
  await item("Удалить навсегда");
  await click(".ask button:first-of-type");
  await hidden(".ask");
  assert.equal(await el(".row").count(), 2);
  await click(".list header button:first-of-type");
  await click(more);
  await item("Очистить корзину");
  await click(".ask .danger");
  await hidden(".ask");
  assert.equal(await el(".row").count(), 0);
  await click("nav>button:first-of-type");
  await size(690, 470);
  await shot("narrow");
  await click(".list header button:first-child");
  await visible(".overlay");
  await click(".overlay footer button:last-child");
  await click(".modal .choice:nth-of-type(1)");
  await wait(220);
  const box = await el(".choices").boundingBox();
  assert.ok(box.y > 0 && box.x + box.width < 690 && box.y + box.height < 470);
  await esc();
  await esc();
  await esc();
  await size(1160, 760);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await click(settings);
  await click(".modal .choice");
  assert.equal(
    await el(".choices").evaluate((n) => getComputedStyle(n).animationName),
    "none",
  );
  await esc();
  await esc();
  await check();
  console.log(theme, clicks, "PASS inspection");
}
