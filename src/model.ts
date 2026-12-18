import {
  Node,
  generateJSON,
  generateHTML,
  type JSONContent as Doc,
} from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import Highlight from "@tiptap/extension-highlight";
import DOMPurify from "dompurify";
export type { Doc };
export type FileInfo = {
  name: string;
  hash: string;
  size: number;
  mime: string;
};
export type Meta = {
  id: string;
  rev: string;
  title: string;
  preview: string;
  created: number;
  updated: number;
  pin: boolean;
  deleted: number;
  tags: string[];
  files: string;
  thumb?: FileInfo;
  tasks: boolean;
  unfinished: boolean;
  v: number;
};
export type Folder = {
  id: string;
  name: string;
  any: boolean;
  tags: string[];
  created: number;
  updated: number;
  files: boolean;
  tasks: boolean;
  pin: boolean;
  unfinished: boolean;
};
export const prefs = {
  lang: "ru",
  theme: "auto",
  size: 15,
  sort: false,
  days: 30,
  hours: 24,
  keep: 7,
  hot: "N",
  tray: false,
  startup: false,
};
export const t = (ru: string, en: string) => (prefs.lang === "en" ? en : ru);
export const uid = () => crypto.randomUUID();
export const day = 86400000;
export const blank = (): Doc => ({
  type: "doc",
  content: [{ type: "heading", attrs: { level: 1 } }],
});
export const matches = (m: Meta, f: Folder) => {
  const checks = [...f.tags.map((tag) => m.tags.includes(tag))];
  for (const k of ["created", "updated"] as const)
    if (f[k]) checks.push(Date.now() - m[k] <= f[k] * day);
  for (const k of ["files", "tasks", "pin", "unfinished"] as const)
    if (f[k]) checks.push(!!m[k]);
  return f.any ? checks.some(Boolean) : checks.every(Boolean);
};
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
const subscribed = listen("native", ({ payload }) =>
  window.dispatchEvent(new CustomEvent("native", { detail: payload })),
);
export async function call<T = void>(
  op: string,
  p: unknown = null,
): Promise<T> {
  let timer = 0;
  const operation = async () => {
    await subscribed;
    if (op === "put" && p instanceof ArrayBuffer) return invoke<T>("put", p);
    if (op === "blob") return invoke<T>("blob", { hash: p });
    return invoke<T>("dispatch", { request: p === null ? { op } : { op, p } });
  };
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(Error("Timeout / Время ожидания истекло (" + op + ")")),
          ["dir", "copy", "restore", "export", "backup"].includes(op)
            ? 600000
            : 60000,
        );
      }),
    ]);
  } catch (e) {
    throw e instanceof Error ? e : Error(String(e));
  } finally {
    clearTimeout(timer);
  }
}
export const isImage = (f: FileInfo) =>
  /^image\/(png|jpeg|gif|webp)$/.test(f.mime);
