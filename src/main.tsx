import { McpSettings } from "./McpSettings";
import { handleMcp, cancelMcp } from "./mcp";
import { Cable } from "lucide-react";
import { Editor } from "@tiptap/core";
import { Ask, ask, asking } from "./Ask";
import "./style.css";
import { Choice } from "./Choice";
import * as Modal from "@radix-ui/react-dialog";
import { Presence } from "@radix-ui/react-presence";
import { Monitor, Sun, Moon, SlidersHorizontal, Archive } from "lucide-react";
import "./motion.css";
import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  PanelLeft,
  Trash2,
  SquarePen,
  ListChecks,
  Table2,
  Paperclip,
  Ellipsis,
  Search,
  Folder,
  FolderCog,
  Settings,
  Pin,
  ChevronDown,
  X,
  Undo2,
  Redo2,
  RotateCcw,
  Clock3,
  ArrowUpRight,
  Check,
  StickyNote,
  FolderPlus,
  FileDown,
  FileUp,
  Link2,
  Highlighter,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  List,
  ListOrdered,
  Quote,
  Minus,
  SquareCode,
  type LucideIcon,
} from "lucide-react";
import {
  notes,
  extensions,
  state,
  prefs,
  t,
  call,
  stage,
  flush,
  describe,
  refresh,
  read,
  quick,
  blank,
  day,
  uid,
  recover,
  replaceTag,
  updateMany,
  matches,
  importFiles,
  exportFiles,
  picture,
  isImage,
  type Doc,
  type Meta,
  type Folder as Filter,
  type FileInfo,
} from "./model";
import {
  editor,
  mount,
  suggestion,
  highlight,
  attach,
  uploading,
  link,
} from "./editor";

const root = createRoot(document.getElementById("root")!);
let active = "",
  selected: string[] = [],
  trash = false,
  tags: string[] = [],
  folder = "",
  q = "",
  find: string | null = null,
  hits: string[] | null = null,
  index = 0,
  created = false;
let side = localStorage.side !== "false",
  fold = localStorage.fold === "true",
  left = +localStorage.left || 214,
  middle = +localStorage.middle || 298;
let drawer = false,
  busy = false,
  error = "",
  dialog = "",
  file: FileInfo,
  versions: { at: number; doc: Doc; body: string }[] = [],
  draft: Filter;
type Action = [string, () => unknown, LucideIcon?];
const inlineButtons = new Set<LucideIcon>([
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
]);
const activeFormats = new Map<LucideIcon, string>([
  [Bold, "bold"],
  [Italic, "italic"],
  [Underline, "underline"],
  [Strikethrough, "strike"],
  [Highlighter, "highlight"],
  [List, "bulletList"],
  [ListOrdered, "orderedList"],
  [Quote, "blockquote"],
  [Code, "code"],
  [SquareCode, "codeBlock"],
  [Link2, "link"],
]);
function formatActive(i: number, icon?: LucideIcon) {
  if (!editor || editor.isDestroyed) return false;
  if (icon) {
    const mark = activeFormats.get(icon);
    return mark ? editor.isActive(mark) : false;
  }
  return i === 2
    ? editor.isActive("paragraph")
    : editor.isActive("heading", { level: i + 1 });
}
function popupHeight(items: Action[]) {
  return items.some((x) => x[2] === Bold) ? 464 : items.length * 32 + 16;
}

let menu: { x: number; y: number; items: Action[] } | null = null;
let searchTimer = 0,
  searchGeneration = 0;
let searching: Promise<string[]> | undefined;
const formats = new Map<string, Intl.DateTimeFormat>();
function date(n: number, full = false) {
  const d = new Date(n);
  const style = full
    ? "full"
    : d.toDateString() === new Date().toDateString()
      ? "time"
      : "day";
  const key = prefs.lang + style;
  if (!formats.has(key))
    formats.set(
      key,
      new Intl.DateTimeFormat(
        t("ru-RU", "en-US"),
        full
          ? { dateStyle: "long", timeStyle: "short" }
          : style === "time"
            ? { timeStyle: "short" }
            : { dateStyle: "short" },
      ),
    );
  return formats.get(key)!.format(d);
}
const current = () => notes.get(active);
const chosen = () => selected.map((i) => notes.get(i)!).filter(Boolean);
const all = () => [...notes.values()];
const label = () =>
  trash
    ? t("Недавно удалённые", "Recently Deleted")
    : state.folders.find((f) => f.id === folder)?.name ||
      tags.map((x) => "#" + x).join(" ") ||
      t("Все заметки", "All Notes");
const title = (m: Meta) => m.title || m.files || t("Новая заметка", "New Note");
// Keep only the current view. Date-based folders depend on the clock.
let viewCache:
  | {
      version: number;
      tags: string[];
      trash: boolean;
      fold: boolean;
      hits: string[] | null;
      f?: Filter;
      rows: Meta[];
      layout: object;
    }
  | undefined;
