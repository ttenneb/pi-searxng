# Pi SearXNG Extension Implementation Plan

## 1. High-level intent

Build a small Pi coding-agent extension that registers a production-quality web search tool backed by a configured SearXNG instance.

The extension should follow Pi’s philosophy:

- Small composable wrapper.
- No large browser/search SDK dependency.
- Use built-in `fetch`, `URL`, `AbortSignal`, and Pi’s TypeBox/tool APIs.
- Keep configuration explicit.
- Normalize output into model-friendly, truncated text plus structured `details`.
- Avoid making the tool a general-purpose network primitive unless an optional `fetch_url` companion is explicitly enabled.

## 2. Goals

### Primary goals

1. Register a `web_search` tool that queries a SearXNG JSON endpoint.
2. Use only small/runtime dependencies:
   - `@earendil-works/pi-coding-agent`
   - `typebox`
   - optionally `@earendil-works/pi-ai` for `StringEnum`
   - Node built-ins/global `fetch`
3. Support environment and config-file based setup.
4. Normalize SearXNG results into a stable tool result format.
5. Truncate results safely using Pi truncation utilities.
6. Support cancellation via the tool `signal`.
7. Handle errors in a useful, model-readable way.
8. Include tests with a fake SearXNG server or mocked `fetch`.
9. Avoid SSRF hazards by ensuring the LLM cannot pick arbitrary endpoints.

### Secondary goals

1. Optional `fetch_url` companion for retrieving specific result URLs.
2. Optional custom rendering for compact TUI display.
3. Migration path from a single-file local extension to a package.

## 3. Non-goals

1. No bundled SearXNG instance management.
2. No dependency on a third-party “web search” package.
3. No browser automation.
4. No scraping search-engine HTML directly.
5. No automatic selection of public SearXNG instances.
6. No bypassing robots/paywalls/login walls.
7. No unrestricted HTTP client exposed to the model.
8. No persistent background services, sockets, timers, or watchers.

## 4. Recommended package layout

```text
pi-searchxng/
  package.json
  tsconfig.json
  README.md
  IMPLEMENTATION_PLAN.md
  src/
    index.ts          # Pi extension entrypoint
    config.ts         # config/env resolution
    searxng.ts        # query builder, response parsing
    normalize.ts      # normalization and truncation helpers
    security.ts       # URL validation / private-host checks
    types.ts          # shared interfaces
    fetch-url.ts      # optional companion tool
  test/
    config.test.ts
    searxng.test.ts
    normalize.test.ts
    security.test.ts
    extension.test.ts
```

For a very small local-only version, this can start as:

```text
~/.pi/agent/extensions/searxng/
  index.ts
  config.ts
  searxng.ts
```

For distribution through Pi packages later:

```json
{
  "name": "pi-searchxng",
  "version": "0.1.0",
  "type": "module",
  "dependencies": {
    "@earendil-works/pi-coding-agent": "^x.y.z",
    "@earendil-works/pi-ai": "^x.y.z",
    "typebox": "^x.y.z"
  },
  "devDependencies": {
    "typescript": "^x.y.z",
    "tsx": "^x.y.z",
    "vitest": "^x.y.z"
  },
  "pi": {
    "extensions": ["./src/index.ts"]
  }
}
```

## 5. Pi extension entrypoint design

`src/index.ts` should export the standard Pi extension factory:

```ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function searxngExtension(pi: ExtensionAPI) {
  // resolve runtime config lazily or on session_start
  // register web_search
  // optionally register fetch_url
}
```

Do not perform network calls in the factory. Register tools in the factory, and resolve config during execution or `session_start`.

Why:

- Pi docs warn against starting long-lived resources in the factory.
- The search tool only needs config when called.
- Config may depend on current `ctx.cwd` and project trust.

## 6. Tool API

### Main tool name

Recommended:

```text
web_search
```

Reasoning:

- Clear and model-friendly.
- Generic enough that users can later migrate providers without prompt churn.
- Avoids exposing SearXNG as an implementation detail in the primary tool name.

Alternative:

```text
searxng_search
```

Useful if the user may install multiple search extensions.

Recommended compromise:

- Register `web_search` by default.
- Allow config override `toolName: "searxng_search"` if desired.

## 7. `web_search` schema

Use TypeBox plus `StringEnum` for enums, per Pi docs.

Recommended public schema:

