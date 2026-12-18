import { type TestContext, test } from "node:test";

import { Schema } from "effect";

import {
	isLanguage,
	isLinkResource,
	linkId,
	linkUri,
	linkUriOf,
} from "./locate.ts";

test("index link uris", async (t: TestContext) => {
	await t.test("round-trip identifiers", (t: TestContext) => {
		const uri = linkUri("entity-brand", "41423942");
		t.assert.strictEqual(uri, "entity:brand:41423942");
		t.assert.strictEqual(linkId(uri), "41423942");
		t.assert.strictEqual(
			linkUri("trait-device", "v1-fitting"),
			"trait:device:v1-fitting",
		);
	});

	await t.test("constrained to their resource", (t: TestContext) => {
		const is = Schema.is(linkUriOf("entity-category"));
		t.assert.ok(is("entity:category:fan"));
		for (const uri of [
			"entity:brand:fan",
			"trait:category:fan",
			"entity:category:",
			"category:fan",
		]) {
			t.assert.ok(!is(uri), uri);
		}
	});

	await t.test("resources", (t: TestContext) => {
		t.assert.ok(isLinkResource("trait-device"));
		t.assert.ok(!isLinkResource("csa-vendor"));
		t.assert.ok(!isLinkResource("none"));
	});
});

test("index languages", (t: TestContext) => {
	for (const tag of ["en", "de-CH", "zh-Hant-TW"]) {
		t.assert.ok(isLanguage(tag), tag);
	}
	// non-canonical or malformed
	for (const tag of ["eng", "de-ch", "EN", "en_US", "x", ""]) {
		t.assert.ok(!isLanguage(tag), tag);
	}
});