function noteView() {
  const f = state.folders.find((f) => f.id === folder);
  const prev = viewCache;
  if (
    prev &&
    prev.f === f &&
    !f?.created &&
    !f?.updated &&
    prev.hits === hits &&
    prev.tags === tags &&
    prev.trash === trash &&
    prev.fold === fold
  ) {
    if (prev.version === notes.version) return prev;
    // Subsequent keystrokes on the newest note cannot reorder the list.
    const first = prev.rows[0],
      next = notes.get(notes.lastId);
    if (
      prev.version + 1 === notes.version &&
      first &&
      next &&
      first.id === next.id &&
      !trash &&
      !hits &&
      !tags.length &&
      !f &&
      !next.deleted &&
      first.pin === next.pin &&
      next.updated >= first.updated &&
      new Date(first.updated).toDateString() ===
        new Date(next.updated).toDateString()
    ) {
      const rows = prev.rows.slice();
      rows[0] = next;
      return (viewCache = { ...prev, version: notes.version, rows });
    }
  }
  const rows = (
    hits
      ? hits.map((id) => notes.get(id)!).filter(Boolean)
      : all().sort((a, b) =>
          trash
            ? b.deleted - a.deleted
            : Number(b.pin) - Number(a.pin) || b.updated - a.updated,
        )
  ).filter(
    (m) =>
      !!m.deleted === trash &&
      tags.every((x) => m.tags.includes(x)) &&
      (!f || matches(m, f)) &&
      (!fold || !m.pin || trash || hits),
  );
  return (viewCache = {
    version: notes.version,
    tags,
    trash,
    fold,
    hits,
    f,
    rows,
    layout: {},
  });
}
const list = () => noteView().rows;
function render() {
  document.documentElement.dataset.theme = prefs.theme;
  document.documentElement.lang = prefs.lang;
  document.documentElement.style.setProperty("--size", prefs.size + "px");
  root.render(<App />);
}
function fail(e: unknown) {
  error = String(e);
  render();
}
window.addEventListener("unhandledrejection", (e) => fail(e.reason));
window.addEventListener("error", (e) => {
  // WebView2 defers some layout notifications until its next paint.
  // Keep this browser diagnostic visible in DevTools, outside the save/retry UI.
  if (
    e.error == null &&
    e.message ===
      "ResizeObserver loop completed with undelivered notifications."
  )
    return;
  fail(e.message);
});
async function locked(fn: () => Promise<void>) {
  if (busy || uploading) {
    if (uploading) fail(t("Идёт загрузка файла", "Uploading file"));
    return;
  }
  busy = true;
  menu = null;
  render();
  try {
    await flush();
    await fn();
  } finally {
    busy = false;
    render();
  }
}
function reset() {
  tags = [];
  folder = "";
  trash = false;
  hits = null;
  q = "";
  searchGeneration++;
  find = null;
  clearTimeout(searchTimer);
}
function show(m?: Meta, doc?: Doc, focus = false) {
  active = m?.id ?? "";
  selected = active ? [active] : [];
  created = false;
  if (!quick) localStorage.active = active;
  if (m && doc) {
    mount(active, doc, render, focus);
    requestAnimationFrame(() => {
      document.querySelector("article")?.scrollTo(0, 0);
      highlight(find ?? q);
    });
  } else editor?.destroy();
  render();
}
async function choose(m?: Meta, focus = false, stillCurrent = () => true) {
  if (
    m &&
    m.id === active &&
    editor &&
    !editor.isDestroyed &&
    editor.isEditable === !m.deleted
  ) {
    selected = [active];
    if (focus) editor.commands.focus();
    highlight(find ?? q);
    return;
  }
  const doc = m ? await read(m.id) : undefined;
  if (stillCurrent()) show(m, doc, focus);
}
function filter(deleted = false, tagList: string[] = [], f = "") {
  return locked(async () => {
    drawer = false;
    reset();
    trash = deleted;
    folder = f;
    tags = tagList;
    await choose(list()[0]);
  });
}
function create() {
  return locked(async () => {
    const old = current();
    if (
      old &&
      !old.deleted &&
      !old.title &&
      !old.files &&
      !old.tasks &&
      editor.isEmpty
    ) {
      editor.commands.focus();
      return;
    }
    const doc = blank();
    if (tags.length)
      doc.content!.push({
        type: "paragraph",
        content: [{ type: "text", text: tags.map((x) => "#" + x).join(" ") }],
      });
    const j = describe(doc);
    reset();
    stage(j);
    show(j.m, doc, true);
  });
}
function search(s: string) {
  const generation = ++searchGeneration;
  const currentQuery = () => generation === searchGeneration;
  const term = s.trim();
  const pasted = term.length >= 3 && s.length - q.length >= 3;
  q = s;
  clearTimeout(searchTimer);
  render();
  searchTimer = window.setTimeout(
    async () => {
      // Do not queue obsolete prefixes behind a busy FTS or a pending save.
      if (searching) await searching.catch(() => undefined);
      if (!currentQuery()) return;
      await flush();
      if (!currentQuery()) return;
      let result: string[] | null = null;
      if (term) {
        searching = call<string[]>("search", s);
        try {
          result = await searching;
        } finally {
          searching = undefined;
        }
      }
      while ((busy || uploading) && currentQuery())
        await new Promise((r) => setTimeout(r, 25));
      if (!currentQuery()) return;
      await locked(async () => {
        if (!currentQuery()) return;
        hits = result;
        await choose(list()[0], false, currentQuery);
      });
    },
    !term || pasted ? 0 : term.length >= 3 ? 85 : 120,
  );
}
async function edit(
  items: Meta[],
  fn: (m: Meta, d: Doc) => void,
  reload = false,
) {
  await locked(async () => {
    await updateMany(items, fn);
    if (reload) active = "";
    const rows = list();
    await choose(rows.find((m) => m.id === active) ?? rows[0]);
  });
}
const remove = (items: Meta[]) =>
  edit(items, (m) => (m.deleted = m.deleted ? 0 : Date.now()));
