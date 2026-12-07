# @qey/mcp

MCP server that lets an AI agent (Claude Desktop, Claude Code or any MCP client) operate a
**QEY Agent Vault** on Elysium within the owner's policy.

Tools: `qey_status`, `qey_simulate`, `qey_transfer`, `qey_call`, `qey_history`, `qey_version`.
Every result shows the keys left and the remaining daily limit. Owner operations are never offered,
and owner key files are refused.

```json
{
  "mcpServers": {
    "qey": {
      "command": "npx",
      "args": ["-y", "@qey/mcp"],
      "env": {
        "QEY_KEY_FILE": "/absolute/path/to/agent.keyset.json",
        "QEY_PASSPHRASE_FILE": "/absolute/path/to/agent.passphrase",
        "QEY_RPC_URL": "https://rpc.elysium.kinetiq.xyz",
        "QEY_CHAIN_ID": "99901",
        "QEY_GAS_KEY_FILE": "/absolute/path/to/gas.key"
      }
    }
  }
}
```

Submission: set exactly one of `QEY_RELAYER_URL` (a relayer pays gas and is reimbursed by the
vault) or `QEY_GAS_KEY_FILE` (chmod-600 file with the `0x…` key of a small wallet that only pays
gas; it cannot move vault funds). Secrets come only from the environment and never appear in tool
output.

Get the agent key file from the dashboard when you create or refill a vault. The contracts are
**unaudited**; mainnet runs as a guarded launch with deposit caps. License: MIT.