export async function picture(f: FileInfo) {
  return URL.createObjectURL(
    new Blob([await call<ArrayBuffer>("blob", f.hash)], { type: f.mime }),
  );
}
const Attachment = Node.create({
  name: "attachment",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      name: { default: "" },
      hash: { default: "" },
      size: { default: 0 },
      mime: { default: "" },
    };
  },
  renderHTML({ node }) {
    return ["span", { "data-file": node.attrs.hash }, node.attrs.name];
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement("figure"),
        f = node.attrs as FileInfo;
      let live = true,
        url = "";
      if (isImage(f)) {
        const img = document.createElement("img");
        img.alt = f.name;
        dom.append(img);
        picture(f).then((src) => {
          if (live) img.src = url = src;
          else URL.revokeObjectURL(src);
        });
      } else
        dom.textContent =
          "📎 " + f.name + " · " + Math.ceil(f.size / 1024) + " KB";
      dom.onclick = () => {
        const pos = getPos();
        if (pos != null) {
          editor.commands.setNodeSelection(pos);
          window.dispatchEvent(new CustomEvent("attachment", { detail: f }));
        }
      };
      return {
        dom,
        destroy() {
          live = false;
          if (url) URL.revokeObjectURL(url);
        },
      };
    };
  },
});
export const extensions = [
  StarterKit.configure({
    trailingNode: { notAfter: ["heading"] },
    link: { openOnClick: false, defaultProtocol: "https" },
  }),
  TaskList,
  TaskItem.extend({ draggable: true }).configure({ nested: true }),
  TableKit.configure({ table: { resizable: true } }),
  Highlight,
  Attachment,
];
export function visit(d: Doc, fn: (n: Doc) => void) {
  fn(d);
  d.content?.forEach((c) => visit(c, fn));
}
export const tagRE = /(^|[^\p{L}\p{N}_])#([\p{L}\p{N}_-]+)/gu;
// Match across adjacent text nodes so inline formatting never splits a tag.
export function replaceTag(doc: Doc, tag: string, name: string) {
  visit(doc, (node) => {
    if (!node.content?.some((n) => n.text)) return;
    const text = node.content.map((n) => n.text ?? "\n").join("");
    const edits = [...text.matchAll(tagRE)].filter(
      (m) => m[2].toLowerCase() === tag,
    );
    if (!edits.length) return;
    let offset = 0;
    for (const n of node.content) {
      const begin = offset;
      offset += n.text?.length ?? 1;
      if (!n.text) continue;
      for (const m of edits.slice().reverse()) {
        const start = m.index! + m[1].length,
          end = start + 1 + m[2].length;
        if (end <= begin || start >= offset) continue;
        n.text =
          n.text.slice(0, Math.max(0, start - begin)) +
          (start >= begin && name ? "#" + name : "") +
          n.text.slice(end - begin);
      }
    }
    node.content = node.content.filter((n) => n.type !== "text" || n.text);
  });
}
export function describe(doc: Doc, old?: Meta) {
  const text: string[] = [],
    files: FileInfo[] = [];
  let tasks = false,
    unfinished = false;
  visit(doc, (n) => {
    if (["paragraph", "heading", "hardBreak", "codeBlock"].includes(n.type!))
      text.push("\n");
    if (n.text) text.push(n.text);
    if (n.type === "attachment") files.push(n.attrs as FileInfo);
    if (n.type === "taskItem") {
      tasks = true;
      if (!n.attrs?.checked) unfinished = true;
    }
  });
  const body = text.join("").trim(),
    first = body.indexOf("\n"),
    now = Date.now();
  const m: Meta = {
    v: 1,
    id: old?.id ?? uid(),
    rev: uid(),
    created: old?.created ?? now,
    updated: now,
    pin: old?.pin ?? false,
    deleted: old?.deleted ?? 0,
    title: (first < 0 ? body : body.slice(0, first)).slice(0, 160),
    preview:
      first < 0
        ? ""
        : body
            .slice(first + 1, first + 220)
            .trim()
            .replace(/\s+/g, " "),
    files: files.map((f) => f.name).join(" "),
    thumb: files.find(isImage),
    tasks,
    unfinished,
    tags: [
      ...new Set(
        body.includes("#")
          ? Array.from(body.matchAll(tagRE), (x) => x[2].toLowerCase())
          : [],
      ),
    ],
  };
  return { m, doc, body, baseRev: old?.rev ?? "", checkpoint: false };
}
type Update = ReturnType<typeof describe>;
// A single source of invalidation for editor, import, MCP and native refresh.
class NoteMap extends Map<string, Meta> {
  version = 0;
  navigation = 0;
  lastId = "";
  override set(id: string, m: Meta) {
    const old = this.get(id);
    this.version++;
    this.lastId = id;
    if (
      !old ||
      old.deleted !== m.deleted ||
      old.tasks !== m.tasks ||
      old.unfinished !== m.unfinished ||
      old.pin !== m.pin ||
      !!old.files !== !!m.files ||
      old.tags.length !== m.tags.length ||
      old.tags.some((x, i) => x !== m.tags[i])
    )
      this.navigation++;
    return super.set(id, m);
  }
  override delete(id: string) {
    this.version++;
    this.navigation++;
    this.lastId = "";
    return super.delete(id);
  }
  override clear() {
    this.version++;
    this.navigation++;
    this.lastId = "";
    super.clear();
  }
}
export const notes = new NoteMap();
export let quickTags: string[] = [];
export const state = { root: "", dir: "", last: 0, folders: [] as Folder[] };
export async function refresh() {
  if (quick) {
    const data = await call<{ prefs: typeof prefs; tags: string[] }>("init");
    Object.assign(prefs, data.prefs);
    quickTags = data.tags;
    return;
  }
  const d = await call<{
    notes: string[];
    prefs: typeof prefs;
    folders: string;
    root: string;
    dir: string;
    last: number;
  }>("init");
  Object.assign(prefs, d.prefs);
  Object.assign(state, {
    root: d.root,
    dir: d.dir,
    last: d.last,
    folders: d.folders === "{}" ? [] : JSON.parse(d.folders),
  });
  notes.clear();
  for (const s of d.notes) {
    const m = JSON.parse(s);
    notes.set(m.id, m);
  }
  for (const j of drafts.values()) notes.set(j.m.id, j.m);
}
export const quick = location.search === "?quick";
const drafts = new Map<string, Update>();
const prefix = "draft:";
export async function recover() {
  if (quick) return;
  for (const key of Object.keys(localStorage).filter((k) =>
    k.startsWith(prefix),
  )) {
    const j: Update = JSON.parse(localStorage[key]),
      old = notes.get(j.m.id);
    if (old?.rev !== j.m.rev) {
      if ((old?.rev ?? "") !== j.baseRev) {
        j.m.id = uid();
        j.baseRev = "";
        j.m.deleted = 0;
      }
      await call("save", [j]);
      notes.set(j.m.id, j.m);
    }
    localStorage.removeItem(key);
  }
}
let timer = 0,
  running: Promise<void> | undefined;
