/**
 * Example: a scripted agent that talks to the QEY MCP server over stdio.
 *
 *   QEY_KEY_FILE=... QEY_PASSPHRASE_FILE=... QEY_RPC_URL=... QEY_CHAIN_ID=99801 \
 *   QEY_RELAYER_URL=... npx tsx packages/mcp/examples/agent-script.ts 0xRecipient 0.01
 *
 * The child process inherits the QEY_* variables; the script itself never reads the secrets.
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
      ([k, v]) => v !== undefined && (k.startsWith("QEY_") || k === "PATH"),
    ),
  ) as Record<string, string>,
});
const client = new Client({ name: "qey-example-agent", version: "0.1.0" });
await client.connect(transport);

const show = (r: { content: unknown }) =>
  console.log((r.content as Array<{ text: string }>).map((c) => c.text).join("\n"), "\n");

show(await client.callTool({ name: "qey_status", arguments: {} }));
const sim = await client.callTool({ name: "qey_simulate", arguments: { to, amount } });
show(sim);
if (!sim.isError && JSON.stringify(sim.content).includes("ALLOWED")) {
  show(await client.callTool({ name: "qey_transfer", arguments: { to, amount } }));
}
show(await client.callTool({ name: "qey_history", arguments: { limit: 5 } }));
await client.close();
