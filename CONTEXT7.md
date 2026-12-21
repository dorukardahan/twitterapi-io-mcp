# TwitterAPI.io MCP Tool Recipes

> TwitterAPI.io permanently shut down on December 19, 2026. This MCP server is no longer maintained. Use the offline snapshot for historical reference only.

This repository publishes an MCP (Model Context Protocol) server that bundles an **offline snapshot** of TwitterAPI.io documentation and exposes it via tools.

The examples below are written as **tool-call recipes** so an AI assistant (or a developer driving an MCP client) can reliably chain calls.

## Focused Recipes

For short, single-purpose pages (often easier for retrieval/benchmarking), see `recipes/`:

- `recipes/00-install.md` (Q3)
- `recipes/01-auth-summary.md` (Q1)
- `recipes/02-search-refine.md` (Q2)
- `recipes/03-fuzzy-search.md` (Q4)
- `recipes/04-pagination.md` (Q5)
- `recipes/05-changelog-guide.md` (Q7)
- `recipes/06-list-endpoints.md` (Q8)
- `recipes/07-rate-limits.md` (Q10)
- `recipes/08-url-authentication.md` (Q6)
- `recipes/09-tweets-lookup.md` (Q9)

## Tool Quick Reference (Inputs → Key Outputs)

- `search_twitterapi_docs({ query, max_results? })` → `results[]` (`type`, `name`, `score`, plus optional `method/path/url`)
- `get_twitterapi_endpoint({ endpoint_name })` → `method`, `path`, `full_url`, `description`, `parameters[]`, `curl_example`
- `list_twitterapi_endpoints({ category? })` → `endpoints[]` (`name`, `method`, `path`, `category`)
- `get_twitterapi_guide({ guide_name })` → `title`, `url`, `headers[]`, `paragraphs[]`, `code_snippets[]`, `markdown`
- `get_twitterapi_url({ url, fetch_live? })` → `source` (`snapshot|live`), `kind` (`endpoint|page|blog`), `markdown`
- `get_twitterapi_auth()` → `header` (usually `X-API-Key`), `base_url`, `examples.*`

## Parsing Tool Results (MCP Response Shape)

Most MCP clients return tool results like:

```js
// { isError, content: [{type:"text", text: "..."}], structuredContent?: {...} }
const res = await callTool("search_twitterapi_docs", { query: "advanced search" });
const data = res.structuredContent; // machine-friendly payload
```

If you prefer to work with plain objects, use a tiny helper:

```js
async function tool(name, args) {
  const res = await callTool(name, args);
  if (res?.isError) throw new Error(res?.content?.[0]?.text ?? `Tool failed: ${name}`);
  return res?.structuredContent ?? {};
}
```

## Canonical vs Legacy Package Name

- Canonical package: `twitterapi-io-mcp` (recommended)
- Legacy wrapper: `twitterapi-docs-mcp` (deprecated, but still works)

Both launch the same MCP server over stdio; prefer `twitterapi-io-mcp` for new installs.

## Response Shapes (What You Can Parse)

These tools return both human-readable `markdown` and machine-friendly `structuredContent`.

### `get_twitterapi_endpoint` (structuredContent)

```json
{
  "endpoint_name": "get_tweet_by_ids",
  "title": "…",
  "method": "GET",
  "path": "/twitter/tweets",
  "full_url": "https://api.twitterapi.io/twitter/tweets",
  "doc_url": "https://docs.twitterapi.io/…",
  "description": "…",
  "parameters": [{ "name": "…", "required": false, "description": "…" }],
  "curl_example": "curl --request GET …",
  "code_snippets": ["…"],
  "raw_text": "…",
  "auth": {
    "header": "x-api-key",
    "header_value": "YOUR_API_KEY",
    "base_url": "https://api.twitterapi.io",
    "dashboard_url": "https://twitterapi.io/dashboard"
  },
  "cached": false,
  "markdown": "# …"
}
```

### `list_twitterapi_endpoints` (structuredContent)

```json
{
  "category": null,
  "total": 54,
  "total_all": 54,
  "endpoints": [{ "name": "tweet_advanced_search", "method": "GET", "path": "/twitter/tweet/advanced_search", "description": "…", "category": "tweet" }],
  "markdown": "# …"
}
```

### `search_twitterapi_docs` (structuredContent)

```json
{
  "query": "rate limit qps limits",
  "max_results": 5,
  "cached": false,
  "counts": { "total": 5, "endpoints": 2, "pages": 2, "blogs": 1 },
  "results": [{
    "type": "page",
    "name": "qps_limits",
    "title": "…",
    "description": "…",
    "url": "…",
    "next": { "tool": "get_twitterapi_guide", "arguments": { "guide_name": "qps_limits" } },
    "score": 42
  }],
  "markdown": "## Search Results…"
}
```