async function purge(items: Meta[]) {
  if (!items.length) return;
  if (
    (await ask({
      title: t("Удалить навсегда?", "Delete permanently?"),
      detail:
        t(
          "Восстановить из корзины будет невозможно. Выбрано записей — ",
          "This cannot be undone. Selected notes — ",
        ) + items.length,
      accept: t("Удалить", "Delete"),
      danger: true,
    })) !== null
  )
    void locked(async () => {
      await call("purge", items);
      items.forEach((m) => notes.delete(m.id));
      await choose(list()[0]);
    });
}
function popup(e: React.MouseEvent, items: Action[], context = false) {
  e.preventDefault();
  e.stopPropagation();
  const box = e.currentTarget.getBoundingClientRect();
  menu = {
    items,
    x: Math.min(innerWidth - 258, context ? e.clientX : box.left),
    y: Math.max(
      4,
      Math.min(
        innerHeight - Math.min(innerHeight - 10, popupHeight(items)),
        context ? e.clientY : box.bottom + 5,
      ),
    ),
  };
  render();
}
function openDialog(s: string) {
  dialog = s;
  menu = null;
  render();
}
async function history() {
  await locked(async () => {
    versions = (await call<string[]>("history", active)).map((x) =>
      JSON.parse(x),
    );
    openDialog("history");
  });
}
function restore(d: Doc) {
  void locked(async () => {
    const j = describe(d, current());
    j.checkpoint = true;
    stage(j);
    await flush();
    show(j.m, j.doc);
    dialog = "";
  });
}
function actions(items = chosen()): Action[] {
  if (!items.length) return [];
  if (items[0].deleted)
    return [
      [t("Восстановить", "Restore"), () => remove(items), RotateCcw],
      [t("Удалить навсегда", "Delete permanently"), () => purge(items), Trash2],
    ];
  const pin = !items[0].pin;
  const a: Action[] = [
    [
      pin ? t("Закрепить", "Pin") : t("Открепить", "Unpin"),
      () => edit(items, (m) => (m.pin = pin)),
      Pin,
    ],
  ];
  if (items.length === 1)
    a.push([
      t("История изменений", "Version history"),
      async () => {
        if (items[0].id !== active) await locked(() => choose(items[0]));
        await history();
      },
      Clock3,
    ]);
  return [
    ...a,
    [
      t("Экспорт Markdown", "Export Markdown"),
      () => exportFiles(items),
      FileDown,
    ],
    [t("Удалить", "Delete"), () => remove(items), Trash2],
  ];
}
function files(importing = false) {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  if (importing) input.accept = ".md,.markdown,.txt";
  input.onchange = () => {
    const fs = [...input.files!];
    if (importing)
      void locked(async () => {
        const first = await importFiles(fs);
        reset();
        await choose(first);
      });
    else void attach(fs);
  };
  input.click();
}
function more(): Action[] {
  return [
    ...actions(),
    ...(trash && list().length
      ? [
          [
            t("Очистить корзину", "Empty Trash"),
            () => purge(all().filter((x) => x.deleted)),
            Trash2,
          ] as Action,
        ]
      : []),
    [t("Импорт из файлов", "Import files"), () => files(true), FileUp],
    [
      t("Экспорт всех заметок", "Export all notes"),
      () => exportFiles(all().filter((m) => !m.deleted)),
      FileDown,
    ],
    [t("Быстрая заметка", "Quick Note"), () => call("quick"), StickyNote],
    [t("Настройки", "Settings"), () => openDialog("prefs"), Settings],
  ];
}
function table(): Action[] {
  const c = () => editor.chain().focus();
  return editor.isActive("table")
    ? [
        [t("Строка сверху", "Row above"), () => c().addRowBefore().run()],
        [t("Строка снизу", "Row below"), () => c().addRowAfter().run()],
        [
          t("Столбец слева", "Column before"),
          () => c().addColumnBefore().run(),
        ],
        [t("Столбец справа", "Column after"), () => c().addColumnAfter().run()],
        [t("Удалить строку", "Delete row"), () => c().deleteRow().run()],
        [t("Удалить столбец", "Delete column"), () => c().deleteColumn().run()],
        [
          t("Удалить таблицу", "Delete table"),
          () => c().deleteTable().run(),
          Trash2,
        ],
      ]
    : [
        [
          t("Вставить таблицу", "Insert table"),
          () =>
            c().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run(),
          Table2,
        ],
      ];
}
function format(): Action[] {
  const c = () => editor.chain().focus();
  return [
    [t("Заголовок", "Title"), () => c().toggleHeading({ level: 1 }).run()],
    [t("Подзаголовок", "Heading"), () => c().toggleHeading({ level: 2 }).run()],
    [t("Основной текст", "Body"), () => c().setParagraph().run()],
    [t("Жирный", "Bold"), () => c().toggleBold().run(), Bold],
    [t("Курсив", "Italic"), () => c().toggleItalic().run(), Italic],
    [
      t("Подчёркнутый", "Underline"),
      () => c().toggleUnderline().run(),
      Underline,
    ],
    [
      t("Зачёркнутый", "Strikethrough"),
      () => c().toggleStrike().run(),
      Strikethrough,
    ],
    [
      t("Выделение", "Highlight"),
      () => c().toggleHighlight().run(),
      Highlighter,
    ],
    [
      t("Маркированный список", "Bullet list"),
      () => c().toggleBulletList().run(),
      List,
    ],
    [
      t("Нумерованный список", "Numbered list"),
      () => c().toggleOrderedList().run(),
      ListOrdered,
    ],
    [t("Цитата", "Quote"), () => c().toggleBlockquote().run(), Quote],
    [t("Моноширинный", "Monospaced"), () => c().toggleCode().run(), Code],
    [
      t("Блок кода", "Code block"),
      () => c().toggleCodeBlock().run(),
      SquareCode,
    ],
    [t("Ссылка", "Link"), link, Link2],
    [t("Разделитель", "Divider"), () => c().setHorizontalRule().run(), Minus],
    [t("Отменить", "Undo"), () => c().undo().run(), Undo2],
    [t("Повторить", "Redo"), () => c().redo().run(), Redo2],
  ];
}
const features = ["files", "tasks", "pin", "unfinished"] as const;
function folderForm(f?: Filter) {
  draft = f
    ? structuredClone(f)
    : {
        id: uid(),
        name: "",
        tags: [],
        created: 0,
        updated: 0,
        files: false,
        pin: false,
        tasks: false,
        unfinished: false,
        any: false,
      };
  openDialog("folder");
}
async function folders(next: Filter[]) {
  await call("folders", next);
  state.folders = next;
  dialog = "";
  await filter();
}
async function rename(tag: string, del = false) {
  const input = await ask(
    del
      ? {
          title: t("Удалить тег #", "Remove tag #") + tag + "?",
          detail: t(
            "Тег исчезнет из всех заметок. Сами заметки останутся.",
            "Only the tag will be removed from all notes.",
          ),
          accept: t("Удалить", "Remove"),
          danger: true,
        }
      : {
          title: t("Переименовать тег", "Rename tag"),
          initial: tag,
          accept: t("Готово", "Done"),
          validate: (v) => /^#?[\p{L}\p{N}_-]+$/u.test(v),
        },
  );
  if (input === null) return;
  const name = input.replace(/^#/, "").toLowerCase();
  if (name === tag) return;
  void locked(async () => {
    const next = state.folders.map((f) => ({
      ...f,
      tags: [
        ...new Set(f.tags.map((x) => (x === tag ? name : x)).filter(Boolean)),
      ],
    }));
    await updateMany(
      all().filter((x) => x.tags.includes(tag)),
      (m, d) => {
        replaceTag(d, tag, name);
        m.updated = Date.now();
      },
      next,
    );
    state.folders = next;
    reset();
    active = "";
    await choose(list()[0]);
  });
}
function drop(e: React.DragEvent, tag?: string) {
  e.preventDefault();
  if (!e.dataTransfer.types.includes("application/listven")) return;
  const items = chosen();
  if (tag)
    void edit(
      items.filter((x) => !x.tags.includes(tag)),
      (m, d) => {
        d.content!.push({
          type: "paragraph",
          content: [{ type: "text", text: "#" + tag }],
        });
        m.updated = Date.now();
      },
      true,
    );
  else if (items.some((x) => !x.deleted)) void remove(items);
}
function Button({
  icon: Icon,
  title,
  run,
  disabled = false,
}: {
  icon?: LucideIcon;
  title: string;
  run: (e: React.MouseEvent) => unknown;
  disabled?: boolean;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {Icon ? <Icon /> : <span className="format-type">Aa</span>}
    </button>
  );
}
const Nav = React.memo(function Nav(_props: {
  version: number;
  folders: Filter[];
  tags: string[];
  folder: string;
  lang: string;
  trash: boolean;
  clock?: number;
}) {
  const alive = all().filter((m) => !m.deleted),
    available = [...new Set(alive.flatMap((m) => m.tags))].sort();
  return (
    <aside>
      <header>
        <Button
          icon={PanelLeft}
          title={t("Скрыть панель", "Hide sidebar")}
          run={toggle}
        />
        <strong>Listven</strong>
      </header>
      <nav>
        <h4>{t("На этом компьютере", "On My PC")}</h4>
        <button
          className={!trash && !folder && !tags.length ? "on" : ""}
          onClick={() => filter()}
        >
          <Folder />
          {t("Все заметки", "All Notes")}
          <small>{alive.length}</small>
        </button>
        <button
          className={trash ? "on" : ""}
          onClick={() => filter(true)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => drop(e)}
          onContextMenu={(e) =>
            popup(
              e,
              [
                [
                  t("Очистить корзину", "Empty Trash"),
                  () => purge(all().filter((m) => m.deleted)),
                ],
              ],
              true,
            )
          }
        >
          <Trash2 />
          {t("Недавно удалённые", "Recently Deleted")}
          <small>{notes.size - alive.length}</small>
        </button>
        {state.folders.length > 0 && (
          <h4>{t("Умные папки", "Smart Folders")}</h4>
        )}
        {state.folders.map((f) => (
          <button
            key={f.id}
            className={folder === f.id ? "on" : ""}
            onClick={() => filter(false, [], f.id)}
            onContextMenu={(e) =>
              popup(
                e,
                [
                  [t("Изменить", "Edit"), () => folderForm(f)],
                  [
                    t("Удалить папку", "Remove folder"),
                    async () => {
                      if (
                        (await ask({
                          title: t(
                            "Удалить умную папку?",
                            "Remove Smart Folder?",
                          ),
                          detail: t(
                            "Все заметки сохранятся.",
                            "All notes will be kept.",
                          ),
                          danger: true,
                          accept: t("Удалить", "Remove"),
                        })) !== null
                      )
                        await folders(
                          state.folders.filter((x) => x.id !== f.id),
                        );
                    },
                    Trash2,
                  ],
                ],
                true,
              )
            }
          >
            <FolderCog />
            <span>{f.name}</span>
            <small>{alive.filter((m) => matches(m, f)).length}</small>
          </button>
        ))}
        {available.length > 0 && (
          <>
            <h4>{t("Теги", "Tags")}</h4>
            <section>
              {available.map((tag) => (
                <button
                  key={tag}
                  className={tags.includes(tag) ? "on" : ""}
                  onClick={() =>
                    filter(
                      false,
                      tags.includes(tag)
                        ? tags.filter((x) => x !== tag)
                        : [...tags, tag],
                    )
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => drop(e, tag)}
                  onContextMenu={(e) =>
                    popup(
                      e,
                      [
                        [t("Переименовать", "Rename"), () => rename(tag)],
                        [
                          t("Удалить тег", "Delete tag"),
                          () => rename(tag, true),
                          Trash2,
                        ],
                      ],
                      true,
                    )
                  }
                >
                  #{tag}
                </button>
              ))}
            </section>
          </>
        )}
      </nav>
      <footer>
        <button onClick={() => folderForm()}>
          <FolderPlus />
          {t("Умная папка", "Smart Folder")}
        </button>
        <Button
          title={t("Настройки", "Settings")}
          icon={Settings}
          run={() => openDialog("prefs")}
        />
      </footer>
    </aside>
  );
});
function toggle() {
  if (drawer) {
    drawer = false;
    render();
    return;
  }
  side = !side;
  localStorage.side = side;
  render();
}
function divider(first: boolean) {
  return (
    <div
      className="divider"
      onPointerDown={(e) => {
        document.body.classList.add("resizing");
        const start = e.clientX,
          w = first ? left : middle;
        document.onpointermove = (ev) => {
          const v = Math.max(
            first ? 198 : 225,
            Math.min(first ? 330 : 440, w + ev.clientX - start),
          );
          if (first) localStorage.left = left = v;
          else localStorage.middle = middle = v;
          render();
        };
        document.onpointerup = document.onpointercancel = () => {
          document.body.classList.remove("resizing");
          document.onpointermove =
            document.onpointerup =
            document.onpointercancel =
              null;
        };
      }}
    />
  );
}
const months = {
  ru: new Intl.DateTimeFormat("ru", { month: "long", year: "numeric" }),
  en: new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }),
};
function group(m: Meta, today: number) {
  if (hits) return t("Результаты", "Results");
  if (m.pin && !trash) return t("Закреплённые", "Pinned");
  const d = new Date(m.deleted || m.updated),
    a = Math.round((today - new Date(d).setHours(0, 0, 0, 0)) / day);
  return a < 1
    ? t("Сегодня", "Today")
    : a < 2
      ? t("Вчера", "Yesterday")
      : a < 8
        ? t("Предыдущие 7 дней", "Previous 7 Days")
        : a < 31
          ? t("Предыдущие 30 дней", "Previous 30 Days")
          : months[prefs.lang === "ru" ? "ru" : "en"].format(d);
}
function Picture({ info }: { info: FileInfo }) {
  const [src, set] = useState("");
  useEffect(() => {
    let live = true,
      url = "";
    picture(info).then((x) => {
      if (live) set((url = x));
      else URL.revokeObjectURL(x);
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [info.hash]);
  return src ? <img src={src} alt={info.name} /> : null;
}
function mark(s: string) {
  const words = q.match(/[\p{L}\p{N}]+/gu);
  return !words
    ? s
    : s
        .split(new RegExp("(" + words.join("|") + ")", "ig"))
        .map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x));
}
function Rows({ rows, layout }: { rows: Meta[]; layout: object }) {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = t("Закреплённые", "Pinned");
  const today = new Date().setHours(0, 0, 0, 0);
  // Cache group boundaries, not the text of a row or an editor instance.
  const { items, getItemKey } = React.useMemo(() => {
    const items: (number | string)[] = [];
    if (
      fold &&
      !trash &&
      !hits &&
      all().some(
        (m) =>
          m.pin &&
          !m.deleted &&
          tags.every((x) => m.tags.includes(x)) &&
          (!folder ||
            matches(
              m,
              state.folders.find((f) => f.id === folder)!,
            )),
      )
    )
      items.push(pinned);
    let prev = "";
    for (let i = 0; i < rows.length; i++) {
      const g = group(rows[i], today);
      if (g !== prev) items.push(g);
      prev = g;
      items.push(i);
    }
    const getItemKey = (i: number) => {
      const entry = items[i];
      return typeof entry === "string" ? entry : rows[entry].id;
    };
    return { items, getItemKey };
  }, [layout, today, prefs.lang]);
  const v = useVirtualizer({
    useAnimationFrameWithResizeObserver: true,
    count: items.length,
    getItemKey,
    getScrollElement: () => ref.current,
    estimateSize: (i) => (typeof items[i] === "string" ? 42 : 69),
    overscan: 6,
  });
  useLayoutEffect(() => {
    const i = items.findIndex(
      (x) => typeof x === "number" && rows[x].id === active,
    );
    if (i >= 0) v.scrollToIndex(i, { align: "auto" });
  }, [active, q]);
  return (
    <div
      className="rows"
      ref={ref}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Delete" && active) {
          if (trash) purge(chosen());
          else void remove(chosen());
        }
        if (e.ctrlKey && e.code === "KeyA") {
          e.preventDefault();
          selected = rows.map((x) => x.id);
          render();
        }
        if (e.key === "Enter" && active) editor.commands.focus();
        if (["ArrowDown", "ArrowUp"].includes(e.key)) {
          e.preventDefault();
          step(e.key === "ArrowDown" ? 1 : -1);
        }
      }}
    >
      {!items.length && (
        <p className="muted">
          {q
            ? t("Ничего не найдено", "No results")
            : t("Нет заметок", "No Notes")}
        </p>
      )}
      <div style={{ height: v.getTotalSize(), position: "relative" }}>
        {v.getVirtualItems().map((x) => {
          const item = items[x.index],
            m = typeof item === "number" ? rows[item] : item,
            style = { top: x.start, height: x.size };
          if (typeof m === "string")
            return (
              <h3
                style={style}
                key={x.key}
                onClick={() => {
                  if (m === pinned) {
                    localStorage.fold = fold = !fold;
                    render();
                  }
                }}
              >
                {m}
                {m === pinned && (
                  <ChevronDown className={fold ? "folded" : ""} />
                )}
              </h3>
            );
          return (
            <div
              key={m.id}
              style={style}
              className={"row " + (selected.includes(m.id) ? "selected" : "")}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/listven", m.id);
                if (!selected.includes(m.id)) selected = [m.id];
                render();
              }}
              onClick={(e) => {
                if (e.shiftKey && active) {
                  const a = rows.findIndex((x) => x.id === active),
                    b = rows.indexOf(m);
                  selected = rows
                    .slice(Math.min(a, b), Math.max(a, b) + 1)
                    .map((x) => x.id);
                  render();
                } else if (e.ctrlKey) {
                  selected =
                    selected.includes(m.id) && selected.length > 1
                      ? selected.filter((x) => x !== m.id)
                      : [...new Set([...selected, m.id])];
                  render();
                } else void locked(() => choose(m));
              }}
              onContextMenu={(e) => {
                if (!selected.includes(m.id)) selected = [m.id];
                popup(e, actions(), true);
              }}
            >
              {m.pin && <Pin className="pin" />}
              <div>
                <b>{mark(title(m))}</b>
                <span>
                  <time>{date(m.deleted || m.updated)}</time>{" "}
                  {mark(
                    m.preview ||
                      m.files ||
                      t("Нет текста", "No additional text"),
                  )}
                </span>
                {!!m.deleted && (
                  <small>
                    {Math.max(
                      0,
                      30 - Math.floor((Date.now() - m.deleted) / day),
                    )}{" "}
                    {t("дн. до удаления", "days left")}
                  </small>
                )}
              </div>
              {m.thumb ? (
                <Picture info={m.thumb} />
              ) : m.files ? (
                <Paperclip />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
function step(n: number) {
  const rows = list(),
    m = rows[rows.findIndex((x) => x.id === active) + n];
  if (m) void locked(() => choose(m));
}

function Tools() {
  const off = !active || trash;
  return (
    <>
      <div className="pill">
        <Button
          title={t("Форматирование", "Format")}
          disabled={off}
          run={(e) => popup(e, format())}
        />
        <Button
          title={t("Чек-лист", "Checklist")}
          disabled={off}
          icon={ListChecks}
          run={() => editor.chain().focus().toggleTaskList().run()}
        />
        <Button
          title={t("Таблица", "Table")}
          disabled={off}
          icon={Table2}
          run={(e) =>
            editor.isActive("table") ? popup(e, table()) : table()[0][1]()
          }
        />
        <Button
          title={t("Вложение", "Attachment")}
          disabled={off}
          icon={Paperclip}
          run={() => files()}
        />
      </div>
      {quick ? (
        <Button
          title={t("Открыть в Listven", "Open in Listven")}
          icon={ArrowUpRight}
          run={() => close(true)}
        />
      ) : (
        <Button
          title={t("Ещё", "More")}
          icon={Ellipsis}
          run={(e) => popup(e, more())}
        />
      )}
    </>
  );
}
function TextArea() {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (active && editor && !editor.isDestroyed)
      container.current?.replaceChildren(editor.view.dom);
  }, [editor, active]);
  const m = current();
  return (
    <article
      onClick={(e) => {
        if (e.target === e.currentTarget && active)
          editor.commands.focus("end");
      }}
      onContextMenu={(e) => {
        if (!active || trash) return;
        const td = (e.target as Element).closest("td,th");
        if (td) {
          const p = editor.view.posAtCoords({
            left: e.clientX,
            top: e.clientY,
          });
          if (p) editor.commands.setTextSelection(p.pos);
        }
        popup(e, td ? table() : format(), true);
      }}
    >
      {m ? (
        <>
          <div
            className="date"
            onClick={() => {
              created = !created;
              render();
            }}
          >
            {created ? t("Создано · ", "Created · ") : ""}
            {date(created ? m.created : m.updated, true)}
          </div>
          <div key={m.id} ref={container} className="paper" />
          {suggestion && <div className="suggest">Tab · {suggestion}</div>}
        </>
      ) : (
        <div className="empty">
          <StickyNote />
          <strong>
            {q
              ? t("Ничего не найдено", "No results")
              : trash
                ? t("Корзина пуста", "Trash is empty")
                : t("Нет заметок", "No Notes")}
          </strong>
          {!trash && !q && (
            <button onClick={create}>
              <SquarePen />
              {t("Создать заметку", "New Note")}
              <kbd>Ctrl N</kbd>
            </button>
          )}
        </div>
      )}
    </article>
  );
}
let settingsQueue = Promise.resolve();
function change<K extends keyof typeof prefs>(k: K, value: (typeof prefs)[K]) {
  const write = settingsQueue.then(async () => {
    const next = { ...prefs, [k]: value };
    await call("prefs", next);
    Object.assign(prefs, next);
    render();
  });
  settingsQueue = write.catch(fail);
}
function Preferences() {
  const [tab, setTab] = useState("general");
  const [size, setSize] = useState(prefs.size);
  return (
    <>
      <div
        className="segments"
        role="group"
        aria-label={t("Настройки", "Settings")}
      >
        <button
          aria-pressed={tab === "general"}
          onClick={() => setTab("general")}
        >
          <SlidersHorizontal />
          {t("Основные", "General")}
        </button>
        <button aria-pressed={tab === "mcp"} onClick={() => setTab("mcp")}>
          <Cable />
          MCP
        </button>
        <button aria-pressed={tab === "data"} onClick={() => setTab("data")}>
          <Archive />
          {t("Данные", "Data")}
        </button>
      </div>
      <div className="settings-page" key={tab}>
        {tab === "mcp" ? (
          <McpSettings />
        ) : tab === "general" ? (
          <>
            <div className="setting-group">
              <label>
                {t("Язык", "Language")}
                <Choice
                  label={t("Язык", "Language")}
                  value={prefs.lang}
                  onChange={(v) => change("lang", v)}
                  options={[
                    ["ru", "Русский"],
                    ["en", "English"],
                  ]}
                />
              </label>
              <label>
                {t("Оформление", "Appearance")}
                <Choice
                  label={t("Оформление", "Appearance")}
                  value={prefs.theme}
                  onChange={(v) => change("theme", v)}
                  options={[
                    ["auto", t("Системное", "System"), Monitor],
                    ["light", t("Светлое", "Light"), Sun],
                    ["dark", t("Тёмное", "Dark"), Moon],
                  ]}
                />
              </label>
              <label>
                {t("Размер текста", "Text size")} · {size}
                <input
                  type="range"
                  min={12}
                  max={26}
                  value={size}
                  onChange={(e) => {
                    setSize(+e.target.value);
                    change("size", +e.target.value);
                  }}
                />
              </label>
            </div>
            <div className="setting-group">
              {(["sort", "tray", "startup"] as const).map((k, i) => (
                <label key={k}>
                  {
                    [
                      t(
                        "Перемещать выполненные вниз",
                        "Move checked items to bottom",
                      ),
                      t(
                        "При закрытии сворачивать в трей",
                        "Close to system tray",
                      ),
                      t("Запускать вместе с Windows", "Start with Windows"),
                    ][i]
                  }
                  <input
                    type="checkbox"
                    checked={prefs[k]}
                    onChange={(e) => change(k, e.target.checked)}
                  />
                </label>
              ))}
              <label>
                {t("Быстрая заметка", "Quick Note")}
                <span className="shortcut">
                  Ctrl + Shift +{" "}
                  <Choice
                    compact
                    label={t("Быстрая заметка", "Quick Note")}
                    value={prefs.hot}
                    options={[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]
                      .filter((x) => x === prefs.hot || !["F", "Z"].includes(x))
                      .map((x) => [x, x])}
                    onChange={(v) => change("hot", v)}
                  />
                </span>
              </label>
            </div>
            <small className="keys">
              <span>
                <kbd>Ctrl + N</kbd>
                {t("Создать", "New note")}
              </span>
              <span>
                <kbd>Ctrl + F</kbd>
                {t("Найти в заметке", "Find in note")}
              </span>
              <span>
                <kbd>Ctrl + Shift + F</kbd>
                {t("Поиск по заметкам", "Search notes")}
              </span>
            </small>
          </>
        ) : (
          <>
            <div className="setting-group">
              {(["days", "hours", "keep"] as const).map((k, i) => (
                <label key={k}>
                  {
                    [
                      t("Хранить историю, дней", "History, days"),
                      t(
                        "Интервал копирования, часов",
                        "Backup interval, hours",
                      ),
                      t("Количество копий", "Copies to keep"),
                    ][i]
                  }
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    defaultValue={prefs[k]}
                    onBlur={(e) => {
                      const value = e.target.value
                        ? Math.min(
                            3650,
                            Math.max(1, Math.round(+e.target.value)),
                          )
                        : prefs[k];
                      e.target.value = String(value);
                      if (value !== prefs[k]) change(k, value);
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="backup-info">
              <small>{state.dir}</small>
              <div className="line">
                <button
                  onClick={async () => {
                    state.dir = await call("dir");
                    render();
                  }}
                >
                  {t("Папка…", "Folder…")}
                </button>
                <button
                  onClick={() =>
                    locked(async () => {
                      state.last = await call("backup");
                    })
                  }
                >
                  {t("Создать копию", "Back up now")}
                </button>
                <button
                  onClick={async () => {
                    if (
                      (await ask({
                        title: t(
                          "Восстановить из копии?",
                          "Restore from backup?",
                        ),
                        detail: t(
                          "Текущие данные будут заменены. Прежняя база сохранится в Recovery.",
                          "Current data will be replaced and saved in Recovery.",
                        ),
                        accept: t("Продолжить", "Continue"),
                        danger: true,
                      })) !== null
                    )
                      void locked(async () => {
                        if (await call<boolean>("restore")) {
                          reset();
                          await refresh();
                          dialog = "";
                          await choose(list()[0]);
                          location.reload();
                        }
                      });
                  }}
                >
                  {t("Восстановить…", "Restore…")}
                </button>
              </div>
              <small>
                {t("Последняя копия", "Last backup")} ·{" "}
                {state.last ? date(state.last, true) : "—"}
              </small>
            </div>
            <h4>
              Listven 0.4.1 ·{" "}
              {t("Локально, без синхронизации", "Local only, sync off")}
            </h4>
            <small>{state.root}</small>
          </>
        )}
      </div>
    </>
  );
}
function VersionPreview({ doc }: { doc: Doc }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const view = new Editor({
      element: el.current!,
      extensions,
      editable: false,
      content: doc,
    });
    el.current!.parentElement!.scrollTop = 0;
    return () => view.destroy();
  }, [doc]);
  return (
    <div className="version-paper">
      <div ref={el} inert />
    </div>
  );
}
function Dialog({
  kind,
  ref,
}: {
  kind: string;
  ref?: React.Ref<HTMLDivElement>;
}) {
  const [v, set] = useState(0);
  return (
    <Modal.Content
      ref={ref}
      className={"modal " + kind}
      aria-describedby={undefined}
      onOpenAutoFocus={(e) => {
        if (kind === "folder") {
          e.preventDefault();
          document.querySelector<HTMLInputElement>(".folder input")?.focus();
        }
      }}
    >
      <header>
        <Modal.Title asChild>
          <strong>
            {kind === "prefs"
              ? t("Настройки", "Settings")
              : kind === "folder"
                ? t("Умная папка", "Smart Folder")
                : kind === "file"
                  ? file.name
                  : t("История изменений", "Version history")}
          </strong>
        </Modal.Title>
        <Button title="Esc" icon={X} run={() => openDialog("")} />
      </header>
      {kind === "prefs" ? (
        <Preferences />
      ) : kind === "folder" ? (
        <>
          <input
            autoFocus
            placeholder={t("Название", "Name")}
            value={draft.name}
            onChange={(e) => {
              draft.name = e.target.value;
              render();
            }}
          />
          <label>
            {t("Совпадение условий", "Match")}
            <Choice
              label={t("Совпадение условий", "Match")}
              value={String(+draft.any)}
              options={[
                ["0", t("Все условия", "All conditions")],
                ["1", t("Хотя бы одно", "Any condition")],
              ]}
              onChange={(v) => {
                draft.any = v === "1";
                render();
              }}
            />
          </label>
          <input
            placeholder={t(
              "Теги, например #работа #идеи",
              "Tags, e.g. #work #ideas",
            )}
            defaultValue={draft.tags.map((tag) => "#" + tag).join(" ")}
            onChange={(e) => {
              draft.tags =
                e.target.value.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) ?? [];
            }}
          />

          <div className="setting-group folder-features">
            <label>
              <strong>{t("Выбрать все", "Select all")}</strong>
              <input
                type="checkbox"
                checked={features.every((k) => draft[k])}
                onChange={(e) => {
                  for (const k of features) draft[k] = e.target.checked;
                  render();
                }}
              />
            </label>
            {features.map((k, i) => (
              <label key={k}>
                {
                  [
                    t("Есть вложения", "Has attachments"),
                    t("Есть чек-листы", "Has checklists"),
                    t("Заметка закреплена", "Is pinned"),
                    t("Есть невыполненные пункты", "Has unchecked items"),
                  ][i]
                }
                <input
                  type="checkbox"
                  checked={draft[k]}
                  onChange={(e) => {
                    draft[k] = e.target.checked;
                    render();
                  }}
                />
              </label>
            ))}
          </div>
          <div
            className="setting-group folder-dates"
            role="group"
            aria-labelledby="date-heading"
          >
            <div className="date-heading">
              <strong id="date-heading">
                {t("Даты заметок", "Note dates")}
              </strong>
              <span>{t("За последние", "In the last")}</span>
            </div>
            {(["created", "updated"] as const).map((k) => (
              <label key={k}>
                {k === "created"
                  ? t("Когда заметку создали", "When the note was created")
                  : t(
                      "Когда её последний раз меняли",
                      "When it was last edited",
                    )}
                <span>
                  <input
                    type="number"
                    min={0}
                    placeholder="—"
                    defaultValue={draft[k] || ""}
                    aria-describedby="date-help"
                    onChange={(e) => {
                      draft[k] = Math.max(0, +e.target.value);
                    }}
                  />
                  {t("дн.", "days")}
                </span>
              </label>
            ))}
          </div>
          <details id="date-help">
            <summary>
              {t(
                "Пустое поле — за всё время. Как работают даты?",
                "Blank means all time. How do dates work?",
              )}
            </summary>
            {t(
              "Допустим, вы создали заметку месяц назад и дописали её сегодня. Если поставить 7 только в первом поле, она не попадёт в папку. Если поставить 7 только во втором — попадёт. Период отсчитывается от текущего момента.",
              "Suppose you wrote a note last month and edited it today. Entering 7 in the first field alone excludes it. Entering 7 in the second field alone includes it. Each period is measured back from now.",
            )}
          </details>
          <button
            disabled={!draft.name.trim()}
            onClick={() =>
              folders([
                ...state.folders.filter((f) => f.id !== draft.id),
                draft,
              ])
            }
          >
            <Check />
            {t("Готово", "Done")}
          </button>
        </>
      ) : kind === "file" ? (
        <>
          {isImage(file) && <Picture info={file} />}
          <small>{Math.ceil(file.size / 1024)} KB</small>
          <div className="line">
            <button onClick={() => call("open", file)}>
              {t("Открыть", "Open")}
            </button>
            <button onClick={() => call("copy", file)}>
              {t("Сохранить копию", "Save a copy")}
            </button>
            {!trash && (
              <button
                onClick={() => {
                  editor.commands.deleteSelection();
                  openDialog("");
                }}
              >
                {t("Удалить", "Delete")}
              </button>
            )}
          </div>
        </>
      ) : versions.length ? (
        <>
          <Choice
            label={t("Версия", "Version")}
            value={String(v)}
            onChange={(x) => set(Number(x))}
            options={versions.map((x, i) => [
              String(i),
              new Date(x.at).toLocaleString(prefs.lang),
            ])}
          />
          <VersionPreview doc={versions[v].doc} />
          <button onClick={() => restore(versions[v].doc)}>
            {t("Восстановить эту версию", "Restore version")}
          </button>
        </>
      ) : (
        <p>{t("Предыдущих версий нет", "No previous versions")}</p>
      )}
    </Modal.Content>
  );
}
const hotkeyLabel = new Map<LucideIcon, string>([
  [Bold, "Ctrl B"],
  [Italic, "Ctrl I"],
  [Underline, "Ctrl U"],
  [Link2, "Ctrl K"],
  [Undo2, "Ctrl Z"],
  [Redo2, "Ctrl Y"],
]);
function App() {
  const last = useRef(dialog);
  if (dialog) last.current = dialog;
  const lastMenu = useRef(menu);
  if (menu) lastMenu.current = menu;
  const visibleMenu = lastMenu.current;
  const formatting = visibleMenu?.items.some((x) => x[2] === Bold);
  const wide = !quick && side && innerWidth > left + middle + 390;
  const view = quick ? null : noteView();
  const rows = view?.rows ?? [];
  return (
    <main className={quick ? "quick" : ""}>
      {!quick && (
        <>
          <div
            className={drawer && !wide ? "overlay" : "rail"}
            inert={!wide && !drawer}
            style={
              {
                width: wide || drawer ? left : 0,
                "--rail-width": left + "px",
              } as React.CSSProperties
            }
          >
            <Nav
              version={notes.navigation}
              folders={state.folders}
              tags={tags}
              folder={folder}
              lang={prefs.lang}
              trash={trash}
              clock={
                state.folders.some((f) => f.created || f.updated)
                  ? Date.now()
                  : undefined
              }
            />
          </div>
          {wide && divider(true)}
        </>
      )}
      {!quick && (
        <>
          <section
            className="list"
            style={{ width: Math.min(middle, innerWidth - 354) }}
          >
            <header>
              {!wide && (
                <Button
                  title={t("Боковая панель", "Sidebar")}
                  icon={PanelLeft}
                  run={() => {
                    if (innerWidth <= left + middle + 390) {
                      drawer = !drawer;
                      render();
                    } else toggle();
                  }}
                />
              )}
              <div>
                <strong>{label()}</strong>
                <small>
                  {selected.length > 1
                    ? t("Выбрано · ", "Selected · ") + selected.length
                    : rows.length +
                      " " +
                      (prefs.lang === "en"
                        ? rows.length === 1
                          ? "note"
                          : "notes"
                        : new Intl.PluralRules("ru").select(rows.length) ===
                            "one"
                          ? "заметка"
                          : new Intl.PluralRules("ru").select(rows.length) ===
                              "few"
                            ? "заметки"
                            : "заметок")}
                </small>
              </div>
              <Button
                title={
                  trash ? t("Восстановить", "Restore") : t("Удалить", "Delete")
                }
                icon={trash ? RotateCcw : Trash2}
                disabled={!chosen().length}
                run={() => remove(chosen())}
              />
              <Button
                title={t("Создать заметку", "New Note") + " (Ctrl+N)"}
                icon={SquarePen}
                run={create}
              />
            </header>
            <Rows rows={rows} layout={view!.layout} />
          </section>
          {divider(false)}
        </>
      )}
      <section className="workspace">
        <header>
          <Tools />
          {!quick && (
            <div className="search">
              <Search />
              <input
                id="search"
                placeholder={t("Поиск", "Search")}
                value={q}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    step(e.key === "ArrowDown" ? 1 : -1);
                  }
                  if (e.key === "Enter" && active) editor.commands.focus();
                }}
              />
              {q && <Button title="Esc" icon={X} run={() => search("")} />}
            </div>
          )}
        </header>
        {find !== null && (
          <div className="line find">
            <input
              id="find"
              autoFocus
              placeholder={t("Найти в заметке", "Find in note")}
              value={find}
              onChange={(e) => {
                find = e.target.value;
                highlight(find, (index = 0));
                render();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter")
                  highlight(find!, (index += e.shiftKey ? -1 : 1));
              }}
            />
            <Button
              title="Enter"
              icon={ChevronDown}
              run={() => highlight(find!, ++index)}
            />
            <Button
              title="Esc"
              icon={X}
              run={() => {
                find = null;
                highlight(q);
                render();
              }}
            />
          </div>
        )}
        <TextArea />
      </section>
      {visibleMenu && (
        <Presence present={!!menu}>
          <div
            data-state={menu ? "open" : "closed"}
            role="menu"
            className={formatting ? "menu formatting" : "menu"}
            style={{
              left: Math.max(6, Math.min(innerWidth - 258, visibleMenu.x)),
              top: Math.max(
                6,
                Math.min(
                  visibleMenu.y,
                  innerHeight - popupHeight(visibleMenu.items) - 5,
                ),
              ),
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {visibleMenu.items.map(([name, fn, I], i) => (
              <button
                key={name}
                role="menuitem"
                aria-label={name}
                data-danger={I === Trash2}
                title={
                  I && inlineButtons.has(I)
                    ? name +
                      (hotkeyLabel.has(I) ? "  ·  " + hotkeyLabel.get(I) : "")
                    : undefined
                }
                data-format-active={formatting && formatActive(i, I)}
                className={I && inlineButtons.has(I) ? "inline-command" : ""}
                onClick={() => {
                  menu = null;
                  render();
                  fn();
                }}
              >
                {I ? (
                  <I />
                ) : formatting && formatActive(i, I) ? (
                  <Check />
                ) : (
                  <span />
                )}
                {I && inlineButtons.has(I) ? null : name}
                {I && !inlineButtons.has(I) && hotkeyLabel.has(I) && (
                  <kbd aria-hidden="true" data-shortcut={hotkeyLabel.get(I)} />
                )}
              </button>
            ))}
          </div>
        </Presence>
      )}
      <Modal.Root
        open={!!dialog}
        onOpenChange={(open) => {
          if (!open) openDialog("");
        }}
      >
        <Modal.Portal>
          <Modal.Overlay className="shade" />
          <Dialog key={last.current} kind={last.current} />
        </Modal.Portal>
      </Modal.Root>
      <Ask />
      {busy && <div className="busy" />}
      {error && (
        <div className="error">
          {error}
          <button
            onClick={async () => {
              await flush();
              error = "";
              render();
            }}
          >
            {t("Повторить", "Retry")}
          </button>
        </div>
      )}
    </main>
  );
}
async function close(open = false) {
  try {
    while (busy || uploading) await new Promise((r) => setTimeout(r, 35));
    busy = true;
    render();
    await flush();
    await settingsQueue;
    await call("close", open ? active : "");
  } catch (e) {
    void call("cancel");
    fail(e);
  } finally {
    busy = false;
    render();
  }
}
window.addEventListener("native", ((e: CustomEvent) => {
  const d = e.detail;
  if (!quick && d.eventName === "mcpCancel") cancelMcp(d.id);
  if (!quick && d.eventName === "mcp")
    void handleMcp(d, {
      busy: () => busy || !!uploading,
      locked,
      changed: (m, doc) => {
        if (active === m.id) show(m, doc);
        if (q) search(q);
        render();
      },
    });
  if (d.eventName === "flush") void close();
  if (d.eventName === "error") fail(d.message);
  if (d.eventName === "maintenance") {
    state.last = d.last;
    for (const id of d.expired) if (notes.get(id)?.deleted) notes.delete(id);
    selected = selected.filter((x) => notes.has(x));
    if (active && !current()) void onRefresh();
    else if (d.expired.length || dialog === "prefs") render();
  }
  if (d.eventName === "refresh") void onRefresh(d.open);
}) as EventListener);
async function onRefresh(open?: string) {
  while (busy || uploading) await new Promise((r) => setTimeout(r, 50));
  await locked(async () => {
    await refresh();
    if (open) {
      if (dialog) {
        dialog = "";
        menu = null;
      }
      reset();
      await choose(notes.get(open));
    } else if (active && !current()) await choose(list()[0]);
  });
}
window.addEventListener("attachment", ((e: CustomEvent) => {
  file = e.detail;
  openDialog("file");
}) as EventListener);
let resizeFrame = 0;
window.addEventListener("resize", () => {
  if (resizeFrame) return;
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0;
    render();
  });
});
document.addEventListener("mousedown", (e) => {
  if (
    drawer &&
    !dialog &&
    !menu &&
    !(e.target as Element).closest(".overlay,.list header")
  ) {
    drawer = false;
    render();
  }
  if (menu && !(e.target as Element).closest(".menu")) {
    menu = null;
    render();
  }
});
document.addEventListener("keydown", (e) => {
  if (busy) {
    if ((e.target as Element).closest(".tiptap")) e.preventDefault();
    return;
  }
  if (e.isComposing || e.defaultPrevented || dialog || asking()) return;
  if (menu) {
    const choices = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        ".menu[data-state=open] button",
      ),
    );
    const n = choices.indexOf(document.activeElement as HTMLButtonElement);
    if (["ArrowUp", "ArrowDown", "Home", "End", "Tab"].includes(e.key)) {
      e.preventDefault();
      const prev = e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey);
      const i =
        e.key === "Home"
          ? 0
          : e.key === "End" || (prev && n < 0)
            ? choices.length - 1
            : (n + (prev ? -1 : 1) + choices.length) % choices.length;
      choices[i]?.focus();
      return;
    }
    if (e.key === "Escape") {
      menu = null;
      e.preventDefault();
      render();
      return;
    }
  }
  if (e.key === "Escape") {
    if (drawer) drawer = false;
    else if (menu) menu = null;
    else if (find !== null) {
      find = null;
      highlight(q);
    } else if (q) search("");
    else if (quick) void close();
    render();
    return;
  }
  if (dialog || !e.ctrlKey) return;
  if (
    (e.code === "KeyN" || (e.shiftKey && e.code === "Key" + prefs.hot)) &&
    !quick
  ) {
    e.preventDefault();
    if (e.shiftKey) {
      void call("quick");
      return;
    } else void create();
  }
  if (e.code === "KeyF") {
    e.preventDefault();
    if (e.shiftKey && !quick) {
      void filter();
      render();
      requestAnimationFrame(() => document.getElementById("search")?.focus());
    } else if (active) {
      find = "";
      render();
      requestAnimationFrame(() => document.getElementById("find")?.focus());
    }
  }
  if (e.code === "KeyK" && editor?.isFocused && !trash) {
    e.preventDefault();
    link();
  }
});
async function start() {
  if (!quick) {
    const legacy = await call<Record<string, string> | null>("legacy");
    if (legacy) {
      for (const [key, value] of Object.entries(legacy))
        if (localStorage.getItem(key) === null)
          localStorage.setItem(key, value);
      side = localStorage.side !== "false";
      fold = localStorage.fold === "true";
      left = +localStorage.left || 214;
      middle = +localStorage.middle || 298;
    }
  }
  await refresh();
  await recover();
  if (!quick) await call("migrated");
  if (quick) await create();
  else {
    const saved = localStorage.active,
      rows = list();
    await choose(
      notes.has(saved)
        ? (rows.find((x) => x.id === saved) ?? rows[0])
        : rows[0],
    );
  }
  render();
  await call("ready");
}
void start();
