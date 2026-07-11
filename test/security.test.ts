import { describe, expect, it } from "vitest";
import { buildSearchUrl, validateUrl } from "../src/security.js";

describe("security", () => {
	it("rejects embedded credentials", async () => {
		await expect(validateUrl("https://user:pass@example.com")).rejects.toThrow(/credentials/);
	});

	it("rejects http unless allowed", async () => {
		await expect(validateUrl("http://example.com")).rejects.toThrow(/HTTP/);
		await expect(validateUrl("http://example.com", { allowHttp: true })).resolves.toBeInstanceOf(URL);
	});

	it("rejects localhost unless allowed", async () => {
		await expect(validateUrl("https://127.0.0.1", { allowHttp: true })).rejects.toThrow(/Localhost/);
		await expect(validateUrl("https://127.0.0.1", { allowLocalhost: true })).resolves.toBeInstanceOf(URL);
	});

	it("rejects private IPs by default", async () => {
		await expect(validateUrl("https://192.168.1.10")).rejects.toThrow(/Private/);
		await expect(validateUrl("https://192.168.1.10", { allowPrivateNetwork: true })).resolves.toBeInstanceOf(URL);
	});

	it("honors host allow/block lists", async () => {
		await expect(validateUrl("https://example.com", { allowedHosts: ["example.com"] })).resolves.toBeInstanceOf(URL);
		await expect(validateUrl("https://example.org", { allowedHosts: ["example.com"] })).rejects.toThrow(/allowedHosts/);
		await expect(validateUrl("https://example.com", { blockedHosts: ["example.com"] })).rejects.toThrow(/blocked/);
	});

	it("builds search URL relative to base path", () => {
		expect(buildSearchUrl("https://example.com").toString()).toBe("https://example.com/search");
		expect(buildSearchUrl("https://example.com/searxng/").toString()).toBe("https://example.com/searxng/search");
	});
});