Search constraints (for robust callers):
- `query`: 1–500 chars (trimmed); typo-tolerant
- `max_results`: 1–20 (default 10)

## Install / Run

- Prereqs: Node.js `>=18.18.0`, and (for `claude mcp add`) the `claude` CLI.
- Preflight: `node -v` and `claude --version` should both succeed before install.
- One-shot (good for local testing): `npx -y twitterapi-io-mcp`
- Legacy package name (still works): `npx -y twitterapi-docs-mcp`
- Claude Code:

```bash
# Initial command (Claude Code, global):
claude mcp add --scope user twitterapi-io -- npx -y twitterapi-io-mcp

# Verify:
claude mcp list

# Project-only (current repo):
claude mcp add twitterapi-io -- npx -y twitterapi-io-mcp

# Legacy (still supported, but deprecated)
claude mcp add --scope user twitterapi-docs -- npx -y twitterapi-docs-mcp
```

Troubleshooting (common setup failures):
- `claude: command not found` → install Claude Code / the `claude` CLI first.
- `npx` or `node` errors → ensure Node.js `>=18.18.0` (`node -v`).
- If `claude mcp add` fails, try a one-shot run to verify the server works: `npx -y twitterapi-io-mcp`.

## Recipe: Search → Refine → Fetch Endpoint Details

Use `search_twitterapi_docs` to find a candidate endpoint, then call `get_twitterapi_endpoint` using the returned `name`.

```json
{
  "tool": "search_twitterapi_docs",
  "arguments": { "query": "advanced search", "max_results": 5 }
}
```

If there are no endpoint hits or the results are ambiguous, refine and retry:

```js
const s = await tool("search_twitterapi_docs", { query: "advanced search", max_results: 10 });
const endpoints = (s.results ?? []).filter((r) => r.type === "endpoint" && r.name);
if (!endpoints.length) {
  await tool("search_twitterapi_docs", { query: "advanced search endpoint", max_results: 10 });
}
// If scores are close, refine with method/path hints:
// await tool("search_twitterapi_docs", { query: "advanced search GET /twitter/tweet/advanced_search", max_results: 10 });
```

Pick a result (e.g. the best `type: "endpoint"`) and call:

```json
{
  "tool": "get_twitterapi_endpoint",
  "arguments": { "endpoint_name": "tweet_advanced_search" }
}
```

Search result routing (dynamic chaining):
- If `result.next` is present, you can directly call `result.next.tool` with `result.next.arguments`.
- If you want endpoint details, filter to `type: "endpoint"` and use `result.name` as `endpoint_name`.
- For `type: "page"`, fetch with `get_twitterapi_guide({ guide_name: result.name })`.
- For `type: "blog"`, fetch with `get_twitterapi_url({ url: result.url })`.

Example (use the tool-suggested `next` call):

```js
const s = await tool("search_twitterapi_docs", { query: "rate limit qps limits", max_results: 5 });
const hit = (s.results ?? [])[0];
if (!hit?.next) throw new Error("No suggested follow-up tool call");
await tool(hit.next.tool, hit.next.arguments);
```

How to choose the right `name`:
- Prefer `type: "endpoint"` when you intend to call `get_twitterapi_endpoint`.
- If results are broad/irrelevant, refine the query by adding 1–2 context tokens (e.g. `"advanced search tweet"`).
- If top results are close in `score`, ask the user which one they mean (or refine and re-run search).

Edge cases to handle explicitly (production-style):
- **No endpoints returned** → retry with `"${query} endpoint"` or add a domain hint (`"tweet"`, `"user"`, `"webhook"`).
- **Only pages/blogs** → route to `get_twitterapi_guide` / `get_twitterapi_url` instead of `get_twitterapi_endpoint`.
- **Ambiguous tie** → refine using method/path hints (`"${query} ${method} ${path}"`) or ask the user to pick.
- **Tool error** → retry once with a smaller `max_results` (10 → 5) to reduce payload size.

End-to-end chaining (robust pseudo-code):

```js
const search = await tool("search_twitterapi_docs", { query: "advanced search", max_results: 10 });
const endpoints = (search.results ?? []).filter((r) => r.type === "endpoint" && r.name);
endpoints.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
const hit = endpoints[0];
if (!hit?.name) throw new Error("No endpoint results found");

// `hit.name` is the exact value for `endpoint_name`
const details = await tool("get_twitterapi_endpoint", { endpoint_name: hit.name });
// details.path / details.method / details.curl_example / details.parameters...
```

Robust retry + ambiguity handling:

