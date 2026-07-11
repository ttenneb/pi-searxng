import { describe, expect, it } from "vitest";
import { configFromEnv, resolveConfigFromObjects } from "../src/config.js";

describe("config", () => {
	it("parses environment variables", () => {
		const config = configFromEnv({
			PI_SEARXNG_URL: "https://search.example.com",
			PI_SEARXNG_MAX_RESULTS: "7",
			PI_SEARXNG_CATEGORIES: "general, news",
			PI_SEARXNG_ALLOW_HTTP: "true",
			PI_SEARXNG_FETCH_URL: "1",
		});
		expect(config.baseUrl).toBe("https://search.example.com");
		expect(config.maxResults).toBe(7);
		expect(config.defaultCategories).toEqual(["general", "news"]);
		expect(config.allowHttp).toBe(true);
		expect(config.fetchUrl?.enabled).toBe(true);
	});

	it("lets later configs override earlier configs", () => {
		const config = resolveConfigFromObjects(
			{ baseUrl: "https://global.example.com", maxResults: 5 },
			{ baseUrl: "https://project.example.com" },
			{ maxResults: 3 },
		);
		expect(config.baseUrl).toBe("https://project.example.com");
		expect(config.maxResults).toBe(3);
	});

	it("requires baseUrl", () => {
		expect(() => resolveConfigFromObjects()).toThrow(/not configured/);
	});
});
