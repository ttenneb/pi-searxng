import { describe, expect, it } from "vitest";
import { normalizeResults, normalizeSearchResponse } from "../src/normalize.js";
import { resolveConfigFromObjects } from "../src/config.js";

describe("normalize", () => {
	it("skips malformed results and deduplicates URLs", () => {
		const results = normalizeResults({
			results: [
				{ title: " A ", url: "https://example.com/a#frag", content: " hello   world ", engine: "duck" },
				{ title: "dupe", url: "https://example.com/a" },
				{ title: "bad", url: "not a url" },
			],
		}, 10);
		expect(results).toHaveLength(1);
		expect(results[0]).toMatchObject({ rank: 1, title: "A", url: "https://example.com/a", snippet: "hello world", engine: "duck" });
	});

	it("formats empty results", async () => {
		const config = resolveConfigFromObjects({ baseUrl: "https://search.example.com" });
		const { text, details } = await normalizeSearchResponse("nothing", "search.example.com", { results: [] }, config, 10);
		expect(text).toContain("No search results found");
		expect(details.returnedResults).toBe(0);
	});

	it("truncates long output", async () => {
		const config = resolveConfigFromObjects({ baseUrl: "https://search.example.com", maxBytes: 1024, maxLines: 5 });
		const { text, details } = await normalizeSearchResponse("q", "search.example.com", {
			results: Array.from({ length: 10 }, (_, i) => ({ title: `Title ${i}`, url: `https://example.com/${i}`, content: "x".repeat(100) })),
		}, config, 10);
		expect(text).toContain("Output truncated");
		expect(details.truncation?.truncated).toBe(true);
		expect(details.fullOutputPath).toBeTruthy();
	});
});
