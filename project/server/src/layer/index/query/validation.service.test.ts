import { type TestContext, test } from "node:test";

import {
	type IndexValidationDefinition,
	indexValidationChange,
	indexValidationContent,
	indexValidationDefinition,
	indexValidationEntityIssues,
	indexValidationEntityTargets,
	indexValidationFile,
	indexValidationLayoutChange,
	indexValidationPointer,
	indexValidationReferenceIssues,
	indexValidationTranslations,
} from "./validation.service.ts";

const community = { kind: "community" } as const;

const decoded = (definition: unknown): IndexValidationDefinition => {
	const result = indexValidationDefinition(definition, "/definition");
	if ("issues" in result) {
		throw new Error(JSON.stringify(result.issues));
	}
	return result.definition;
};

/** `[path, code]` of issues of `content` against `definition` */
const issues = (
	definition: unknown,
	content: unknown,
	language?: string,
): [string, string][] =>
	indexValidationContent(decoded(definition), { language, content }).issues.map(
		({ path, code }) => [path, code],
	);

test("index validation pointer", (t: TestContext) => {
	t.assert.strictEqual(
		indexValidationPointer("/content", "values", 0),
		"/content/values/0",
	);
	t.assert.strictEqual(indexValidationPointer("", "a/b", "c~d"), "/a~1b/c~0d");
});

test("index validation definition", async (t: TestContext) => {
	await t.test("accepts each type", (t: TestContext) => {
		for (const definition of [
			{ $schema: "../../../schemas/trait-definition.json", type: "toggle" },
			{
				type: "number",
				unit: "mm",
				pattern: { step: 1, bounds: { min: 0 } },
			},
			{ type: "range", pattern: { bounds: { min: 0, max: 100 } } },
			{
				type: "text",
				translated: true,
				pattern: { regex: "^https://", kind: "whole", length: { max: 10 } },
			},
			{
				type: "picker",
				resource: { type: "none" },
				options: [{ id: "a" }, { id: "b-c" }],
				pattern: { multiple: true },
			},
			{ type: "picker", resource: { type: "external", id: "csa-vendor" } },
			{ type: "picker", resource: { type: "internal", id: "entity-brand" } },
		]) {
			t.assert.ok(
				"definition" in indexValidationDefinition(definition, "/definition"),
				JSON.stringify(definition),
			);
		}
	});

	await t.test("points at what's invalid", (t: TestContext) => {
		const paths = (definition: unknown) => {
			const result = indexValidationDefinition(definition, "/definition");
			return "issues" in result
				? result.issues.map(({ path, code }) => [path, code])
				: [];
		};

		t.assert.deepStrictEqual(paths({ type: "photos" }), [
			["/definition/type", "definition"],
		]);
		t.assert.deepStrictEqual(paths({ type: "toggle", unit: "mm" }), [
			["/definition/unit", "definition"],
		]);
		t.assert.deepStrictEqual(paths({ type: "number", pattern: { step: 0 } }), [
			["/definition/pattern/step", "definition"],
		]);
		t.assert.deepStrictEqual(
			paths({ type: "text", pattern: { kind: "whole" } }),
			[["/definition/pattern/kind", "definition"]],
		);
		t.assert.deepStrictEqual(paths({ type: "text", pattern: { regex: "(" } }), [
			["/definition/pattern/regex", "definition"],
		]);
		t.assert.deepStrictEqual(
			paths({ type: "picker", resource: { type: "none" } }),
			[["/definition/options", "definition"]],
			"options required by static pickers",
		);
		t.assert.deepStrictEqual(
			paths({
				type: "picker",
				resource: { type: "external", id: "csa-vendor" },
				options: [{ id: "a" }],
			}),
			[["/definition/options", "definition"]],
			"options rejected otherwise",
		);
		t.assert.deepStrictEqual(
			paths({
				type: "picker",
				resource: { type: "none" },
				options: [{ id: "a" }, { id: "a" }],
			}),
			[["/definition/options/1/id", "definition"]],
		);
	});
});

