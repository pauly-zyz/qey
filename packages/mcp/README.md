# @qey/mcp

MCP server that lets an AI agent (Claude Desktop, Claude Code or any MCP client) operate a
**QKEY Agent Vault** on Robinhood Chain within the owner's policy.

Tools: `qkey_status`, `qkey_simulate`, `qkey_transfer`, `qkey_call`, `qkey_history`, `qkey_version`.
Every result shows the keys left and the remaining daily limit. Owner operations are never offered,
and owner key files are refused.

```json
{
  "mcpServers": {
    "qkey": {
      "command": "npx",
      "args": ["-y", "@qey/mcp"],
      "env": {
        "QKEY_KEY_FILE": "/absolute/path/to/agent.keyset.json",
        "QKEY_PASSPHRASE_FILE": "/absolute/path/to/agent.passphrase",
        "QKEY_RPC_URL": "https://rpc.mainnet.chain.robinhood.com",
        "QKEY_CHAIN_ID": "4663",
        "QKEY_GAS_KEY_FILE": "/absolute/path/to/gas.key"
      }
    }
  }
}
```

Submission: set exactly one of `QKEY_RELAYER_URL` (a relayer pays gas and is reimbursed by the
vault) or `QKEY_GAS_KEY_FILE` (chmod-600 file with the `0x…` key of a small wallet that only pays
gas; it cannot move vault funds). Secrets come only from the environment and never appear in tool
output.

Get the agent key file from the dashboard when you create or refill a vault. The contracts are
**unaudited**; mainnet runs as a guarded launch with deposit caps. License: MIT.