```ts
const WebSearchParams = Type.Object({
  query: Type.String({
    description: "Search query.",
    minLength: 1
  }),

  categories: Type.Optional(Type.Array(Type.String(), {
    description: "SearXNG categories, e.g. general, news, images, videos, science, it."
  })),

  engines: Type.Optional(Type.Array(Type.String(), {
    description: "Optional SearXNG engine names to request."
  })),

  language: Type.Optional(Type.String({
    description: "Search language code, e.g. en, en-US, fr, de."
  })),

  timeRange: Type.Optional(StringEnum(["day", "month", "year"] as const, {
    description: "Limit results by recency."
  })),

  safesearch: Type.Optional(StringEnum(["off", "moderate", "strict"] as const, {
    description: "Safe search setting."
  })),

  page: Type.Optional(Type.Number({
    description: "1-based result page.",
    minimum: 1,
    maximum: 10
  })),

  maxResults: Type.Optional(Type.Number({
    description: "Maximum normalized results to return.",
    minimum: 1,
    maximum: 50
  }))
});
```

Potential stricter version:

- Limit `query` length to maybe `500`.
- Limit arrays to maybe `10` entries.
- Validate categories and engines against config allowlists if configured.

### Tool description

Include truncation behavior in description, per Pi docs:

```text
Search the web through the configured SearXNG JSON API. Returns normalized results with title, URL, snippet, engine, score, and metadata. Output is truncated to Pi's configured limits; request fewer maxResults when possible.
```

### Prompt snippet

```text
Search the web through SearXNG for current or external information.
```

### Prompt guidelines

Each guideline must name the tool explicitly:

```ts
promptGuidelines: [
  "Use web_search when the user asks for current information, external references, documentation not present locally, or recent events.",
  "Use web_search before fetch_url when discovering candidate pages; use fetch_url only on specific URLs from search results when enabled.",
  "Do not use web_search for local repository facts; use read, grep, find, or ls instead."
]
```

## 8. Config model

### Recommended config interface

```ts
interface SearxngExtensionConfig {
  baseUrl: string;

  defaultLanguage?: string;
  defaultCategories?: string[];
  defaultEngines?: string[];
  defaultSafesearch?: "off" | "moderate" | "strict";
  defaultTimeRange?: "day" | "month" | "year";

  maxResults?: number;
  maxBytes?: number;
  maxLines?: number;
  timeoutMs?: number;

  userAgent?: string;

  allowHttp?: boolean;
  allowLocalhost?: boolean;
  allowPrivateNetwork?: boolean;

  allowedHosts?: string[];
  blockedHosts?: string[];

  fetchUrl?: {
    enabled?: boolean;
    maxBytes?: number;
    timeoutMs?: number;
    allowedHosts?: string[];
    blockedHosts?: string[];
    allowHttp?: boolean;
    allowLocalhost?: boolean;
    allowPrivateNetwork?: boolean;
  };

  toolName?: string;
}
```

### Defaults

```ts
const DEFAULT_CONFIG = {
  maxResults: 10,
  maxBytes: DEFAULT_MAX_BYTES,
  maxLines: DEFAULT_MAX_LINES,
  timeoutMs: 10000,
  defaultSafesearch: "moderate",
  allowHttp: false,
  allowLocalhost: true,
  allowPrivateNetwork: false,
  fetchUrl: {
    enabled: false,
    maxBytes: DEFAULT_MAX_BYTES,
    timeoutMs: 10000,
    allowHttp: false,
    allowLocalhost: false,
    allowPrivateNetwork: false
  }
};
```

`allowLocalhost: true` for SearXNG itself is reasonable because many users self-host at `http://127.0.0.1:8080` or similar. But require either:

- `SEARXNG_URL=http://127.0.0.1:8080`, or
- explicit config with `allowHttp: true`.

Do not silently default to a public instance.

## 9. Config/env resolution

Recommended precedence, highest first:

1. Environment variables.
2. Trusted project config.
3. Global user config.
4. Built-in defaults.

### Environment variables

Support:

```text
PI_SEARXNG_URL
SEARXNG_URL

PI_SEARXNG_TIMEOUT_MS
PI_SEARXNG_MAX_RESULTS
PI_SEARXNG_LANGUAGE
PI_SEARXNG_CATEGORIES
PI_SEARXNG_ENGINES
PI_SEARXNG_SAFESEARCH
PI_SEARXNG_ALLOW_HTTP
PI_SEARXNG_ALLOW_LOCALHOST
PI_SEARXNG_ALLOW_PRIVATE_NETWORK
PI_SEARXNG_USER_AGENT
PI_SEARXNG_FETCH_URL
```

