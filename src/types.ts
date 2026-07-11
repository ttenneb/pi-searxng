import type { TruncationResult } from "@earendil-works/pi-coding-agent";

export type Safesearch = "off" | "moderate" | "strict";
export type TimeRange = "day" | "month" | "year";

export interface FetchUrlConfig {
	enabled?: boolean;
	maxBytes?: number;
	maxLines?: number;
	timeoutMs?: number;
	allowedHosts?: string[];
	blockedHosts?: string[];
	allowHttp?: boolean;
	allowLocalhost?: boolean;
	allowPrivateNetwork?: boolean;
}

export interface SearxngExtensionConfig {
	baseUrl?: string;
	defaultLanguage?: string;
	defaultCategories?: string[];
	defaultEngines?: string[];
	defaultSafesearch?: Safesearch;
	defaultTimeRange?: TimeRange;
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
	fetchUrl?: FetchUrlConfig;
	toolName?: string;
}

export interface ResolvedSearxngConfig extends Required<Omit<SearxngExtensionConfig, "baseUrl" | "defaultLanguage" | "defaultCategories" | "defaultEngines" | "defaultTimeRange" | "allowedHosts" | "blockedHosts" | "fetchUrl">> {
	baseUrl: string;
	defaultLanguage?: string;
	defaultCategories?: string[];
	defaultEngines?: string[];
	defaultTimeRange?: TimeRange;
	allowedHosts?: string[];
	blockedHosts?: string[];
	fetchUrl: Required<Omit<FetchUrlConfig, "allowedHosts" | "blockedHosts">> & Pick<FetchUrlConfig, "allowedHosts" | "blockedHosts">;
}

export interface WebSearchParams {
	query: string;
	categories?: string[];
	engines?: string[];
	language?: string;
	timeRange?: TimeRange;
	safesearch?: Safesearch;
	page?: number;
	maxResults?: number;
}

export interface SearxngResponse {
	query?: string;
	number_of_results?: number;
	results?: SearxngRawResult[];
	answers?: string[];
	corrections?: string[];
	suggestions?: string[];
	infoboxes?: unknown[];
	unresponsive_engines?: unknown[];
}

export interface SearxngRawResult {
	title?: unknown;
	url?: unknown;
	content?: unknown;
	engine?: unknown;
	engines?: unknown;
	category?: unknown;
	score?: unknown;
	publishedDate?: unknown;
	parsed_url?: unknown;
	template?: unknown;
	img_src?: unknown;
	thumbnail?: unknown;
}

export interface WebSearchResult {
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

export interface WebSearchDetails {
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

export interface FetchUrlParams {
	url: string;
	maxBytes?: number;
}

export interface FetchUrlDetails {
	url: string;
	status: number;
	contentType?: string;
	bytes: number;
	truncation?: TruncationResult;
}
