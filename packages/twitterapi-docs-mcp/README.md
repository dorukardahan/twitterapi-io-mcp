# twitterapi-docs-mcp

> **Final release.** TwitterAPI.io permanently shut down on December 19, 2026.
> The author will no longer maintain this wrapper or the [underlying MCP server](https://www.npmjs.com/package/twitterapi-io-mcp).
> Both packages provide access to the same offline documentation archive.

## Historical migration guide

### Claude Code

```bash
# Remove old server and add new one
claude mcp remove twitterapi-docs-mcp
claude mcp add twitterapi-io-mcp -- npx -y twitterapi-io-mcp
```

### Claude Desktop

Edit `claude_desktop_config.json`:

```jsonc
{
  "mcpServers": {
    // Replace this:
    // "twitterapi-docs-mcp": { "command": "npx", "args": ["-y", "twitterapi-docs-mcp"] }

    // With this:
    "twitterapi-io-mcp": {
      "command": "npx",
      "args": ["-y", "twitterapi-io-mcp"]
    }
  }
}
```

Config file location:
- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
- **Linux**: `~/.config/Claude/claude_desktop_config.json`

### Cursor

Edit `.cursor/mcp.json` in your project root (or global config):

```jsonc
{
  "mcpServers": {
    "twitterapi-io-mcp": {
      "command": "npx",
      "args": ["-y", "twitterapi-io-mcp"]
    }
  }
}
```

### VS Code (Copilot)

Edit `.vscode/mcp.json` in your project root:

```jsonc
{
  "servers": {
    "twitterapi-io-mcp": {
      "command": "npx",
      "args": ["-y", "twitterapi-io-mcp"]
    }
  }
}
```

### Windsurf

Edit `~/.codeium/windsurf/mcp_config.json`:

```jsonc
{
  "mcpServers": {
    "twitterapi-io-mcp": {
      "command": "npx",
      "args": ["-y", "twitterapi-io-mcp"]
    }
  }
}
```

## Legacy usage (still works)

```bash
npx -y twitterapi-docs-mcp
```

This wrapper prints a deprecation notice to stderr and delegates to `twitterapi-io-mcp`.
