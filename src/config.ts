import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { CONFIG_DIR_NAME, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from "@earendil-works/pi-coding-agent";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ResolvedSearxngConfig, Safesearch, SearxngExtensionConfig, TimeRange } from "./types.js";

export const GLOBAL_CONFIG_PATH = join(homedir(), ".pi", "agent", "searxng.json");

export const DEFAULT_CONFIG = {
	maxResults: 10,
	maxBytes: DEFAULT_MAX_BYTES,
	maxLines: DEFAULT_MAX_LINES,
	timeoutMs: 10_000,
	defaultSafesearch: "moderate" as Safesearch,
	userAgent: "pi-searxng/0.1",
	allowHttp: false,
	allowLocalhost: true,
	allowPrivateNetwork: false,
	toolName: "web_search",
	fetchUrl: {
		enabled: false,
		maxBytes: DEFAULT_MAX_BYTES,
		maxLines: DEFAULT_MAX_LINES,
		timeoutMs: 10_000,
		allowHttp: false,
		allowLocalhost: false,
		allowPrivateNetwork: false,
	},
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJsonIfExists(path: string): Promise<SearxngExtensionConfig | undefined> {
	try {
		const text = await readFile(path, "utf8");
		const parsed = JSON.parse(text) as unknown;
		if (!isRecord(parsed)) throw new Error("config must be a JSON object");
		return parsed as SearxngExtensionConfig;
	} catch (error) {
		const nodeError = error as NodeJS.ErrnoException;
		if (nodeError.code === "ENOENT") return undefined;
		throw new Error(`Failed to read SearXNG config ${path}: ${error instanceof Error ? error.message : String(error)}`);
	}
}

function parseBool(value: string | undefined): boolean | undefined {
	if (value === undefined || value === "") return undefined;
	const normalized = value.trim().toLowerCase();
	if (["1", "true", "yes", "on"].includes(normalized)) return true;
	if (["0", "false", "no", "off"].includes(normalized)) return false;
	throw new Error(`Invalid boolean environment value: ${value}`);
}

function parseNumber(value: string | undefined, name: string, min: number, max: number): number | undefined {
	if (value === undefined || value === "") return undefined;
	const parsed = Number(value);
	if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new Error(`Invalid ${name}: expected ${min}-${max}, got ${value}`);
	return Math.floor(parsed);
}

function parseList(value: string | undefined): string[] | undefined {
	if (value === undefined || value.trim() === "") return undefined;
	const items = value.split(",").map((item) => item.trim()).filter(Boolean);
	return items.length > 0 ? items : undefined;
}

function parseSafesearch(value: string | undefined): Safesearch | undefined {
	if (value === undefined || value === "") return undefined;
	if (value === "off" || value === "moderate" || value === "strict") return value;
	throw new Error(`Invalid PI_SEARXNG_SAFESEARCH: ${value}`);
}

function parseTimeRange(value: string | undefined): TimeRange | undefined {
	if (value === undefined || value === "") return undefined;
	if (value === "day" || value === "month" || value === "year") return value;
	throw new Error(`Invalid PI_SEARXNG_TIME_RANGE: ${value}`);
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): SearxngExtensionConfig {
	const baseUrl = env.PI_SEARXNG_URL ?? env.SEARXNG_URL;
	return compactConfig({
		baseUrl,
		defaultLanguage: env.PI_SEARXNG_LANGUAGE,
		defaultCategories: parseList(env.PI_SEARXNG_CATEGORIES),
		defaultEngines: parseList(env.PI_SEARXNG_ENGINES),
		defaultSafesearch: parseSafesearch(env.PI_SEARXNG_SAFESEARCH),
		defaultTimeRange: parseTimeRange(env.PI_SEARXNG_TIME_RANGE),
		maxResults: parseNumber(env.PI_SEARXNG_MAX_RESULTS, "PI_SEARXNG_MAX_RESULTS", 1, 50),
		maxBytes: parseNumber(env.PI_SEARXNG_MAX_BYTES, "PI_SEARXNG_MAX_BYTES", 1024, 2_000_000),
		maxLines: parseNumber(env.PI_SEARXNG_MAX_LINES, "PI_SEARXNG_MAX_LINES", 1, 100_000),
		timeoutMs: parseNumber(env.PI_SEARXNG_TIMEOUT_MS, "PI_SEARXNG_TIMEOUT_MS", 100, 120_000),
		userAgent: env.PI_SEARXNG_USER_AGENT,
		allowHttp: parseBool(env.PI_SEARXNG_ALLOW_HTTP),
		allowLocalhost: parseBool(env.PI_SEARXNG_ALLOW_LOCALHOST),
		allowPrivateNetwork: parseBool(env.PI_SEARXNG_ALLOW_PRIVATE_NETWORK),
		allowedHosts: parseList(env.PI_SEARXNG_ALLOWED_HOSTS),
		blockedHosts: parseList(env.PI_SEARXNG_BLOCKED_HOSTS),
		toolName: env.PI_SEARXNG_TOOL_NAME,
		fetchUrl: compactConfig({
			enabled: parseBool(env.PI_SEARXNG_FETCH_URL),
			allowHttp: parseBool(env.PI_SEARXNG_FETCH_URL_ALLOW_HTTP),
			allowLocalhost: parseBool(env.PI_SEARXNG_FETCH_URL_ALLOW_LOCALHOST),
			allowPrivateNetwork: parseBool(env.PI_SEARXNG_FETCH_URL_ALLOW_PRIVATE_NETWORK),
			maxBytes: parseNumber(env.PI_SEARXNG_FETCH_URL_MAX_BYTES, "PI_SEARXNG_FETCH_URL_MAX_BYTES", 1024, 2_000_000),
			maxLines: parseNumber(env.PI_SEARXNG_FETCH_URL_MAX_LINES, "PI_SEARXNG_FETCH_URL_MAX_LINES", 1, 100_000),
			timeoutMs: parseNumber(env.PI_SEARXNG_FETCH_URL_TIMEOUT_MS, "PI_SEARXNG_FETCH_URL_TIMEOUT_MS", 100, 120_000),
			allowedHosts: parseList(env.PI_SEARXNG_FETCH_URL_ALLOWED_HOSTS),
			blockedHosts: parseList(env.PI_SEARXNG_FETCH_URL_BLOCKED_HOSTS),
		}),
	});
}

function compactConfig<T extends Record<string, unknown>>(input: T): T {
	const output: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(input)) {
		if (value !== undefined) output[key] = value;
	}
	return output as T;
}

