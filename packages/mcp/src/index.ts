#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadMcpConfig } from "./config.js";
import { openVaultContext } from "./context.js";
import { createServer } from "./server.js";

// Configuration errors surface as tool errors (never with secret values), so the server starts
// even when misconfigured and the agent can report what is missing.
const server = createServer({ open: async () => openVaultContext(loadMcpConfig()) });
await server.connect(new StdioServerTransport());
