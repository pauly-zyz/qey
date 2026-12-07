import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";

describe("qey mcp server", () => {
  it("lists and calls the version tool", async () => {
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createServer();
    const client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverT), client.connect(clientT)]);

    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toContain("qey_version");

    const res = await client.callTool({ name: "qey_version", arguments: {} });
    expect(JSON.stringify(res.content)).toContain("sdk");
    await client.close();
  });
});