function mergeConfig(base: SearxngExtensionConfig, override: SearxngExtensionConfig | undefined): SearxngExtensionConfig {
	if (!override) return base;
	return {
		...base,
		...override,
		fetchUrl: {
			...(base.fetchUrl ?? {}),
			...(override.fetchUrl ?? {}),
		},
	};
}

function validateResolved(config: SearxngExtensionConfig): ResolvedSearxngConfig {
	if (!config.baseUrl || typeof config.baseUrl !== "string") {
		throw new Error("SearXNG is not configured. Set PI_SEARXNG_URL or create ~/.pi/agent/searxng.json.");
	}
	const maxResults = clampInteger(config.maxResults, 1, 50, "maxResults");
	const maxBytes = clampInteger(config.maxBytes, 1024, 2_000_000, "maxBytes");
	const maxLines = clampInteger(config.maxLines, 1, 100_000, "maxLines");
	const timeoutMs = clampInteger(config.timeoutMs, 100, 120_000, "timeoutMs");
	const fetchUrl = config.fetchUrl ?? {};
	return {
		baseUrl: config.baseUrl,
		defaultLanguage: config.defaultLanguage,
		defaultCategories: cleanList(config.defaultCategories),
		defaultEngines: cleanList(config.defaultEngines),
		defaultSafesearch: config.defaultSafesearch ?? DEFAULT_CONFIG.defaultSafesearch,
		defaultTimeRange: config.defaultTimeRange,
		maxResults,
		maxBytes,
		maxLines,
		timeoutMs,
		userAgent: config.userAgent ?? DEFAULT_CONFIG.userAgent,
		allowHttp: config.allowHttp ?? DEFAULT_CONFIG.allowHttp,
		allowLocalhost: config.allowLocalhost ?? DEFAULT_CONFIG.allowLocalhost,
		allowPrivateNetwork: config.allowPrivateNetwork ?? DEFAULT_CONFIG.allowPrivateNetwork,
		allowedHosts: cleanList(config.allowedHosts),
		blockedHosts: cleanList(config.blockedHosts),
		toolName: config.toolName ?? DEFAULT_CONFIG.toolName,
		fetchUrl: {
			enabled: fetchUrl.enabled ?? DEFAULT_CONFIG.fetchUrl.enabled,
			maxBytes: clampInteger(fetchUrl.maxBytes ?? DEFAULT_CONFIG.fetchUrl.maxBytes, 1024, 2_000_000, "fetchUrl.maxBytes"),
			maxLines: clampInteger(fetchUrl.maxLines ?? DEFAULT_CONFIG.fetchUrl.maxLines, 1, 100_000, "fetchUrl.maxLines"),
			timeoutMs: clampInteger(fetchUrl.timeoutMs ?? DEFAULT_CONFIG.fetchUrl.timeoutMs, 100, 120_000, "fetchUrl.timeoutMs"),
			allowHttp: fetchUrl.allowHttp ?? DEFAULT_CONFIG.fetchUrl.allowHttp,
			allowLocalhost: fetchUrl.allowLocalhost ?? DEFAULT_CONFIG.fetchUrl.allowLocalhost,
			allowPrivateNetwork: fetchUrl.allowPrivateNetwork ?? DEFAULT_CONFIG.fetchUrl.allowPrivateNetwork,
			allowedHosts: cleanList(fetchUrl.allowedHosts),
			blockedHosts: cleanList(fetchUrl.blockedHosts),
		},
	};
}

function clampInteger(value: unknown, min: number, max: number, name: string): number {
	if (!Number.isFinite(value) || typeof value !== "number" || value < min || value > max) throw new Error(`Invalid ${name}: expected ${min}-${max}`);
	return Math.floor(value);
}

function cleanList(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const items = value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean);
	return items.length > 0 ? items : undefined;
}

export async function resolveConfig(ctx: Pick<ExtensionContext, "cwd" | "isProjectTrusted">, env: NodeJS.ProcessEnv = process.env): Promise<ResolvedSearxngConfig> {
	let merged: SearxngExtensionConfig = mergeConfig(DEFAULT_CONFIG, await readJsonIfExists(GLOBAL_CONFIG_PATH));
	if (ctx.isProjectTrusted()) {
		const projectConfigPath = join(ctx.cwd, CONFIG_DIR_NAME, "searxng.json");
		merged = mergeConfig(merged, await readJsonIfExists(projectConfigPath));
	}
	merged = mergeConfig(merged, configFromEnv(env));
	return validateResolved(merged);
}

export function resolveConfigFromObjects(...configs: Array<SearxngExtensionConfig | undefined>): ResolvedSearxngConfig {
	let merged: SearxngExtensionConfig = DEFAULT_CONFIG;
	for (const config of configs) merged = mergeConfig(merged, config);
	return validateResolved(merged);
}
