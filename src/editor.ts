import { ask } from "./Ask";
import { Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  extensions,
  call,
  clean,
  tagRE,
  notes,
  prefs,
  t,
  describe,
  stage,
  type Doc,
  type FileInfo,
} from "./model";
export let editor: Editor;
export let suggestion = "";
export let uploading = 0;
let query = "",
  currentMatch = 0;
export function highlight(value: string, index = 0) {
  query = value;
  if (!editor || editor.isDestroyed) return;
  currentMatch = index;
  editor.view.dispatch(editor.state.tr.setMeta("highlight", true));
  editor.view.dom
    .querySelector(".hit.current")
    ?.scrollIntoView({ block: "center" });
}
function decorations(e: Editor) {
  const plugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
    state: {
      init: () => DecorationSet.empty,
      apply(tr, prev) {
        if (!tr.docChanged && !tr.getMeta("highlight")) return prev;
        const all: Decoration[] = [];
        const hits: { from: number; to: number }[] = [];
        const words = [
          ...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []),
        ].slice(0, 32);
        tr.doc.descendants((node, pos) => {
          if (!node.text) return;
          for (const match of node.text.matchAll(tagRE))
            all.push(
              Decoration.inline(
                pos + match.index! + match[1].length,
                pos + match.index! + match[0].length,
                { class: "tag" },
              ),
            );
          const text = node.text.toLowerCase();
          for (const word of words)
            for (
              let i = text.indexOf(word);
              i >= 0;
              i = text.indexOf(word, i + word.length)
            )
              hits.push({ from: pos + i, to: pos + i + word.length });
        });
        hits.sort((a, b) => a.from - b.from);
        const selected =
          ((currentMatch % hits.length) + hits.length) % hits.length;
        hits.forEach(({ from, to }, i) =>
          all.push(
            Decoration.inline(from, to, {
              class: i === selected ? "hit current" : "hit",
            }),
          ),
        );
        return DecorationSet.create(tr.doc, all);
      },
    },
    props: {
      decorations(state) {
        return plugin.getState(state);
      },
    },
    appendTransaction(transactions, _old, state) {
      if (
        !prefs.sort ||
        !transactions.some((x) => x.docChanged) ||
        transactions.some((x) => x.getMeta("sorted"))
      )
        return;
      const tr = state.tr;
      state.doc.descendants((node, pos) => {
        if (node.type.name !== "taskList") return;
        const children = Array.from({ length: node.childCount }, (_, i) =>
          node.child(i),
        );
        const sorted = children
          .slice()
          .sort((a, b) => Number(a.attrs.checked) - Number(b.attrs.checked));
        if (sorted.some((x, i) => x !== children[i])) {
          tr.replaceWith(pos + 1, pos + node.nodeSize - 1, sorted);
          return false;
        }
      });
      if (tr.docChanged) return tr.setMeta("sorted", true);
    },
  });
  e.registerPlugin(plugin);
}
function complete() {
  const p = editor.state.selection.$from;
  const prefix = p.parent
    .textBetween(0, p.parentOffset)
    .match(/(?:^|\s)#([\p{L}\p{N}_-]+)$/u)?.[1];
  suggestion = prefix
    ? ([...notes.values()]
        .flatMap((m) => m.tags)
        .find(
          (x) =>
            x.startsWith(prefix.toLowerCase()) && x !== prefix.toLowerCase(),
        )
        ?.slice(prefix.length) ?? "")
    : "";
}
export async function link() {
  const target = editor;
  const before = target.getAttributes("link").href;
  const url = await ask({
    title: t("Ссылка", "Link"),
    accept: t("Готово", "Done"),
    initial: before || "https://",
    detail: before
      ? t(
          "Очистите адрес, чтобы убрать ссылку.",
          "Clear the address to remove the link.",
        )
      : t("Введите адрес HTTP или HTTPS.", "Enter an HTTP or HTTPS address."),
    validate: (v) =>
      !v ? !!before : /^https?:\/\/\S+$/i.test(v) && URL.canParse(v),
  });
  if (url === null || target !== editor || target.isDestroyed) return;
  const c = editor.chain().focus().extendMarkRange("link");
  if (!url) c.unsetLink().run();
  else if (/^https?:\/\/\S+$/i.test(url)) {
    if (editor.state.selection.empty && !editor.isActive("link"))
      c.insertContent({
        type: "text",
        text: url,
        marks: [{ type: "link", attrs: { href: url } }],
      }).run();
    else c.setLink({ href: url }).run();
  }
}
export function mount(
  id: string,
  doc: Doc,
  render: () => void,
  focus: boolean,
) {
  editor?.destroy();
  suggestion = "";
  editor = new Editor({
    extensions,
    content: doc,
    editable: !notes.get(id)?.deleted,
    enableContentCheck: true,
    onContentError: ({ error }) => {
      throw error;
    },
    editorProps: {
      transformPastedHTML: clean,
      handleClick(_v, _p, event) {
        const a = (event.target as Element).closest("a");
        if (a) {
          event.preventDefault();
          void call("link", a.href);
          return true;
        }
        return false;
      },
      handleKeyDown(_v, e) {
        if (e.key === "Tab" && suggestion && !e.shiftKey) {
          editor.commands.insertContent(suggestion + " ");
          return true;
        }
        return false;
      },
      handlePaste(_v, event) {
        if (!editor.isEditable) return true;
        const data = event.clipboardData;
        if (data?.files.length) {
          void attach([...data.files]);
          return true;
        }
        const s = data?.getData("text/plain");
        if (
          s?.includes("\t") &&
          !data?.getData("text/html") &&
          !editor.isActive("codeBlock")
        ) {
          const rows = s
            .trimEnd()
            .split(/\r?\n/)
            .map((x) => x.split("\t"));
          const width = Math.max(...rows.map((r) => r.length));
          return editor.commands.insertContent({
            type: "table",
            content: rows.map((r) => ({
              type: "tableRow",
              content: Array.from({ length: width }, (_, i) => ({
                type: "tableCell",
                content: [
                  {
                    type: "paragraph",
                    content: r[i] ? [{ type: "text", text: r[i] }] : [],
                  },
                ],
              })),
            })),
          });
        }
        return false;
      },
      handleDrop(view, event) {
        if (event.dataTransfer?.files.length) {
          const at = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          });
          if (at) editor.commands.setTextSelection(at.pos);
          void attach([...event.dataTransfer.files]);
          return true;
        }
        return !!event.dataTransfer?.types.includes("application/listven");
      },
    },
    onUpdate({ editor: e }) {
      if (!e.isEditable) return;
      stage(describe(e.getJSON(), notes.get(id)!));
      complete();
      render();
    },
    onSelectionUpdate({ transaction }) {
      if (suggestion && !transaction.docChanged) {
        suggestion = "";
        render();
      }
    },
  });
  const mounted = editor;
  decorations(editor);
  if (focus)
    requestAnimationFrame(() => {
      if (!editor.isDestroyed && editor === mounted)
        editor.commands.focus("start");
    });
}
export async function attach(files: File[]) {
  const e = editor;
  if (!e?.isEditable) return;
  uploading++;
  try {
    const blocks = [];
    for (const file of files) {
      const data = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onerror = () => reject(r.error);
        r.onload = () => resolve(String(r.result).split(",")[1]);
        r.readAsDataURL(file);
      });
      const attrs: FileInfo = {
        hash: await call<string>("put", data),
        name: file.name,
        size: file.size,
        mime: file.type,
      };
      blocks.push({ type: "attachment", attrs });
    }
    if (e.isDestroyed) throw Error(t("Повторите вставку", "Retry attachment"));
    if (blocks.length)
      e.chain()
        .focus()
        .insertContent([...blocks, { type: "paragraph" }])
        .run();
  } finally {
    uploading--;
  }
}