test("index validation content", async (t: TestContext) => {
	await t.test("lays out as the encoding demands", (t: TestContext) => {
		t.assert.deepStrictEqual(
			issues({ type: "toggle" }, { value: true, source: community }),
			[],
		);
		t.assert.deepStrictEqual(
			issues({ type: "toggle" }, { values: [true], source: community }),
			[
				["/content/values", "malformed"],
				["/content/value", "malformed"],
			],
		);
		t.assert.deepStrictEqual(
			issues(
				{
					type: "picker",
					resource: { type: "internal", id: "entity-category" },
					pattern: { multiple: true },
				},
				{ link: "entity:category:bulb", source: community },
			),
			[
				["/content/link", "malformed"],
				["/content/links", "malformed"],
			],
		);
	});

	await t.test("checks sources", (t: TestContext) => {
		t.assert.deepStrictEqual(issues({ type: "toggle" }, { value: true }), [
			["/content/source", "source"],
		]);
		t.assert.deepStrictEqual(
			issues({ type: "toggle" }, { value: true, source: { kind: "guess" } }),
			[["/content/source/kind", "source"]],
		);
		t.assert.deepStrictEqual(
			issues(
				{ type: "toggle" },
				{ value: true, source: { kind: "database", value: 1 } },
			),
			[["/content/source/value", "source"]],
		);
		t.assert.deepStrictEqual(
			issues(
				{ type: "toggle" },
				{ value: true, source: { kind: "community", url: "nowhere" } },
			),
			[["/content/source/url", "source"]],
		);
		t.assert.deepStrictEqual(
			issues(
				{ type: "toggle" },
				{ value: true, source: { kind: "inferred", url: "https://a.b" } },
			),
			[["/content/source/url", "source"]],
		);
	});

	await t.test("checks languages", (t: TestContext) => {
		const translated = { type: "text", translated: true };
		const content = { value: "Bulb", source: community };

		t.assert.deepStrictEqual(issues(translated, content, "de-CH"), []);
		t.assert.deepStrictEqual(issues(translated, content), [
			["/language", "language"],
		]);
		t.assert.deepStrictEqual(issues(translated, content, "de-ch"), [
			["/language", "language"],
		]);
		t.assert.deepStrictEqual(issues({ type: "text" }, content, "en"), [
			["/language", "language"],
		]);
	});

	await t.test("checks numbers", (t: TestContext) => {
		const definition = {
			type: "number",
			pattern: { step: 0.5, bounds: { min: 1, max: 10 } },
		};
		const value = (value: unknown) =>
			issues(definition, { value, source: community });

		t.assert.deepStrictEqual(value(2.5), []);
		t.assert.deepStrictEqual(value(0.5), [["/content/value", "bounds"]]);
		t.assert.deepStrictEqual(value(2.25), [["/content/value", "step"]]);
		t.assert.deepStrictEqual(value("2"), [["/content/value", "type"]]);
		t.assert.deepStrictEqual(
			issues(
				{ type: "number", pattern: { step: 0.1 } },
				{ value: 0.3, source: community },
			),
			[],
			"despite floating point",
		);
	});

	await t.test("checks ranges", (t: TestContext) => {
		const definition = {
			type: "range",
			pattern: { bounds: { min: 0, max: 100 } },
		};
		const value = (value: unknown) =>
			issues(definition, { value, source: community });

		t.assert.deepStrictEqual(value({ min: 10, max: 90 }), []);
		t.assert.deepStrictEqual(value({ max: 90 }), [], "either side open");
		t.assert.deepStrictEqual(value({}), [["/content/value", "malformed"]]);
		t.assert.deepStrictEqual(value({ min: 90, max: 10 }), [
			["/content/value", "order"],
		]);
		t.assert.deepStrictEqual(value({ min: -1, mid: 5 }), [
			["/content/value/mid", "malformed"],
			["/content/value/min", "bounds"],
		]);
	});

	await t.test("checks text", (t: TestContext) => {
		const definition = {
			type: "text",
			pattern: { regex: "https://", length: { max: 12 } },
		};
		const value = (value: unknown) =>
			issues(definition, { value, source: community });

		t.assert.deepStrictEqual(value("https://a.b"), []);
		t.assert.deepStrictEqual(value("see https://"), [], "unanchored");
		t.assert.deepStrictEqual(value("https://a\nb"), [
			["/content/value", "multiline"],
		]);
		t.assert.deepStrictEqual(value("https://a.b.c.d"), [
			["/content/value", "length"],
		]);
		t.assert.deepStrictEqual(value("http://a"), [["/content/value", "regex"]]);
		t.assert.deepStrictEqual(
			issues(
				{ type: "text", pattern: { regex: "https://", kind: "whole" } },
				{ value: "see https://", source: community },
			),
			[["/content/value", "regex"]],
		);
		t.assert.deepStrictEqual(
			issues(
				{ type: "text", pattern: { multiline: true } },
				{ value: "a\nb", source: community },
			),
			[],
		);
	});

	await t.test("checks pickers", (t: TestContext) => {
		const definition = {
			type: "picker",
			resource: { type: "none" },
			options: [{ id: "zigbee" }, { id: "wifi" }],
			pattern: { multiple: true },
		};
		const values = (values: unknown) =>
			issues(definition, { values, source: community });

		t.assert.deepStrictEqual(values(["zigbee", "wifi"]), []);
		t.assert.deepStrictEqual(values([]), [["/content/values", "type"]]);
		t.assert.deepStrictEqual(values(["zigbee", "thread", "zigbee"]), [
			["/content/values/1", "option"],
			["/content/values/2", "duplicate"],
		]);
	});

	await t.test("collects references", (t: TestContext) => {
		const linked = indexValidationContent(
			decoded({
				type: "picker",
				resource: { type: "internal", id: "entity-category" },
				pattern: { multiple: true },
			}),
			{
				content: {
					links: [
						"entity:category:bulb",
						"entity:brand:acme",
						"entity:category:",
					],
					source: community,
				},
			},
		);
		t.assert.deepStrictEqual(
			linked.issues.map(({ path, code }) => [path, code]),
			[
				["/content/links/1", "link"],
				["/content/links/2", "link"],
			],
		);
		t.assert.deepStrictEqual(
			linked.references.links,
			new Map([["entity:category:bulb", ["/content/links/0"]]]),
		);

		const picked = indexValidationContent(
			decoded({
				type: "picker",
				resource: { type: "external", id: "csa-vendor" },
				pattern: { multiple: true },
			}),
			{ content: { values: [4447, "4447", 1000], source: community } },
		);
		t.assert.deepStrictEqual(picked.issues, []);
		t.assert.deepStrictEqual(
			picked.references.external,
			new Map([
				[
					"csa-vendor",
					new Map([
						["4447", ["/content/values/0", "/content/values/1"]],
						["1000", ["/content/values/2"]],
					]),
				],
			]),
		);

		t.assert.deepStrictEqual(
			indexValidationReferenceIssues(
				{
					links: linked.references.links,
					external: picked.references.external,
				},
				{
					links: new Set(),
					external: new Map([["csa-vendor", new Set(["4447"])]]),
				},
			).map(({ path, code }) => [path, code]),
			[
				["/content/links/0", "reference"],
				["/content/values/2", "reference"],
			],
		);
	});
});