Parsing rules:

- Comma-separated lists for categories/engines/hosts.
- Boolean env values: `1`, `true`, `yes`, `on`.
- Number env values must be finite and within safe ranges.
- Invalid env should produce a clear error at tool execution time.

### Global config

Recommended location:

```text
~/.pi/agent/searxng.json
```

Example:

```json
{
  "baseUrl": "http://127.0.0.1:8080",
  "allowHttp": true,
  "allowLocalhost": true,
  "defaultLanguage": "en",
  "defaultCategories": ["general"],
  "maxResults": 10
}
```

### Project config

Use Pi’s `CONFIG_DIR_NAME` instead of hardcoding `.pi`.

Recommended path:

```text
<project>/<CONFIG_DIR_NAME>/searxng.json
```

Only honor project config if:

```ts
ctx.isProjectTrusted()
```

If the project is untrusted:

- ignore project config silently, or
- include a non-sensitive warning in `details`.

Do not allow an untrusted project to redirect the search endpoint.

### Required config validation

At tool execution:

1. Resolve config.
2. Require `baseUrl`.
3. Parse with `new URL(baseUrl)`.
4. Validate protocol/host.
5. Normalize base URL.

If no endpoint is configured, return a helpful error by throwing:

```text
SearXNG is not configured. Set PI_SEARXNG_URL or create ~/.pi/agent/searxng.json.
```

## 10. SearXNG JSON API request construction

SearXNG search endpoint:

```text
<baseUrl>/search
```

Always send:

```text
format=json
q=<query>
```

Recommended parameter mapping:

| Tool param | SearXNG query param |
|---|---|
| `query` | `q` |
| `categories` | `categories=general,news` |
| `engines` | `engines=duckduckgo,wikipedia` |
| `language` | `language=en` |
| `page` | `pageno=1` |
| `timeRange` | `time_range=day/month/year` |
| `safesearch` | `safesearch=0/1/2` |
| config | `format=json` |

Safesearch mapping:

```ts
off      -> 0
moderate -> 1
strict   -> 2
```

Example URL:

```text
http://127.0.0.1:8080/search?q=pi+coding+agent&format=json&categories=general&language=en&safesearch=1&pageno=1
```

Request headers:

```ts
{
  "Accept": "application/json",
  "User-Agent": config.userAgent ?? "pi-searxng/0.1"
}
```

Timeout:

- Use `AbortSignal.timeout(config.timeoutMs)` if available.
- Combine with Pi tool `signal` using a small helper `anySignal`.
- Ensure cancellation propagates.

Redirects:

- Prefer `redirect: "manual"` or validate final response URL if possible.
- For the SearXNG endpoint, arbitrary redirects should be treated cautiously.
- If Node fetch returns a redirect response in manual mode, throw a clear error.

## 11. SearXNG response shape

Expected fields may include:

```ts
interface SearxngResponse {
  query?: string;
  number_of_results?: number;
  results?: SearxngRawResult[];
  answers?: string[];
  corrections?: string[];
  suggestions?: string[];
  infoboxes?: unknown[];
  unresponsive_engines?: Array<[string, string] | unknown>;
}
```

Raw result fields commonly include:

```ts
interface SearxngRawResult {
  title?: string;
  url?: string;
  content?: string;
  engine?: string;
  engines?: string[];
  category?: string;
  score?: number;
  publishedDate?: string;
  parsed_url?: string[];
  template?: string;
  img_src?: string;
  thumbnail?: string;
}
```

## 12. Result normalization

Normalize into a stable details format:

```ts
interface WebSearchResult {
  rank: number;
  title: string;
  url: string;
  snippet?: string;
  engine?: string;
  engines?: string[];
  category?: string;
  score?: number;
  publishedDate?: string;
}

interface WebSearchDetails {
  query: string;
  requestUrlHost: string;
  resultCount: number;
  returnedResults: number;
  results: WebSearchResult[];
  answers?: string[];
  corrections?: string[];
  suggestions?: string[];
  unresponsiveEngines?: unknown[];
  truncation?: TruncationResult;
  fullOutputPath?: string;
}
```

Normalization rules:

1. Drop results without a valid absolute `http:` or `https:` URL.
2. Normalize title:
   - trim whitespace
   - fallback to URL hostname/path
