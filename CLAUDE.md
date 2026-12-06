# TwitterAPI.io MCP Server

## Project Status: PUBLISHED

- **npm (recommended)**: https://www.npmjs.com/package/twitterapi-io-mcp
- **npm (legacy wrapper)**: https://www.npmjs.com/package/twitterapi-docs-mcp
- **GitHub**: https://github.com/dorukardahan/twitterapi-io-mcp
- **Install**: `npx -y twitterapi-io-mcp`

## What This Is

MCP server providing offline access to TwitterAPI.io documentation for Claude and other AI assistants. Created by an independent developer (not affiliated with TwitterAPI.io).

## Key Files

| File | Purpose |
|------|---------|
| `index.js` | Main MCP server (ES Module, no build step) |
| `data/docs.json` | Bundled docs snapshot (67 endpoints, 19 pages, 21 blog posts) |
| `scrape-all.cjs` | Documentation scraper (not in npm package) |
| `test/index.test.js` | Unit + MCP integration tests |
| `packages/twitterapi-docs-mcp/` | Legacy npm wrapper (deprecated) |

## Commands

```bash
npm test          # Run tests
npm start         # Start MCP server locally
npm run scrape    # Refresh docs snapshot
```

## Architecture

- **Runtime**: Node.js 18.18.0+
- **Protocol**: MCP via stdio
- **Caching**: Hybrid (memory + disk) with 24-hour TTL
- **Search**: Advanced tokenization with n-gram fuzzy matching

## Automatic Versioning

Push conventional commits to `main`. The dependency-free release controller in
`.github/workflows/release.yml` determines the next stable version and updates
package metadata, the legacy wrapper, `server.json`, and `CHANGELOG.md` together.
The runtime reads its version from `package.json`; do not hardcode a new version
in `index.js`. Documentation/chore-only changes do not create a release.

Publishing must go through `scripts/security/release.py`: a clean fixed checkout,
exact file allowlists, content scans, and verified tarball digests are mandatory.
See `scripts/security/README.md` for release and recovery controls.

## Files NOT in npm package

- `test/` - Tests
- `scrape-*.cjs` - Scrapers
- `MCP-*.md` - Development notes (gitignored)
- `cache/` - Local cache (gitignored)

## CI/CD Notes

- Main pushes trigger automatic versioning, GitHub release, checked npm artifacts,
  then MCP Registry publication in `.github/workflows/release.yml`.
- npm uploads use CI OIDC trusted publishing; no local publication is allowed.
- The npm CLI version is pinned in `.npm-version`. Its bundled dependencies are
  audited separately from project dependencies; a clean project audit is not a
  clean toolchain audit.
- Semantic-release and its plugins are no longer project dependencies.
