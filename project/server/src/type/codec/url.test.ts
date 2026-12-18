import { type TestContext, test } from "node:test";

import { Schema } from "effect";

import { Url } from "./url.ts";

const isUrl = Schema.is(Url);

test("url", async (t: TestContext) => {
	await t.test("accepts http(s) urls with a dotted host", (t: TestContext) => {
		for (const url of [
			"https://example.com",
			"http://example.com",
			"http://www.example.co.uk:8080/a/b.pdf?c=d#e",
			"https://example.com?a",
			"https://example.com#a",
			"https://example.com/",
			"https://sub-domain.example-site.com/a-b",
			"https://192.168.0.1:8123",
		]) {
			t.assert.ok(isUrl(url), url);
		}
	});

	await t.test("rejects anything else", (t: TestContext) => {
		for (const url of [
			"",
			"N/A",
			"www.example.com",
			"ftp://example.com",
			"https://example",
			"https://.example.com",
			"https://example..com",
			"https://example.com:",
			"https://example.com:port",
			"https://example.com/a b",
			"https://example.com\n",
			" https://example.com",
			"see https://example.com",
		]) {
			t.assert.ok(!isUrl(url), JSON.stringify(url));
		}
	});
});
