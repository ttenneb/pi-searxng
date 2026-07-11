import { describe, expect, it } from "vitest";
import { htmlToText } from "../src/fetch-url.js";

describe("fetch-url", () => {
	it("extracts simple text from html", () => {
		expect(htmlToText("<html><script>bad()</script><h1>Hello</h1><p>A &amp; B</p></html>")).toBe("Hello\nA & B");
	});
});
