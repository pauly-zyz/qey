import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SDK_VERSION } from "@qey/sdk";

/** Creates the QEY MCP server. Vault tools are added in Phase 6. */
export function createServer(): McpServer {
  const server = new McpServer({ name: "qey", version: "0.0.0" });

  server.registerTool(
    "qey_version",
    {
      title: "QEY version",
      description: "Returns the QEY MCP server and SDK versions.",
    },
    async () => ({
      content: [{ type: "text", text: JSON.stringify({ mcp: "0.0.0", sdk: SDK_VERSION }) }],
    }),
  );

  return server;
}
