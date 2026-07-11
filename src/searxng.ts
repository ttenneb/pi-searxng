import type { ResolvedSearxngConfig, SearxngResponse, WebSearchParams } from "./types.js";
import { buildSearchUrl, validateUrl } from "./security.js";

const SAFESEARCH_MAP = {
	off: "0",
	moderate: "1",
	strict: "2",
} as const;

export function anySignal(signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
	const active = signals.filter((signal): signal is AbortSignal => Boolean(signal));
	if (active.length === 0) return undefined;
	if (active.length === 1) return active[0];
	const controller = new AbortController();
	const abort = (event?: Event) => {
		const signal = event?.target instanceof AbortSignal ? event.target : undefined;
		controller.abort(signal?.reason);
	};
	for (const signal of active) {
		if (signal.aborted) {
			controller.abort(signal.reason);
			return controller.signal;
		}
		signal.addEventListener("abort", abort, { once: true });
	}
	return controller.signal;
}

export async function buildSearxngRequestUrl(config: ResolvedSearxngConfig, params: WebSearchParams): Promise<URL> {
	const validatedBase = await validateUrl(config.baseUrl, {
		allowHttp: config.allowHttp,
		allowLocalhost: config.allowLocalhost,
		allowPrivateNetwork: config.allowPrivateNetwork,
		allowedHosts: config.allowedHosts,
		blockedHosts: config.blockedHosts,
	});
	const url = buildSearchUrl(validatedBase.toString());
	url.searchParams.set("format", "json");
	url.searchParams.set("q", params.query);

	const categories = params.categories ?? config.defaultCategories;
	if (categories?.length) url.searchParams.set("categories", categories.join(","));
	const engines = params.engines ?? config.defaultEngines;
	if (engines?.length) url.searchParams.set("engines", engines.join(","));
	const language = params.language ?? config.defaultLanguage;
	if (language) url.searchParams.set("language", language);
	const timeRange = params.timeRange ?? config.defaultTimeRange;
	if (timeRange) url.searchParams.set("time_range", timeRange);
	const safesearch = params.safesearch ?? config.defaultSafesearch;
	url.searchParams.set("safesearch", SAFESEARCH_MAP[safesearch]);
	url.searchParams.set("pageno", String(params.page ?? 1));
	return url;
}

export async function fetchSearxng(config: ResolvedSearxngConfig, params: WebSearchParams, signal?: AbortSignal): Promise<{ response: SearxngResponse; requestUrl: URL }> {
	const requestUrl = await buildSearxngRequestUrl(config, params);
	const timeoutSignal = AbortSignal.timeout(config.timeoutMs);
	const combinedSignal = anySignal([signal, timeoutSignal]);

	let response: Response;
	try {
		response = await fetch(requestUrl, {
			method: "GET",
			headers: {
				Accept: "application/json",
				"User-Agent": config.userAgent,
			},
			redirect: "manual",
			signal: combinedSignal,
		});
	} catch (error) {
		if (signal?.aborted) throw new Error("Search cancelled");
		if (timeoutSignal.aborted) throw new Error(`SearXNG request timed out after ${config.timeoutMs}ms`);
		throw new Error(`SearXNG request failed: ${error instanceof Error ? error.message : String(error)}`);
	}

	if (response.status >= 300 && response.status < 400) {
		throw new Error(`SearXNG returned redirect HTTP ${response.status}; redirects are disabled for safety`);
	}
	if (!response.ok) {
		let body = "";
		try {
			body = (await response.text()).slice(0, 500);
		} catch {
			// ignore body read failures
		}
		throw new Error(`SearXNG returned HTTP ${response.status}${body ? `: ${body}` : ""}`);
	}

	let parsed: unknown;
	try {
		parsed = await response.json();
	} catch (error) {
		throw new Error(`SearXNG returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (!parsed || typeof parsed !== "object") throw new Error("SearXNG returned an invalid JSON shape");
	return { response: parsed as SearxngResponse, requestUrl };
}