export function stage(j: Update) {
  const id = j.m.id,
    previous = drafts.get(id);
  if (previous) j.baseRev = previous.baseRev;
  drafts.set(id, j);
  notes.set(id, j.m);
  clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 280);
  try {
    localStorage.setItem(prefix + id, JSON.stringify(j));
  } catch {
    void flush();
  }
}
export async function flush(): Promise<void> {
  clearTimeout(timer);
  if (running) {
    await running;
    return flush();
  }
  if (!drafts.size) return;
  const batch = [...drafts.values()];
  running = call("save", batch)
    .then(() => {
      for (const j of batch) {
        const id = j.m.id,
          current = drafts.get(id)!;
        if (current === j) {
          drafts.delete(id);
          localStorage.removeItem(prefix + id);
        } else {
          current.baseRev = j.m.rev;
          try {
            localStorage.setItem(prefix + id, JSON.stringify(current));
          } catch {
            localStorage.removeItem(prefix + id);
          }
        }
      }
    })
    .finally(() => (running = undefined));
  await running;
  if (drafts.size) await flush();
}
export async function read(id: string): Promise<Doc> {
  return drafts.get(id)?.doc ?? JSON.parse(await call<string>("get", id));
}
export async function updateMany(
  items: Meta[],
  change: (m: Meta, d: Doc) => void,
  folders?: Folder[],
) {
  await flush();
  const batch: Update[] = [];
  for (const item of items) {
    const m = { ...item },
      doc = await read(m.id);
    change(m, doc);
    const j = describe(doc, m);
    j.checkpoint = true;
    j.m.updated = m.updated;
    batch.push(j);
  }
  if (folders) await call("retag", { batch, folders });
  else await call("save", batch);
  batch.forEach((j) => notes.set(j.m.id, j.m));
}
export const clean = (html: string) =>
  DOMPurify.sanitize(html, {
    FORBID_TAGS: [
      "img",
      "svg",
      "video",
      "audio",
      "iframe",
      "form",
      "style",
      "math",
    ],
    FORBID_ATTR: ["style", "id", "name"],
  });
function fromMarkdown(html: string) {
  const el = document.createElement("div");
  el.innerHTML = clean(html);
  for (const box of el.querySelectorAll<HTMLInputElement>(
    "li > input[type=checkbox],li > p:first-child > input[type=checkbox]",
  )) {
    const item = box.closest("li")!;
    item.dataset.type = "taskItem";
    item.dataset.checked = String(box.checked);
    item.parentElement!.dataset.type = "taskList";
    box.remove();
  }
  return generateJSON(el.innerHTML, extensions);
}
export async function importFiles(files: File[]) {
  const batch: Update[] = [];
  const markdown = files.some((f) => !/\.txt$/i.test(f.name))
    ? await import("marked")
    : null;
  for (const f of files) {
    const s = await f.text();
    const d: Doc = /\.txt$/i.test(f.name)
      ? {
          type: "doc",
          content: s.split(/\r?\n/).map((line) => ({
            type: "paragraph",
            content: line ? [{ type: "text", text: line }] : [],
          })),
        }
      : fromMarkdown(await markdown!.marked(s));
    batch.push(describe(d));
  }
  if (batch.length) await call("save", batch);
  batch.forEach((j) => notes.set(j.m.id, j.m));
  return batch[0]?.m;
}
export async function exportFiles(items: Meta[]) {
  await flush();
  const [{ default: Turndown }, { gfm }] = await Promise.all([
    import("turndown"),
    // @ts-expect-error plugin has no type declarations
    import("turndown-plugin-gfm"),
  ]);
  const service = new Turndown({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
  });
  service.use(gfm);
  service.addRule("check", {
    filter: (node) =>
      node.nodeName === "LI" && node.hasAttribute("data-checked"),
    replacement: (content, node) =>
      "- [" +
      ((node as HTMLElement).dataset.checked === "true" ? "x" : " ") +
      "] " +
      content.trim().replace(/\n/g, "\n  ") +
      "\n",
  });
  const output = [];
  for (const m of items) {
    const files: FileInfo[] = [];
    const el = document.createElement("div");
    el.innerHTML = generateHTML(await read(m.id), extensions);
    el.querySelectorAll<HTMLElement>("[data-file]").forEach((n) => {
      const hash = n.dataset.file!,
        name = hash + "-" + n.textContent;
      files.push({ hash, name, mime: "", size: 0 });
      const a = document.createElement("a");
      a.href = encodeURIComponent(name);
      a.textContent = n.textContent;
      const p = document.createElement("p");
      p.append(a);
      n.replaceWith(p);
    });
    el.querySelectorAll("li[data-checked]").forEach((n) => {
      n.querySelector("label")?.remove();
    });
    output.push({
      name:
        m.id.slice(0, 8) +
        "-" +
        (m.title || "Listven")
          .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
          .slice(0, 70),
      text:
        "<!-- " +
        JSON.stringify({
          id: m.id,
          created: m.created,
          updated: m.updated,
          pin: m.pin,
        }) +
        " -->\n" +
        service.turndown(el),
      files,
    });
  }
  await call("export", output);
}
