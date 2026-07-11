import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { formatSize } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { resolveConfig } from "./config.js";
import { fetchUrl } from "./fetch-url.js";
import { normalizeSearchResponse } from "./normalize.js";
import { fetchSearxng } from "./searxng.js";
import type { FetchUrlParams, WebSearchDetails, WebSearchParams } from "./types.js";

const WebSearchSchema = Type.Object({
	query: Type.String({ description: "Search query.", minLength: 1, maxLength: 500 }),
	categories: Type.Optional(Type.Array(Type.String(), { description: "SearXNG categories, e.g. general, news, images, videos, science, it.", maxItems: 10 })),
	engines: Type.Optional(Type.Array(Type.String(), { description: "Optional SearXNG engine names to request.", maxItems: 10 })),
	language: Type.Optional(Type.String({ description: "Search language code, e.g. en, en-US, fr, de.", maxLength: 32 })),
	timeRange: Type.Optional(StringEnum(["day", "month", "year"] as const, { description: "Limit results by recency." })),
	safesearch: Type.Optional(StringEnum(["off", "moderate", "strict"] as const, { description: "Safe search setting." })),
	page: Type.Optional(Type.Number({ description: "1-based result page.", minimum: 1, maximum: 10 })),
	maxResults: Type.Optional(Type.Number({ description: "Maximum normalized results to return.", minimum: 1, maximum: 50 })),
});

const FetchUrlSchema = Type.Object({
	url: Type.String({ description: "Absolute http(s) URL to fetch." }),
	maxBytes: Type.Optional(Type.Number({ description: "Maximum bytes to return, capped by extension config.", minimum: 1024, maximum: 200000 })),
});

export default function searxngExtension(pi: ExtensionAPI) {
	const searchToolName = process.env.PI_SEARXNG_TOOL_NAME || "web_search";

	pi.registerTool({
		name: searchToolName,
		label: "Web Search",
		description: "Search the web through the configured SearXNG JSON API. Returns normalized results with title, URL, snippet, engine, score, and metadata. Output is truncated to configured limits; request fewer maxResults when possible.",
		promptSnippet: "Search the web through SearXNG for current or external information.",
		promptGuidelines: [
			`Use ${searchToolName} when the user asks for current information, external references, documentation not present locally, or recent events.`,
			`Use ${searchToolName} before fetch_url when discovering candidate pages; use fetch_url only on specific URLs from search results when enabled.`,
			`Do not use ${searchToolName} for local repository facts; use read, grep, find, or ls instead.`,
		],
		parameters: WebSearchSchema,
		prepareArguments(args) {
			if (!args || typeof args !== "object") return args as WebSearchParams;
			const input = args as Record<string, unknown>;
			if (typeof input.time_range === "string" && input.timeRange === undefined) {
				return { ...input, timeRange: input.time_range } as WebSearchParams;
			}
			return args as WebSearchParams;
		},
		async execute(_toolCallId, params: WebSearchParams, signal, onUpdate, ctx) {
			onUpdate?.({ content: [{ type: "text", text: `Searching SearXNG for: ${params.query}` }], details: {} });
			const config = await resolveConfig(ctx);
			const maxResults = Math.min(params.maxResults ?? config.maxResults, config.maxResults);
			const { response, requestUrl } = await fetchSearxng(config, { ...params, maxResults }, signal);
			const { text, details } = await normalizeSearchResponse(params.query, requestUrl.host, response, config, maxResults);
			return { content: [{ type: "text", text }], details };
		},
		renderCall(args: Partial<WebSearchParams>, theme) {
			let text = theme.fg("toolTitle", theme.bold(`${searchToolName} `));
			text += theme.fg("accent", `"${args.query ?? ""}"`);
			if (args.categories?.length) text += theme.fg("muted", ` [${args.categories.join(",")}]`);
			if (args.page) text += theme.fg("dim", ` p${args.page}`);
			return new Text(text, 0, 0);
		},
		renderResult(result, { expanded, isPartial }, theme) {
			if (isPartial) return new Text(theme.fg("warning", "Searching..."), 0, 0);
			const details = result.details as WebSearchDetails | undefined;
			if (!details) return new Text(theme.fg("dim", "No search details"), 0, 0);
			let text = details.returnedResults === 1 ? "1 result" : `${details.returnedResults} results`;
			if (details.truncation?.truncated) text += " (truncated)";
			let rendered = theme.fg(details.returnedResults > 0 ? "success" : "dim", text);
			if (expanded) {
				for (const item of details.results.slice(0, 5)) {
					rendered += `\n${theme.fg("accent", `${item.rank}. ${item.title}`)} ${theme.fg("dim", new URL(item.url).hostname)}`;
				}
				if (details.fullOutputPath) rendered += `\n${theme.fg("dim", `Full output: ${details.fullOutputPath}`)}`;
			}
			return new Text(rendered, 0, 0);
		},
	});

	pi.registerTool({
		name: "fetch_url",
		label: "Fetch URL",
		description: `Fetch a specific http(s) URL after ${searchToolName} discovers it. Disabled by default and subject to strict SSRF/content-type limits. Output is truncated.`,
		promptSnippet: `Fetch a specific URL discovered by ${searchToolName} when enabled.`,
		promptGuidelines: [`Use fetch_url only for specific URLs already identified as relevant, usually from ${searchToolName} results.`],
		parameters: FetchUrlSchema,
		async execute(_toolCallId, params: FetchUrlParams, signal, onUpdate, ctx) {
			onUpdate?.({ content: [{ type: "text", text: `Fetching: ${params.url}` }], details: {} });
			const config = await resolveConfig(ctx);
			const { text, details } = await fetchUrl(config, params, signal);
			return { content: [{ type: "text", text }], details };
		},
		renderCall(args: Partial<FetchUrlParams>, theme) {
			return new Text(`${theme.fg("toolTitle", theme.bold("fetch_url "))}${theme.fg("accent", args.url ?? "")}`, 0, 0);
		},
		renderResult(result, { isPartial }, theme) {
			if (isPartial) return new Text(theme.fg("warning", "Fetching..."), 0, 0);
			const details = result.details as { bytes?: number; truncation?: { truncated?: boolean } } | undefined;
			let text = theme.fg("success", `Fetched ${formatSize(details?.bytes ?? 0)}`);
			if (details?.truncation?.truncated) text += theme.fg("warning", " (truncated)");
			return new Text(text, 0, 0);
		},
	});

	pi.on("session_start", async (_event, ctx) => {
		try {
			const config = await resolveConfig(ctx);
			const active = new Set(pi.getActiveTools());
			if (config.fetchUrl.enabled) active.add("fetch_url");
			else active.delete("fetch_url");
			pi.setActiveTools(Array.from(active));
		} catch {
			const active = new Set(pi.getActiveTools());
			active.delete("fetch_url");
			pi.setActiveTools(Array.from(active));
		}
	});

	pi.registerCommand("searxng-status", {
		description: "Show SearXNG extension configuration status",
		handler: async (_args, ctx) => {
			try {
				const config = await resolveConfig(ctx);
				const url = new URL(config.baseUrl);
				ctx.ui.notify(`SearXNG: ${url.protocol}//${url.host}; fetch_url: ${config.fetchUrl.enabled ? "enabled" : "disabled"}`, "info");
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
			}
		},
	});
}