3. Normalize snippet:
   - from `content`
   - strip excessive whitespace
   - line-truncate very long snippets
4. Normalize engine:
   - use `engine` if present
   - else join `engines`
5. Preserve rank based on original order after filtering.
6. Deduplicate by normalized URL:
   - canonicalize by removing URL hash
   - optional: preserve query string
7. Limit to `maxResults`.
8. Never include credentials from URLs in output.
9. Keep raw response out of LLM-facing content unless explicitly needed in `details`.

## 13. LLM-facing output format

Recommended plain-text content:

```text
Search results for: "pi coding agent extension"

1. Pi Coding Agent Extensions
   URL: https://example.com/docs/extensions
   Source: duckduckgo | Score: 12.34
   Snippet: Extensions are TypeScript modules that extend Pi...

2. GitHub - earendil-works/pi
   URL: https://github.com/...
   Source: github
   Snippet: ...
```

Include optional sections:

```text
Answers:
- ...

Suggestions:
- ...

Corrections:
- did you mean ...
```

If no results:

```text
No search results found for: "..."
```

Do not throw for zero results.

## 14. Truncation strategy

Use Pi’s truncation utilities:

```ts
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  formatSize,
  truncateHead
} from "@earendil-works/pi-coding-agent";
```

Recommended:

1. Build normalized text from selected results.
2. `truncateHead` with config limits.
3. If truncated:
   - write full text to a temp file
   - include truncation note
   - add path to `details.fullOutputPath`

Truncation note:

```text
[Output truncated: showing 145 of 400 lines (50KB of 180KB). Full output saved to: /tmp/pi-searxng-.../search.txt]
```

For search results, `truncateHead` is appropriate because top-ranked results matter most.

## 15. Security, privacy, SSRF

### Core SSRF posture

The LLM must not control the SearXNG base URL.

Allowed:

- LLM controls query terms.
- LLM controls search modifiers like categories/language/page within schema limits.

Not allowed:

- LLM controls endpoint host.
- LLM controls arbitrary request headers.
- LLM controls request method.
- LLM controls raw URL path outside `/search`.

### Endpoint validation

Validate configured `baseUrl`:

1. Protocol must be `https:` unless `allowHttp`.
2. Host must not be private/local unless explicitly allowed.
3. If `allowedHosts` is set, host must be included.
4. If `blockedHosts` is set, host must not be included.
5. Strip credentials:
   - reject `https://user:pass@host`
6. Normalize path:
   - support both `http://host` and `http://host/searxng`
   - append `/search` relative to base

### Localhost

Because many SearXNG users self-host, support localhost explicitly.

Recommended default:

- SearXNG endpoint:
  - `allowLocalhost: true`
  - `allowHttp: false`
- If using `http://localhost`, require `allowHttp: true`.

### Private networks

Default:

```ts
allowPrivateNetwork: false
```

Reason:

- Localhost is common for user-owned SearXNG.
- Whole private networks are broader SSRF surface.

### DNS rebinding caveat

If implementing robust private IP checks:

- Resolve hostname via `dns.lookup`.
- Check returned IP ranges.
- Be careful with DNS rebinding.
- For a minimal extension, document that host allowlists are the strongest protection.

Recommended production-quality minimum:

- String-level hostname checks for:
  - `localhost`
  - `127.0.0.0/8`
  - `::1`
  - RFC1918-style IP literals
- Optional DNS resolution checks for hostnames.

### Privacy

Document:

- Queries are sent to the configured SearXNG instance.
- The extension does not call public search APIs by default.
- Search result URLs are returned to the model and stored in Pi session history.
- Do not search for secrets or private tokens.
- Project config is only honored when the project is trusted.

### Sensitive output

Avoid including:

- configured base URL path if it contains sensitive tokens
- request headers
- cookies
- auth values
- raw config

Details can include `requestUrlHost`, not full URL with query.

## 16. Error handling

### Error classes/categories

Use helper functions to produce clear errors:

1. Config error
   - missing base URL
   - invalid URL
   - blocked host/protocol
2. Network error
   - DNS failure
   - connection refused
   - timeout
   - aborted
3. HTTP error
   - non-2xx
   - include status and safe snippet of response body
4. Parse error
   - invalid JSON
   - unexpected shape
5. SearXNG semantic error
   - missing `results` array is tolerated as empty
   - malformed individual result entries are skipped