```js
async function findEndpoint(query) {
  let s = await tool("search_twitterapi_docs", { query, max_results: 10 });
  let endpoints = (s.results ?? []).filter((r) => r.type === "endpoint" && r.name);

  if (!endpoints.length) {
    s = await tool("search_twitterapi_docs", { query: `${query} endpoint`, max_results: 10 });
    endpoints = (s.results ?? []).filter((r) => r.type === "endpoint" && r.name);
  }

  if (!endpoints.length) return null;
  endpoints.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

  const [best, second] = endpoints;
  if (second && Math.abs((best.score ?? 0) - (second.score ?? 0)) < 2) {
    // Ambiguous: refine using method/path hints or ask the user
    const refined = await tool("search_twitterapi_docs", {
      query: `${query} ${best.method ?? ""} ${best.path ?? ""}`.trim(),
      max_results: 10
    });
    const refinedEndpoints = (refined.results ?? []).filter((r) => r.type === "endpoint" && r.name);
    if (refinedEndpoints.length) return refinedEndpoints.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  }

  return best;
}
```

## Recipe: List Endpoints → Compile Authentication Summary (Programmatic)

Goal: list many endpoints (`list_twitterapi_endpoints`), then inspect each (`get_twitterapi_endpoint`) to summarize auth requirements.

1) List endpoints (optionally filter by category):

```json
{ "tool": "list_twitterapi_endpoints", "arguments": {} }
```

2) For each `endpoints[i].name`, fetch details and extract auth signals:

- **Global**: most calls require `X-API-Key` (you’ll see it in `curl_example`).
- **Per-endpoint**: some endpoints also require extra fields like `login_cookie(s)` (visible in parameters / description).

Canonical auth metadata (explicit):

```json
{ "tool": "get_twitterapi_auth", "arguments": {} }
```

Example structured output:

```json
{
  "header": "X-API-Key",
  "base_url": "https://api.twitterapi.io",
  "examples": { "curl": "curl ... -H \"X-API-Key: $TWITTERAPI_KEY\"" }
}
```

Note: endpoint details now include an `auth` block (header/base URL). For **per-endpoint** extras, still scan `description`, `parameters`, and `curl_example` (e.g., `login_cookie`, `proxy`).

`get_twitterapi_endpoint` → `structuredContent.auth` example:

```json
{
  "auth": {
    "header": "x-api-key",
    "header_value": "YOUR_API_KEY",
    "base_url": "https://api.twitterapi.io",
    "dashboard_url": "https://twitterapi.io/dashboard"
  }
}
```

Example pseudo-code:

```js
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const { endpoints } = await tool("list_twitterapi_endpoints", {});
const { header } = await tool("get_twitterapi_auth", {}); // e.g. "X-API-Key"
const headerRe = new RegExp(escapeRegExp(String(header)), "i");

const summary = [];

for (const { name } of endpoints) {
  try {
    const d = await tool("get_twitterapi_endpoint", { endpoint_name: name });
    const curl = d.curl_example ?? "";
    const desc = d.description ?? "";
    const paramNames = (d.parameters ?? []).map((p) => p.name).join(" ");
    const haystack = `${curl} ${desc} ${paramNames}`;

    summary.push({
      endpoint: name,
      method: d.method,
      path: d.path,
      requiresApiKey: headerRe.test(haystack),
      requiresLoginCookie: /login_cookie/i.test(haystack),
      requiresProxy: /\bproxy\b/i.test(haystack),
    });
  } catch (err) {
    summary.push({ endpoint: name, error: String(err) });
  }
}

// Format as a markdown table
const rows = summary
  .filter((r) => !r.error)
  .map((r) => `| \`${r.endpoint}\` | \`${r.method}\` | \`${r.path}\` | ${r.requiresApiKey} | ${r.requiresLoginCookie} |`);
const table = [
  "| Endpoint | Method | Path | API Key | login_cookie |",
  "|---|---|---|---:|---:|",
  ...rows,
].join("\\n");
```

## Recipe: Fuzzy / Typo-Tolerant Search (`twet object` → tweet docs)

`search_twitterapi_docs` is **typo-tolerant** (no special flags): it tokenizes, generates n-grams, and scores approximate matches (see `tokenize`, `generateNGrams`, `calculateScore` in `index.js`).

```json
{
  "tool": "search_twitterapi_docs",
  "arguments": { "query": "twet object", "max_results": 10 }
}
```

End-to-end typo search → endpoint detail:

```js
const search = await callTool("search_twitterapi_docs", { query: "twet object", max_results: 10 });
const hit = search.results.find((r) => r.type === "endpoint") ?? search.results[0];
if (!hit?.name) throw new Error("No results for typo query");

