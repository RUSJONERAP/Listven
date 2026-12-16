import { ask, asking, cancelQuestion } from "./Ask";
import {
  call,
  describe,
  flush,
  notes,
  read,
  t,
  visit,
  type Doc,
  type Meta,
} from "./model";

type Tool =
  | {
      name: "list_notes" | "search_notes";
      arguments: { query?: string; offset: number; limit: number };
    }
  | { name: "read_note"; arguments: { id: string; offset: number } }
  | { name: "create_note"; arguments: { title: string; text: string } }
  | {
      name: "append_note";
      arguments: { id: string; revision: string; text: string };
    }
  | {
      name: "replace_text";
      arguments: { id: string; revision: string; old: string; new: string };
    };
type Host = {
  busy: () => boolean;
  locked: (fn: () => Promise<void>) => Promise<void>;
  changed: (m: Meta, doc: Doc) => void;
};
function paragraphs(text: string): Doc[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => ({
      type: "paragraph",
      content: line ? [{ type: "text", text: line }] : [],
    }));
}
function textOf(doc: Doc) {
  let parts: string[] = [];
  function walk(d: Doc) {
    if (d.type === "taskItem") parts.push(d.attrs?.checked ? "[x] " : "[ ] ");
    if (d.type === "listItem") parts.push("• ");
    if (d.text) parts.push(d.text);
    d.content?.forEach(walk);
    if (
      ["heading", "paragraph", "codeBlock", "hardBreak", "tableRow"].includes(
        d.type!,
      )
    )
      parts.push("\n");
  }
  walk(doc);
  return parts.join("").replace(/\n$/, "");
}
function current(id: string, revision?: string) {
  const m = notes.get(id);
  if (!m || m.deleted) throw Error("Note unavailable");
  if (revision && m.rev !== revision)
    throw Error("Revision changed. Read the note again.");
  return m;
}
function replaceOne(doc: Doc, old: string, next: string) {
  let found = 0;
  visit(doc, (n) => {
    if (!n.text) return;
    const i = n.text.indexOf(old);
    if (i === -1) return;
    found += n.text.indexOf(old, i + 1) === -1 ? 1 : 2;
    n.text = n.text.slice(0, i) + next + n.text.slice(i + old.length);
  });
  if (found !== 1)
    throw Error("Select a unique match within one formatted text run");
}
async function query(
  tool: Extract<Tool, { name: "list_notes" | "search_notes" | "read_note" }>,
) {
  await flush();
  if (tool.name === "read_note") {
    const { id, offset } = tool.arguments;
    const m = current(id);
    const body = Array.from(textOf(await read(id)));
    current(id, m.rev);
    return {
      id,
      title: m.title,
      revision: m.rev,
      updated: m.updated,
      tags: m.tags
        .slice(0, 100)
        .map((tag) => Array.from(tag).slice(0, 128).join("")),
      text: body.slice(offset, offset + 32000).join(""),
      nextOffset: offset + 32000 < body.length ? offset + 32000 : null,
    };
  }
  const { offset, limit } = tool.arguments;
  const matches =
    tool.name === "search_notes"
      ? (await call<string[]>("search", tool.arguments.query)).map((id) =>
          notes.get(id),
        )
      : [...notes.values()].sort(
          (a, b) => b.updated - a.updated || a.id.localeCompare(b.id),
        );
  const visible = matches.filter((m): m is Meta => !!m && !m.deleted);
  return {
    notes: visible.slice(offset, offset + limit).map((m) => ({
      id: m.id,
      title: m.title,
      updated: m.updated,
      revision: m.rev,
      pinned: m.pin,
    })),
    nextOffset: offset + limit < visible.length ? offset + limit : null,
  };
}
let pending = "";
const activeRequests = new Set<string>();
export function cancelMcp(id: string) {
  activeRequests.delete(id);
  if (pending === id) {
    pending = "";
    cancelQuestion(id);
  }
}
export async function handleMcp(
  { id, tool }: { id: string; tool: Tool },
  host: Host,
) {
  activeRequests.add(id);
  // The pipe reply may arrive a frame before Tauri resolves the preceding save.
  for (let i = 0; i < 30 && (pending || host.busy()); i++)
    await new Promise((resolve) => setTimeout(resolve, 16));
  const finish = (payload: object) => call("mcpFinish", { id, ...payload });
  try {
    if (!activeRequests.has(id)) return;
    if (host.busy() || pending || asking()) throw Error("Listven busy");
    if (
      tool.name === "list_notes" ||
      tool.name === "search_notes" ||
      tool.name === "read_note"
    ) {
      await finish({ result: await query(tool) });
      return;
    }
    if (
      tool.name !== "append_note" &&
      tool.name !== "replace_text" &&
      tool.name !== "create_note"
    )
      throw Error("Invalid operation");
    pending = id;
    let doc: Doc;
    if (tool.name === "create_note") {
      const { title, text } = tool.arguments;
      doc = {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: title }],
          },
          ...(text ? paragraphs(text) : []),
        ],
      };
    } else {
      const { id: noteId, revision } = tool.arguments;
      const m = current(noteId, revision);
      await flush();
      doc = structuredClone(await read(noteId));
      current(noteId, revision);
      if (pending !== id || host.busy()) throw Error("Cancelled");
      let preview;
      if (tool.name === "append_note") {
        (doc.content ??= []).push(...paragraphs(tool.arguments.text));
        preview = t("Добавить в конец", "Append") + "\n" + tool.arguments.text;
      } else {
        replaceOne(doc, tool.arguments.old, tool.arguments.new);
        preview =
          t("Было", "Before") +
          "\n" +
          tool.arguments.old +
          "\n\n" +
          t("Станет", "After") +
          "\n" +
          tool.arguments.new;
      }
      if (
        (await ask({
          requestId: id,
          title: t("MCP · Изменить заметку?", "MCP · Edit note?"),
          detail: "«" + m.title + "»\n\n" + preview,
          accept: t("Применить", "Apply"),
        })) === null
      )
        throw Error("Declined");
    }
    if (pending !== id || host.busy()) throw Error("Cancelled");
    await host.locked(async () => {
      if (pending !== id) throw Error("Cancelled");
      const m =
        tool.name === "create_note"
          ? undefined
          : current(tool.arguments.id, tool.arguments.revision);
      const draft = describe(doc, m);
      draft.checkpoint = true;
      await finish({ draft });
      notes.set(draft.m.id, draft.m);
      host.changed(draft.m, doc);
    });
  } catch (e) {
    const message =
      e instanceof Error &&
      /^(Note unavailable|Revision changed|Select a unique|Declined|Cancelled|Listven busy)/.test(
        e.message,
      )
        ? e.message
        : "Listven could not complete the request";
    await finish({ error: message }).catch(() => {});
  } finally {
    activeRequests.delete(id);
    if (pending === id) pending = "";
  }
}
