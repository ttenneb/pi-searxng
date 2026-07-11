# pi-searxng

Small Pi coding-agent extension that adds SearXNG-backed web search.

## Philosophy

This extension is a thin, dependency-light wrapper around a SearXNG JSON API endpoint. It does not bundle browser automation, search SDKs, or public-instance discovery.

## Tools

### `web_search`

Searches a configured SearXNG instance and returns normalized, truncated results.

Example model-facing input:

```json
{
  "query": "Pi coding agent extensions",
  "categories": ["general"],
  "language": "en",
  "maxResults": 10
}
```

### `fetch_url`

Optional companion tool for fetching a specific URL. Disabled by default. Enable only if you want Pi to retrieve pages after search discovery.

## Configuration

Set an endpoint with environment variables:

```bash
PI_SEARXNG_URL=http://127.0.0.1:8080 \
PI_SEARXNG_ALLOW_HTTP=true \
pi -e ./src/index.ts
```

Or create `~/.pi/agent/searxng.json`:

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

Trusted project config is also supported at `<project>/.pi/searxng.json`.

## Environment variables

- `PI_SEARXNG_URL` or `SEARXNG_URL`
- `PI_SEARXNG_TIMEOUT_MS`
- `PI_SEARXNG_MAX_RESULTS`
- `PI_SEARXNG_MAX_BYTES`
- `PI_SEARXNG_MAX_LINES`
- `PI_SEARXNG_LANGUAGE`
- `PI_SEARXNG_CATEGORIES`
- `PI_SEARXNG_ENGINES`
- `PI_SEARXNG_SAFESEARCH`
- `PI_SEARXNG_TIME_RANGE`
- `PI_SEARXNG_ALLOW_HTTP`
- `PI_SEARXNG_ALLOW_LOCALHOST`
- `PI_SEARXNG_ALLOW_PRIVATE_NETWORK`
- `PI_SEARXNG_ALLOWED_HOSTS`
- `PI_SEARXNG_BLOCKED_HOSTS`
- `PI_SEARXNG_FETCH_URL`

## Development

```bash
npm install
npm run check
```

## Manual test

```bash
PI_SEARXNG_URL=http://127.0.0.1:8080 PI_SEARXNG_ALLOW_HTTP=true pi -e ./src/index.ts
```

Then ask Pi to search the web.

## Security notes

- The model cannot choose the SearXNG endpoint; only the configured endpoint is used.
- Project config is ignored unless the project is trusted.
- `fetch_url` is disabled by default and validates protocols, host lists, private network access, content type, and size.
- Search queries and results are sent to/stored by your configured SearXNG and Pi session history.