### Tool behavior

Per Pi docs:

- Throw to mark tool result as error.
- Return normal content for no results.

Examples:

```text
SearXNG request timed out after 10000ms.
```

```text
SearXNG returned HTTP 403. Check that JSON API access is enabled and the instance permits this client.
```

```text
SearXNG returned invalid JSON. The endpoint may not be a SearXNG JSON API. Ensure format=json works.
```

### Abort handling

If aborted:

```ts
if (signal?.aborted) throw new Error("Search cancelled");
```

But if fetch rejects with `AbortError`, report:

```text
Search cancelled.
```

or

```text
SearXNG request timed out after Nms.
```

Distinguish user abort vs timeout if practical.

## 17. Optional `fetch_url` companion

### Purpose

After `web_search` finds candidate pages, `fetch_url` can retrieve a specific page for summarization/extraction.

This should be optional and disabled by default.

### Tool name

```text
fetch_url
```

or safer:

```text
web_fetch
```

Recommended:

```text
fetch_url
```

because it is explicit.

### Schema

```ts
const FetchUrlParams = Type.Object({
  url: Type.String({
    description: "Absolute http(s) URL to fetch."
  }),
  maxBytes: Type.Optional(Type.Number({
    minimum: 1024,
    maximum: 200000
  }))
});
```

Optional advanced fields:

```ts
extract: StringEnum(["text", "html"] as const)
```

But for a minimal implementation, only return text.

### Security constraints

Much stricter than SearXNG search:

- Disabled by default.
- Only `http:`/`https:`.
- `https:` required unless `allowHttp`.
- No localhost unless explicitly allowed.
- No private IPs unless explicitly allowed.
- Reject credentials in URL.
- Optional allowed host list.
- Maximum response size.
- Timeout.
- Restrict content types:
  - `text/html`
  - `text/plain`
  - `application/json`
  - maybe `application/xml`
- Do not download arbitrary binaries.
- Do not send cookies.
- Do not follow redirects blindly.
  - Validate redirect target before following.
  - Limit redirects, e.g. 3.

### HTML extraction

Keep it small:

- Avoid large packages like Readability/JSDOM initially.
- Minimal text extraction:
  - strip `<script>`, `<style>`, `<noscript>`
  - remove tags
  - decode common HTML entities minimally
  - collapse whitespace

Migration path can later add optional `html-to-text` if desired, but initial philosophy should avoid it.

## 18. Custom rendering

Optional, but useful.

### `renderCall`

Display:

```text
web_search "query" [general,news] p1
```

### `renderResult`

Collapsed:

```text
7 results
```

If truncated:

```text
7 results (truncated)
```

Expanded:

- Show top 5 titles and domains.
- Show suggestions/corrections.
- Show full-output temp file path if truncated.

Use `Text` from `@earendil-works/pi-tui`.

No custom UI components are necessary.

## 19. Commands

Optional slash command:

```text
/searxng-status
```

Behavior:

- Resolve config.
- Show configured host.
- Show whether `fetch_url` is enabled.
- Do not print secrets.
- Optionally perform a lightweight test query only if user confirms.

This is useful for debugging but not necessary for MVP.

## 20. Tests

### Unit tests

#### `config.test.ts`

Cover:

- env precedence over config
- global config parsing
- project config ignored when untrusted
- comma-list parsing
- boolean parsing
- invalid numbers rejected
- missing `baseUrl`

#### `security.test.ts`

Cover:

- reject credentials in URL
- reject `http:` unless `allowHttp`
- allow `localhost` only when configured
- reject private IPs by default
- allowedHosts and blockedHosts
- path joining to `/search`

#### `searxng.test.ts`

Cover:

- query params:
  - `q`
  - `format=json`
  - `categories`
  - `engines`
  - `language`
  - `pageno`
  - `time_range`
  - `safesearch`
- abort/timeout behavior
- non-2xx response
- invalid JSON

#### `normalize.test.ts`

Cover:

- empty results
- malformed results skipped
- duplicate URLs removed
- snippets trimmed
- maxResults applied
- answers/suggestions preserved
- truncation note added

#### `fetch-url.test.ts`, if companion enabled

Cover:

- disabled by default
- blocks localhost/private hosts
- rejects binaries
- redirect validation
- max size truncation
- basic HTML-to-text extraction

### Integration tests

Use a local HTTP test server:

