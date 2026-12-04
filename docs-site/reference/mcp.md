# `cofounder mcp` — Reference

MCP (Model Context Protocol) stdio server. Exposes cofounder as tools to any MCP-compatible client — Claude Desktop, Cursor, Zed, Cline, Continue, and more.

---

## Synopsis

```bash
cofounder mcp              # start stdio server
cofounder mcp --list-tools # print tool schemas as JSON and exit
```

---

## Flags

| Flag | Type | Description |
|------|------|-------------|
| `--list-tools` | bool | Print tool schemas as JSON and exit |

---

## Exposed tools

| Tool | Description |
|------|-------------|
| `hh_send` | Send a task to a peer (optionally wait for result) |
| `hh_status` | Check peer gateway + Tailscale health |
| `hh_peers` | List configured peers with capability info |
| `hh_tasks` | List recent tasks with status and cost |
| `hh_broadcast` | Broadcast a task to all (or named) peers |
| `hh_wake` | Wake a peer via WOL/SSH |

---

## Client configuration

### Claude Desktop

Add to `~/.claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "cofounder": {
      "command": "cofounder",
      "args": ["mcp"]
    }
  }
}
```

### Cursor

Add to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "cofounder": {
      "command": "cofounder",
      "args": ["mcp"],
      "type": "stdio"
    }
  }
}
```

### Zed

Add to Zed's MCP configuration:

```json
{
  "mcpServers": {
    "cofounder": {
      "command": "cofounder",
      "args": ["mcp"]
    }
  }
}
```

---

## Protocol

- **Transport:** stdio (JSON-RPC 2.0, newline-delimited)
- **Protocol version:** `2024-11-05`
- **Methods:** `initialize`, `tools/list`, `tools/call`

### Example JSON-RPC exchange

```json
→ {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}
← {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{}},"serverInfo":{"name":"cofounder","version":"0.3.0"}}}

→ {"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}
← {"jsonrpc":"2.0","id":2,"result":{"tools":[...]}}

→ {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"hh_send","arguments":{"task":"hello","wait":true}}}
← {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Hello from GLaDOS!"}]}}
```

---

## See also

- [`cofounder serve`](/reference/serve) — HTTP REST API (for non-MCP integrations)
- [`@cofounder/sdk`](/reference/sdk) — programmatic Node.js API
