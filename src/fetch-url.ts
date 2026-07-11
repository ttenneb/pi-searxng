import { formatSize, truncateHead } from "@earendil-works/pi-coding-agent";
import type { FetchUrlDetails, FetchUrlParams, ResolvedSearxngConfig } from "./types.js";
import { anySignal } from "./searxng.js";
import { validateUrl } from "./security.js";

const ALLOWED_CONTENT_TYPES = ["text/html", "text/plain", "application/json", "application/xml", "text/xml"];

function isAllowedContentType(contentType: string | null): boolean {
	if (!contentType) return true;
	const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
	return ALLOWED_CONTENT_TYPES.includes(normalized) || normalized.endsWith("+json") || normalized.endsWith("+xml");
}

function decodeEntities(text: string): string {
	return text
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/gi, "'")
		.replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
		.replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)));
}

export function htmlToText(html: string): string {
	return decodeEntities(
		html
			.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
			.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
			.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
			.replace(/<br\s*\/?>/gi, "\n")
			.replace(/<\/p>/gi, "\n")
			.replace(/<\/h[1-6]>/gi, "\n")
			.replace(/<[^>]+>/g, " ")
	)
		.split("\n")
		.map((line) => line.replace(/[ \t]+/g, " ").trim())
		.filter(Boolean)
		.join("\n");
}

export async function fetchUrl(config: ResolvedSearxngConfig, params: FetchUrlParams, signal?: AbortSignal): Promise<{ text: string; details: FetchUrlDetails }> {
	if (!config.fetchUrl.enabled) throw new Error("fetch_url is disabled. Enable fetchUrl.enabled in SearXNG config to use it.");
	const url = await validateUrl(params.url, {
		allowHttp: config.fetchUrl.allowHttp,
		allowLocalhost: config.fetchUrl.allowLocalhost,
		allowPrivateNetwork: config.fetchUrl.allowPrivateNetwork,
		allowedHosts: config.fetchUrl.allowedHosts,
		blockedHosts: config.fetchUrl.blockedHosts,
		resolveDns: true,
	});
	const timeoutSignal = AbortSignal.timeout(config.fetchUrl.timeoutMs);
	const combinedSignal = anySignal([signal, timeoutSignal]);

	let response: Response;
	try {
		response = await fetch(url, {
			method: "GET",
			headers: { Accept: "text/html,text/plain,application/json,application/xml;q=0.9,*/*;q=0.1", "User-Agent": config.userAgent },
			redirect: "manual",
			signal: combinedSignal,
		});
	} catch (error) {
		if (signal?.aborted) throw new Error("Fetch cancelled");
		if (timeoutSignal.aborted) throw new Error(`fetch_url timed out after ${config.fetchUrl.timeoutMs}ms`);
		throw new Error(`fetch_url failed: ${error instanceof Error ? error.message : String(error)}`);
	}

	if (response.status >= 300 && response.status < 400) throw new Error(`fetch_url returned redirect HTTP ${response.status}; redirects are disabled for safety`);
	if (!response.ok) throw new Error(`fetch_url returned HTTP ${response.status}`);
	const contentType = response.headers.get("content-type") ?? undefined;
	if (!isAllowedContentType(contentType ?? null)) throw new Error(`fetch_url blocked content type: ${contentType}`);

	const raw = await response.text();
	const body = contentType?.toLowerCase().includes("html") ? htmlToText(raw) : raw;
	const maxBytes = Math.min(params.maxBytes ?? config.fetchUrl.maxBytes, config.fetchUrl.maxBytes);
	const truncation = truncateHead(body, { maxBytes, maxLines: config.fetchUrl.maxLines });
	let text = truncation.content;
	const details: FetchUrlDetails = { url: url.toString(), status: response.status, bytes: Buffer.byteLength(body, "utf8") };
	if (contentType) details.contentType = contentType;
	if (truncation.truncated) {
		details.truncation = truncation;
		text += `\n\n[Output truncated: showing ${truncation.outputLines} of ${truncation.totalLines} lines (${formatSize(truncation.outputBytes)} of ${formatSize(truncation.totalBytes)}).]`;
	}
	return { text, details };
}
