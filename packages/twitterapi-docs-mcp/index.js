#!/usr/bin/env node

// NOTE: This package is a compatibility wrapper that delegates to the canonical package.
// It must never write to stdout (MCP protocol uses stdout). Use stderr only.

console.error(
  [
    '[DEPRECATED] TwitterAPI.io permanently shut down on December 19, 2026.',
    'twitterapi-docs-mcp and twitterapi-io-mcp are no longer maintained.',
    'This wrapper opens the offline documentation archive.',
  ].join('\n')
);

await import('twitterapi-io-mcp');

