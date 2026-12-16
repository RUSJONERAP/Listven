import { Client } from "../.tools/mcp-check/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../.tools/mcp-check/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";
import assert from "node:assert/strict";
export async function check(command, env) {
  const client = new Client({ name: "sdk", version: "1.0" });
  await client.connect(new StdioClientTransport({ command, env }));
  try {
    assert.equal((await client.listTools()).tools.length, 6);
    const r = await client.callTool({ name: "list_notes", arguments: {} });
    assert.equal(r.structuredContent.notes.length, 1);
    console.log("PASS independent MCP SDK");
  } finally {
    await client.close();
  }
}
