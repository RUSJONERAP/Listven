import { setTimeout as wait } from "node:timers/promises";

// Separate diagnostic run. No forced collection in timed or memory samples.
export async function profileEditor(p, log, edit) {
  await p.evaluate(() => {
    const e = document.querySelector(".tiptap").editor;
    const read = e.getJSON.bind(e),
      encode = JSON.stringify,
      store = Storage.prototype.setItem;
    let last;
    const spans = (window.drafts = []);
    e.getJSON = function () {
      const begin = performance.now(),
        doc = read();
      last = { doc, begin, read: performance.now() };
      return doc;
    };
    JSON.stringify = function (x, ...args) {
      if (!last || x?.doc !== last.doc) return encode(x, ...args);
      const start = performance.now(),
        v = encode(x, ...args);
      last.describe = start - last.read;
      last.stringify = performance.now() - start;
      return v;
    };
    Storage.prototype.setItem = function (k, v) {
      const t = performance.now();
      store.call(this, k, v);
      if (last && k.startsWith("draft:")) {
        spans.push({
          getJSON: last.read - last.begin,
          derive: last.describe,
          serialize: last.stringify,
          storage: performance.now() - t,
        });
        last = null;
      }
    };
  });
  await edit("diagnosticInput");
  await wait(600);
  for (const row of await p.evaluate(() => window.drafts))
    for (const [k, v] of Object.entries(row)) if (Number.isFinite(v)) log(k, v);
}
export async function storageProbe(p, invoke, log, n) {
  const meta = (await invoke("init")).notes;
  const id = JSON.parse(meta[0]).id;
  for (let i = 0; i < 8; i++) {
    const start = performance.now();
    await invoke("get", id);
    log("get", performance.now() - start);
  }
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    const backup = invoke("backup");
    await wait(5);
    const t = performance.now();
    await invoke("get", id);
    log("getDuringBackup", performance.now() - t);
    await backup;
    log("backup", performance.now() - start);
  }
  const plan = await p.evaluate(
    () => document.querySelectorAll(".rows .row").length,
  );
  log("mountedRows", plan);
}

// Production React exposes commit notifications to the DevTools hook. Count
// new host props, not DOM mutations. Use a separate reload outside timed runs.
export async function profileCommits(page, log) {
  await page.addInitScript(() => {
    window.counts = null;
    // A memoized subtree can reuse its fiber including an old alternate.
    // Track props by committed DOM identity across consecutive commits.
    const previous = new WeakMap();
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      inject() {
        return 1;
      },
      onCommitFiberUnmount() {},
      onCommitFiberRoot(_id, root) {
        const c = window.counts;
        if (c) c.commits++;
        function visit(f) {
          if (!f) return;
          if (typeof f.type === "string" && f.stateNode) {
            const changed = previous.get(f.stateNode) !== f.memoizedProps;
            previous.set(f.stateNode, f.memoizedProps);
            if (c && changed) {
              if (f.type === "aside") c.sidebar++;
              if (f.type === "article") c.editor++;
              if (f.type === "div" && f.memoizedProps?.className === "rows")
                c.rows++;
            }
          }
          visit(f.child);
          visit(f.sibling);
        }
        visit(root.current);
      },
    };
  });
  await page.reload();
  await page.locator(".tiptap").focus();
  await page.keyboard.press("Control+End");
  // End the fixture's last hashtag so the 20 keystrokes are plain text.
  await page.keyboard.insertText(" ");
  await wait(500);
  await page.evaluate(() => {
    window.counts = { commits: 0, sidebar: 0, editor: 0, rows: 0 };
  });
  for (let i = 0; i < 20; i++) {
    await page.keyboard.insertText("а");
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
  }
  const counts = await page.evaluate(() => window.counts);
  if (!counts.commits) throw Error("DevTools hook unavailable");
  for (const [k, v] of Object.entries(counts)) log("react." + k, v);
}
