import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveConfigFromObjects } from "../src/config.js";
import { buildSearxngRequestUrl, fetchSearxng } from "../src/searxng.js";

afterEach(() => vi.restoreAllMocks());

describe("searxng", () => {
	it("builds SearXNG query parameters", async () => {
		const config = resolveConfigFromObjects({ baseUrl: "https://search.example.com/searx", defaultSafesearch: "strict" });
		const url = await buildSearxngRequestUrl(config, { query: "pi agent", categories: ["general"], engines: ["duck"], language: "en", timeRange: "day", page: 2 });
		expect(url.pathname).toBe("/searx/search");
		expect(url.searchParams.get("q")).toBe("pi agent");
		expect(url.searchParams.get("format")).toBe("json");
		expect(url.searchParams.get("categories")).toBe("general");
		expect(url.searchParams.get("engines")).toBe("duck");
		expect(url.searchParams.get("language")).toBe("en");
		expect(url.searchParams.get("time_range")).toBe("day");
		expect(url.searchParams.get("safesearch")).toBe("2");
		expect(url.searchParams.get("pageno")).toBe("2");
	});

	it("fetches and parses JSON", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ results: [] }), { status: 200, headers: { "content-type": "application/json" } })));
		const config = resolveConfigFromObjects({ baseUrl: "https://search.example.com" });
		const { response } = await fetchSearxng(config, { query: "test" });
		expect(response.results).toEqual([]);
	});

	it("reports HTTP errors", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => new Response("forbidden", { status: 403 })));
		const config = resolveConfigFromObjects({ baseUrl: "https://search.example.com" });
		await expect(fetchSearxng(config, { query: "test" })).rejects.toThrow(/HTTP 403/);
	});
});
