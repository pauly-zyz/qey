/**
 * Example: a scripted agent that talks to the QKEY MCP server over stdio.
 *
 *   QKEY_KEY_FILE=... QKEY_PASSPHRASE_FILE=... QKEY_RPC_URL=... QKEY_CHAIN_ID=99801 \
 *   QKEY_RELAYER_URL=... npx tsx packages/mcp/examples/agent-script.ts 0xRecipient 0.01
 *
 * The child process inherits the QKEY_* variables; the script itself never reads the secrets.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const [to, amount = "0.01"] = process.argv.slice(2);
if (!to) throw new Error("usage: agent-script.ts <recipient> [amount]");

const transport = new StdioClientTransport({
  command: "node",
  args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
  env: Object.fromEntries(
    Object.entries(process.env).filter(
      ([k, v]) => v !== undefined && (k.startsWith("QKEY_") || k === "PATH"),
    ),
  ) as Record<string, string>,
});
const client = new Client({ name: "qkey-example-agent", version: "0.1.0" });
await client.connect(transport);

const show = (r: { content: unknown }) =>
  console.log((r.content as Array<{ text: string }>).map((c) => c.text).join("\n"), "\n");

show(await client.callTool({ name: "qkey_status", arguments: {} }));
const sim = await client.callTool({ name: "qkey_simulate", arguments: { to, amount } });
show(sim);
if (!sim.isError && JSON.stringify(sim.content).includes("ALLOWED")) {
  show(await client.callTool({ name: "qkey_transfer", arguments: { to, amount } }));
}
show(await client.callTool({ name: "qkey_history", arguments: { limit: 5 } }));
await client.close();