await callTool("get_twitterapi_endpoint", { endpoint_name: hit.name });
```

If you want to bias toward tweet-related docs, keep the typo but add context words:
`"twet object tweet"` or `"twet object response"`.

Handling ambiguous results:

- Prefer `type: "endpoint"` when you need an API endpoint; otherwise fall back to `"page"` / `"blog"`.
- Use `score` as a relative ranking signal (pick the highest score; if ties, ask the user to clarify).
- If results are too broad, add 1–2 extra tokens (e.g., `"tweet object response json"`).

## Recipe: Pagination (Cursor / next_cursor)

Many endpoints are cursor-based (they return `next_cursor` / `has_next_page` and accept a `cursor` parameter).

Find them quickly:

```json
{ "tool": "search_twitterapi_docs", "arguments": { "query": "pagination cursor next_cursor has_next_page", "max_results": 10 } }
```

Direct pagination lookup:

```json
{ "tool": "search_twitterapi_docs", "arguments": { "query": "pagination", "max_results": 10 } }
```

Then fetch a known cursor endpoint (examples: `get_user_followers`, `get_user_followings`, `get_user_mention`):

```json
{ "tool": "get_twitterapi_endpoint", "arguments": { "endpoint_name": "get_user_followers" } }
```

Error-handling pattern:

```js
const s = await tool("search_twitterapi_docs", { query: "pagination cursor next_cursor", max_results: 10 });
const endpoints = (s.results ?? []).filter((r) => r.type === "endpoint" && r.name);
const name = endpoints[0]?.name ?? "get_user_followers";
const details = await tool("get_twitterapi_endpoint", { endpoint_name: name });
```

Implementation pattern (pseudo-code):

```js
let cursor = undefined;
do {
  // Call the actual TwitterAPI.io HTTPS endpoint with `cursor` (see curl_example in the endpoint doc).
  const page = await fetchFollowers({ userName, cursor });
  cursor = page.next_cursor;
} while (cursor);
```

## Recipe: Find Rate Limits / QPS Limits

Use search for “rate limits” / “qps” then fetch the guide or the URL content.

```json
{
  "tool": "search_twitterapi_docs",
  "arguments": { "query": "rate limit qps limits", "max_results": 5 }
}
```

Then fetch:

```json
{ "tool": "get_twitterapi_guide", "arguments": { "guide_name": "qps_limits" } }
```

End-to-end (search → guide):

```js
const search = await tool("search_twitterapi_docs", { query: "rate limit qps limits", max_results: 10 });
const pages = (search.results ?? []).filter((r) => r.type === "page" && r.name);
const qps = pages.find((r) => r.name === "qps_limits");
await tool("get_twitterapi_guide", { guide_name: qps?.name ?? "qps_limits" });
```

## Recipe: Fetch a Snapshot by URL Path (`/documentation/authentication`)

Use `get_twitterapi_url` with a full URL or a relative path.

```json
{
  "tool": "get_twitterapi_url",
  "arguments": { "url": "/documentation/authentication" }
}
```

The former live fetch option is shown here for historical reference only. Leave it disabled.

```json
{
  "tool": "get_twitterapi_url",
  "arguments": { "url": "/documentation/authentication", "fetch_live": true }
}
```

Error handling pattern (check `isError` and fallback):

```js
let res = await callTool("get_twitterapi_url", { url: "/documentation/authentication" });
if (res?.isError) {
  res = await callTool("get_twitterapi_url", { url: "/documentation/authentication", fetch_live: true });
}
```

Robust fallback (snapshot-first, then guide key):

```js
let res;
try {
  res = await callTool("get_twitterapi_url", { url: "/documentation/authentication" });
} catch (err) {
  res = { isError: true, content: [{ type: "text", text: String(err) }] };
}

if (res.isError) {
  // Same page is also available by key in the snapshot:
  res = await callTool("get_twitterapi_guide", { guide_name: "authentication" });
}
```

## Recipe: Fetch “Changelogs” (Guide Page)

The “Changelogs” page uses the page key `changelog` (lowercase). Use `get_twitterapi_guide` as the canonical tool call.

```json
{ "tool": "get_twitterapi_guide", "arguments": { "guide_name": "changelog" } }
```

For this question, **do not** use `resources/read`; it’s optional and not the canonical tool.

If you want to discover it dynamically:

```json
{ "tool": "search_twitterapi_docs", "arguments": { "query": "changelog", "max_results": 5 } }
```

## Recipe: “Tweets Lookup” Endpoint Details

In the TwitterAPI.io docs, **“Tweets Lookup”** corresponds to `get_tweet_by_ids` (path: `/twitter/tweets`). Use that exact `endpoint_name`.

```json
{ "tool": "get_twitterapi_endpoint", "arguments": { "endpoint_name": "get_tweet_by_ids" } }
```

JavaScript wrapper example:

```js
await callTool("get_twitterapi_endpoint", { endpoint_name: "get_tweet_by_ids" });
```

If you’re unsure of the exact name, search first:

```json
{ "tool": "search_twitterapi_docs", "arguments": { "query": "tweets lookup", "max_results": 5 } }
```