- `/search` returns valid SearXNG-like JSON
- `/search` returns 500
- `/search` delays past timeout
- `/search` returns invalid JSON

Avoid live public SearXNG instances in tests.

## 21. Install and test workflow

### Local development

```bash
cd pi-searchxng
npm install
npm test
npm run typecheck
```

### Test extension manually

```bash
PI_SEARXNG_URL=http://127.0.0.1:8080 \
PI_SEARXNG_ALLOW_HTTP=true \
pi -e ./src/index.ts
```

Then ask Pi:

```text
Search the web for the SearXNG JSON API parameters.
```

### Auto-discovery install

Global:

```bash
mkdir -p ~/.pi/agent/extensions/searxng
cp -r src package.json package-lock.json ~/.pi/agent/extensions/searxng/
cd ~/.pi/agent/extensions/searxng
npm install --omit=dev
```

Or for project-local trusted extension:

```bash
mkdir -p .pi/extensions/searxng
cp -r src package.json package-lock.json .pi/extensions/searxng/
```

Reload:

```text
/reload
```

### Config example

```bash
mkdir -p ~/.pi/agent
cat > ~/.pi/agent/searxng.json <<'JSON'
{
  "baseUrl": "http://127.0.0.1:8080",
  "allowHttp": true,
  "allowLocalhost": true,
  "defaultLanguage": "en",
  "defaultCategories": ["general"],
  "maxResults": 10
}
JSON
```

## 22. Recommended implementation phases

### Phase 1: MVP search tool

- `web_search`
- env/global/project config
- request builder
- response normalization
- truncation
- security validation
- unit tests

### Phase 2: Better UX

- custom rendering
- `/searxng-status`
- better error messages
- docs and examples

### Phase 3: Optional `fetch_url`

- disabled by default
- strict SSRF controls
- text/html/plain only
- truncation
- tests

### Phase 4: Package distribution

- package metadata
- README install docs
- Pi package support through `"pi": { "extensions": ["./src/index.ts"] }`
- migration notes

## 23. Migration path

### From single-file local extension to package

Start with:

```text
~/.pi/agent/extensions/searxng.ts
```

Then migrate to:

```text
~/.pi/agent/extensions/searxng/index.ts
```

Then to package layout:

```text
~/.pi/agent/extensions/searxng/package.json
~/.pi/agent/extensions/searxng/src/index.ts
```

Keep the same tool name and result schema.

### Schema migration

If future versions rename fields, use `prepareArguments(args)` to accept old session-stored tool calls.

Example migration path:

- v0.1 uses `timeRange`
- v0.2 accidentally receives old `time_range`
- `prepareArguments` maps `time_range` to `timeRange`

Do not pollute the public schema with deprecated fields.

### Future provider abstraction

If later adding Brave/Kagi/Tavily/etc., keep:

```text
web_search
```

as the stable Pi-facing tool name, and move SearXNG into a backend module.

## 24. Recommended final API

### Tool

```text
web_search
```

Input:

```json
{
  "query": "string",
  "categories": ["general"],
  "engines": ["duckduckgo"],
  "language": "en",
  "timeRange": "day",
  "safesearch": "moderate",
  "page": 1,
  "maxResults": 10
}
```

Output content:

```text
Search results for: "..."

1. Title
   URL: https://...
   Source: ...
   Snippet: ...
```

Output details:

```ts
{
  query: string;
  requestUrlHost: string;
  resultCount: number;
  returnedResults: number;
  results: WebSearchResult[];
  answers?: string[];
  corrections?: string[];
  suggestions?: string[];
  unresponsiveEngines?: unknown[];
  truncation?: TruncationResult;
  fullOutputPath?: string;
}
```

### Optional tool

```text
fetch_url
```

Input:

```json
{
  "url": "https://example.com/page",
  "maxBytes": 50000
}
```

Disabled unless configured.

## 25. Key implementation recommendations

1. Use Pi `registerTool` with TypeBox schemas.
2. Use `StringEnum` for enum fields.
3. Use Pi truncation utilities.
4. Use `ctx.cwd`, `CONFIG_DIR_NAME`, and `ctx.isProjectTrusted()` for project config.
5. Never expose arbitrary endpoint selection to the model.
6. Use `signal` in `fetch`.
7. Throw errors for real failures; return normal empty output for zero results.
8. Store rich metadata in `details`.
9. Keep the extension dependency-light.
10. Add `fetch_url` only as an opt-in companion, not part of the default search tool.
