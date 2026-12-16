import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
export async function inspectMcp(p) {
  const at = (s) => p.locator(s);
  const click = (s) => at(s).first().click();
  const settings = async () => {
    await click("footer button:last-child");
    await click(".segments button:nth-child(2)");
    await at("[data-access=enabled]").waitFor();
    await wait(300);
  };
  const toggle = async (k) => {
    const f = at("[data-access=" + k + "]");
    await f.click();
    await wait(170);
    const err = await at(".mcp [role=alert]")
      .textContent({ timeout: 150 })
      .catch(() => "");
    assert.ok(!err, err);
  };
  await settings();
  if (process.env.MCP_TEST === "restart") {
    assert.ok(await at("[data-access=read]").isChecked());
    const { check } = await import("./mcp-sdk.mjs");
    const c = await p.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("dispatch", {
        request: { op: "mcpCredentials" },
      }),
    );
    await check(c.command, c.env);
    console.log("PASS MCP after Listven restart");
    return;
  }
  assert.equal(await at("[data-access=enabled]").isChecked(), false);
  await toggle("enabled");
  await at("[data-access=read]").waitFor();
  const config = () =>
    p.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("dispatch", {
        request: { op: "mcpCredentials" },
      }),
    );
  const { command, env } = await config();
  const client = spawn(command, [], {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const lines = createInterface({ input: client.stdout })[
    Symbol.asyncIterator
  ]();
  let seq = 0;
  const send = (method, params = {}, id) =>
    client.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method, params, id }) + "\n",
    );
  const rpc = async (method, params = {}) => {
    const id = ++seq;
    send(method, params, id);
    const line = await Promise.race([
      lines.next(),
      wait(8000).then(() => {
        throw Error("Timeout " + method);
      }),
    ]);
    assert.ok(!line.done);
    const msg = JSON.parse(line.value);
    assert.equal(msg.id, id);
    return msg;
  };
  const call = async (name, args = {}) =>
    (await rpc("tools/call", { name, arguments: args })).result;
  const ok = async (name, args) => {
    const r = await call(name, args);
    assert.equal(r.isError, false, name + " " + r.content[0].text);
    return r.structuredContent;
  };
  try {
    assert.equal(
      (
        await rpc("server/discover", {
          _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" },
        })
      ).result.resultType,
      "complete",
    );
    assert.equal(
      (
        await rpc("initialize", {
          protocolVersion: "2025-11-25",
          clientInfo: { name: "test", version: "1" },
          capabilities: {},
        })
      ).result.protocolVersion,
      "2025-11-25",
    );
    send("notifications/initialized");
    assert.equal((await rpc("tools/list")).result.tools.length, 6);
    assert.equal(
      (await rpc("tools/call", { name: "delete_note" })).error.code,
      -32602,
    );
    const denied = await call("list_notes");
    assert.match(denied.content[0].text, /Permission denied/);
    for (const k of ["read", "search", "create", "edit"]) await toggle(k);
    await p.screenshot({ path: ".tools/mcp-settings.png" });
    // Exercise both config buttons without putting a test key on the system clipboard.
    await p.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            window.copied = text;
          },
        },
      }),
    );
    await click(".mcp .line button:first-child");
    await p.waitForFunction(() => window.copied?.startsWith("["));
    assert.ok(
      await p.evaluate(() =>
        window.copied.includes("[mcp_servers.listven.env]"),
      ),
    );
    await click(".mcp .line button:last-child");
    await p.waitForFunction(() => window.copied?.startsWith("{"));
    assert.ok(
      await p.evaluate(
        () =>
          !!JSON.parse(window.copied).mcpServers.listven.env.LISTVEN_MCP_KEY,
      ),
    );
    await click(".prefs header button");
    await wait(300);
    assert.equal((await ok("list_notes")).notes.length, 0);
    const note = await ok("create_note", {
      title: "План поездки",
      text: "Карта #лето\nТермос",
    });
    await at(".row").first().click();
    await wait(250);
    assert.equal(
      (await ok("search_notes", { query: "ПОЕЗД" })).notes[0].id,
      note.id,
    );
    assert.equal((await ok("read_note", { id: note.id })).tags[0], "лето");
    const a = { ...note, text: "Билеты" };
    let reply = call("append_note", a);
    await click(".mcp-preview button:first-child");
    assert.equal((await reply).isError, true);
    await wait(260);
    assert.equal(
      (await ok("read_note", { id: note.id })).revision,
      note.revision,
    );
    reply = call("append_note", a);
    await at(".mcp-preview").waitFor();
    await wait(240);
    await p.screenshot({ path: ".tools/mcp-preview.png" });
    await click(".mcp-preview button.primary");
    const next = (await reply).structuredContent;
    assert.ok(next);
    await at(".tiptap").getByText("Билеты", { exact: true }).waitFor();
    await wait(250);
    assert.match((await call("append_note", a)).content[0].text, /Revision/);
    reply = call("replace_text", { ...next, old: "Термос", new: "Вода" });
    await click(".mcp-preview button.primary");
    const updated = (await reply).structuredContent;
    assert.ok(updated);
    await at(".tiptap").getByText("Вода", { exact: true }).waitFor();
    await wait(300);
    const data = await ok("read_note", { id: updated.id });
    assert.match(data.text, /Вода\nБилеты/);
    assert.equal(
      (
        await p.evaluate(
          (id) =>
            window.__TAURI_INTERNALS__.invoke("dispatch", {
              request: { op: "history", p: id },
            }),
          note.id,
        )
      ).length,
      2,
    );
    send(
      "tools/call",
      { name: "append_note", arguments: { ...updated, text: "Отменить" } },
      ++seq,
    );
    await at(".mcp-preview").waitFor();
    send("notifications/cancelled", { requestId: seq });
    await at(".mcp-preview").waitFor({ state: "hidden" });
    assert.equal(
      (await ok("read_note", { id: note.id })).revision,
      updated.revision,
    );
    if (process.env.MCP_SDK) {
      const { check } = await import("./mcp-sdk.mjs");
      await check(command, env);
    }

    await at(".row").first().click({ button: "right" });
    await p.getByRole("menuitem", { name: "Удалить", exact: true }).click();
    await at(".row").first().waitFor({ state: "hidden" });
    assert.equal((await ok("list_notes")).notes.length, 0);
    assert.equal(
      (await ok("search_notes", { query: "поезд" })).notes.length,
      0,
    );
    assert.equal((await call("read_note", { id: note.id })).isError, true);
    assert.equal(
      (await call("append_note", { ...updated, text: "Не записывать" }))
        .isError,
      true,
    );
    const long = await ok("create_note", {
      title: "Длинная",
      text: "A".repeat(32000) + "Конец",
    });
    const first = await ok("read_note", { id: long.id });
    assert.equal(first.nextOffset, 32000);
    assert.match(
      (await ok("read_note", { id: long.id, offset: first.nextOffset })).text,
      /Конец$/,
    );
    assert.equal(
      (await call("replace_text", { ...long, old: "A", new: "B" })).isError,
      true,
    );
    await settings();
    await toggle("read");
    assert.equal((await call("read_note", { id: long.id })).isError, true);
    assert.equal(
      (await call("append_note", { ...long, text: "Нет" })).isError,
      true,
    );
    await toggle("enabled");
    await click(".ask button.danger");
    await wait(300);
    assert.equal((await call("list_notes")).isError, true);
    await toggle("enabled");
    await toggle("read");
    assert.equal((await call("list_notes")).isError, true);
    assert.equal(await at(".error").count(), 0);
    console.log(
      "PASS MCP stdio, permissions, search, read, create, append, replace, UI, history, conflict, cancel and revocation",
    );
  } finally {
    client.kill();
  }
}