test("index validation entity", async (t: TestContext) => {
	const categories = decoded({
		type: "picker",
		resource: { type: "internal", id: "entity-category" },
		pattern: { multiple: true },
	});

	await t.test("lays out files as indexed", (t: TestContext) => {
		t.assert.deepStrictEqual(
			indexValidationFile(categories, {
				value: ["bulb", "lighting"],
				source: community,
			}),
			{
				links: ["entity:category:bulb", "entity:category:lighting"],
				source: community,
			},
		);
		t.assert.deepStrictEqual(
			indexValidationFile(decoded({ type: "toggle" }), {
				value: true,
				source: community,
			}),
			{ value: true, source: community },
		);
	});

	await t.test("tells changes apart", (t: TestContext) => {
		const file = { value: 1, source: { kind: "database", value: "csa" } };
		t.assert.strictEqual(indexValidationChange(null, file), "added");
		t.assert.strictEqual(
			indexValidationChange(file, {
				source: { value: "csa", kind: "database" },
				value: 1,
			}),
			"unchanged",
			"key order aside",
		);
		t.assert.strictEqual(
			indexValidationChange(file, { value: 1, source: community }),
			"modified",
			"by source as well",
		);
	});

	await t.test("checks what entities link", (t: TestContext) => {
		const entity = { kind: "category", id: "bulb" } as const;
		const linked = indexValidationContent(categories, {
			content: {
				links: [
					"entity:category:bulb",
					"entity:category:home",
					"entity:category:lighting",
				],
				source: community,
			},
		});
		t.assert.deepStrictEqual(
			indexValidationEntityTargets(categories, entity, linked.references),
			{ targets: ["home", "lighting"] },
			"itself left out",
		);
		t.assert.deepStrictEqual(
			indexValidationEntityIssues(entity, linked.references, {
				cycles: new Set(["home"]),
			}).map(({ path, code }) => [path, code]),
			[
				["/content/links/0", "self"],
				["/content/links/1", "cycle"],
			],
		);
	});
});

