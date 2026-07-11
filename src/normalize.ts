import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatSize, truncateHead } from "@earendil-works/pi-coding-agent";
import type { ResolvedSearxngConfig, SearxngResponse, WebSearchDetails, WebSearchResult } from "./types.js";

function asString(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const strings = value.filter((item): item is string => typeof item === "string").map((item) => collapseWhitespace(item)).filter(Boolean);
	return strings.length > 0 ? strings : undefined;
}

function collapseWhitespace(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

function safeUrl(raw: unknown): string | undefined {
	if (typeof raw !== "string") return undefined;
	try {
		const url = new URL(raw);
		if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
		url.username = "";
		url.password = "";
		url.hash = "";
		return url.toString();
	} catch {
		return undefined;
	}
}

function fallbackTitle(url: string): string {
	const parsed = new URL(url);
	return `${parsed.hostname}${parsed.pathname === "/" ? "" : parsed.pathname}`;
}

export function normalizeResults(response: SearxngResponse, maxResults: number): WebSearchResult[] {
	const rawResults = Array.isArray(response.results) ? response.results : [];
	const seen = new Set<string>();
	const normalized: WebSearchResult[] = [];

	for (const raw of rawResults) {
		const url = safeUrl(raw.url);
		if (!url || seen.has(url)) continue;
		seen.add(url);
		const title = collapseWhitespace(asString(raw.title) ?? "") || fallbackTitle(url);
		const snippet = collapseWhitespace(asString(raw.content) ?? "");
		const engines = asStringArray(raw.engines);
		const engine = collapseWhitespace(asString(raw.engine) ?? "") || (engines ? engines.join(", ") : undefined);
		const category = collapseWhitespace(asString(raw.category) ?? "");
		const publishedDate = collapseWhitespace(asString(raw.publishedDate) ?? "");
		const score = typeof raw.score === "number" && Number.isFinite(raw.score) ? raw.score : undefined;

		const result: WebSearchResult = {
			rank: normalized.length + 1,
			title,
			url,
		};
		if (snippet) result.snippet = snippet.length > 1000 ? `${snippet.slice(0, 997)}...` : snippet;
		if (engine) result.engine = engine;
		if (engines) result.engines = engines;
		if (category) result.category = category;
		if (score !== undefined) result.score = score;
		if (publishedDate) result.publishedDate = publishedDate;
		normalized.push(result);
		if (normalized.length >= maxResults) break;
	}

	return normalized;
}

function cleanStrings(value: unknown): string[] | undefined {
	return asStringArray(value);
}

export function buildSearchText(query: string, details: WebSearchDetails): string {
	const lines: string[] = [];
	if (details.results.length === 0) {
		lines.push(`No search results found for: "${query}"`);
	} else {
		lines.push(`Search results for: "${query}"`, "");
		for (const result of details.results) {
			lines.push(`${result.rank}. ${result.title}`);
			lines.push(`   URL: ${result.url}`);
			const sourceParts: string[] = [];
			if (result.engine) sourceParts.push(`Source: ${result.engine}`);
			if (result.category) sourceParts.push(`Category: ${result.category}`);
			if (result.score !== undefined) sourceParts.push(`Score: ${result.score}`);
			if (result.publishedDate) sourceParts.push(`Published: ${result.publishedDate}`);
			if (sourceParts.length > 0) lines.push(`   ${sourceParts.join(" | ")}`);
			if (result.snippet) lines.push(`   Snippet: ${result.snippet}`);
			lines.push("");
		}
	}

	if (details.answers?.length) {
		lines.push("Answers:");
		for (const answer of details.answers) lines.push(`- ${answer}`);
		lines.push("");
	}
	if (details.corrections?.length) {
		lines.push("Corrections:");
		for (const correction of details.corrections) lines.push(`- ${correction}`);
		lines.push("");
	}
	if (details.suggestions?.length) {
		lines.push("Suggestions:");
		for (const suggestion of details.suggestions) lines.push(`- ${suggestion}`);
		lines.push("");
	}
	if (details.unresponsiveEngines?.length) {
		lines.push(`Unresponsive engines: ${details.unresponsiveEngines.length}`);
	}

	return lines.join("\n").trimEnd();
}

export async function normalizeSearchResponse(query: string, requestUrlHost: string, response: SearxngResponse, config: ResolvedSearxngConfig, maxResults: number): Promise<{ text: string; details: WebSearchDetails }> {
	const results = normalizeResults(response, maxResults);
	const details: WebSearchDetails = {
		query,
		requestUrlHost,
		resultCount: typeof response.number_of_results === "number" ? response.number_of_results : results.length,
		returnedResults: results.length,
		results,
	};
	const answers = cleanStrings(response.answers);
	const corrections = cleanStrings(response.corrections);
	const suggestions = cleanStrings(response.suggestions);
	if (answers) details.answers = answers;
	if (corrections) details.corrections = corrections;
	if (suggestions) details.suggestions = suggestions;
	if (Array.isArray(response.unresponsive_engines) && response.unresponsive_engines.length > 0) details.unresponsiveEngines = response.unresponsive_engines;

	let text = buildSearchText(query, details);
	const truncation = truncateHead(text, { maxBytes: config.maxBytes, maxLines: config.maxLines });
	if (truncation.truncated) {
		const tempDir = await mkdtemp(join(tmpdir(), "pi-searxng-"));
		const tempFile = join(tempDir, "search.txt");
		await writeFile(tempFile, text, "utf8");
		details.truncation = truncation;
		details.fullOutputPath = tempFile;
		text = `${truncation.content}\n\n[Output truncated: showing ${truncation.outputLines} of ${truncation.totalLines} lines (${formatSize(truncation.outputBytes)} of ${formatSize(truncation.totalBytes)}). Full output saved to: ${tempFile}]`;
	}

	return { text, details };
}