test("index validation translations", async (t: TestContext) => {
	const label = { label: "Connectivity", description: "Supported standards." };
	const picker = decoded({
		type: "picker",
		resource: { type: "none" },
		options: [{ id: "zigbee" }, { id: "wifi" }],
	});
	const paths = (
		definition: IndexValidationDefinition | null,
		translations: Record<string, unknown>,
	) =>
		indexValidationTranslations(definition, translations).map(
			({ path, code }) => [path, code],
		);

	await t.test("accepts complete translations", (t: TestContext) => {
		t.assert.deepStrictEqual(
			paths(picker, {
				en: {
					...label,
					hint: "Radios built in.",
					options: { zigbee: { title: "Zigbee" }, wifi: { title: "Wi-Fi" } },
				},
				// option titles beyond english optional
				"de-CH": { ...label, options: { zigbee: { title: "Zigbee" } } },
			}),
			[],
		);
	});

	await t.test("checks languages", (t: TestContext) => {
		t.assert.deepStrictEqual(paths(null, { de: label }), [
			["/translations", "language"],
		]);
		t.assert.deepStrictEqual(paths(null, { en: label, "de-ch": label }), [
			["/translations/de-ch", "language"],
		]);
	});

	await t.test("checks contents strictly", (t: TestContext) => {
		t.assert.deepStrictEqual(
			paths(null, { en: { label: "", subtitle: "x" } }),
			[
				["/translations/en/subtitle", "translation"],
				["/translations/en/label", "translation"],
				["/translations/en/description", "translation"],
			],
		);
	});

	await t.test("checks fit with the definition", (t: TestContext) => {
		t.assert.deepStrictEqual(
			paths(decoded({ type: "toggle" }), {
				en: { ...label, placeholder: "Yes", options: { a: { title: "A" } } },
			}),
			[
				["/translations/en/placeholder", "translation"],
				["/translations/en/options", "translation"],
			],
		);
		t.assert.deepStrictEqual(
			paths(picker, {
				en: {
					...label,
					options: { zigbee: { title: "Zigbee" }, thread: { title: "Thread" } },
				},
			}),
			[
				["/translations/en/options/thread", "option"],
				["/translations/en/options/wifi", "option"],
			],
			"unknown and untitled options",
		);
	});
});

test("index validation layout change", (t: TestContext) => {
	t.assert.strictEqual(
		indexValidationLayoutChange(
			decoded({ type: "text" }),
			decoded({ type: "text", pattern: { multiline: true } }),
		),
		null,
	);
	t.assert.strictEqual(
		indexValidationLayoutChange(
			decoded({ type: "text", translated: true }),
			decoded({ type: "text" }),
		),
		"laid out as `<trait>/<language>.json` holding `value`, to be laid out as `<trait>.json` holding `value`",
	);
	t.assert.notStrictEqual(
		indexValidationLayoutChange(
			decoded({
				type: "picker",
				resource: { type: "external", id: "csa-vendor" },
			}),
			decoded({
				type: "picker",
				resource: { type: "internal", id: "entity-brand" },
			}),
		),
		null,
		"values becoming links",
	);
});
