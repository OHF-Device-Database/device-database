import { type TestContext, test } from "node:test";

import { Schema } from "effect";

import { logger } from "../../../logger.ts";
import { parseIndexJsonTree } from "../json.ts";
import { shard } from "../locate.ts";
import { IndexExportTraitValueLookup } from "./lookup.ts";
import { IndexExportTree } from "./tree.ts";

logger.silent = true;

const valued = (value: unknown) => ({
	content: parseIndexJsonTree(
		"value.json",
		JSON.stringify({ value, source: { kind: "community" } }),
	),
});

const valuedAll = (values: unknown[]) => ({
	content: parseIndexJsonTree(
		"value.json",
		JSON.stringify({ values, source: { kind: "community" } }),
	),
});

const linked = (link: string, kind = "community") => ({
	content: parseIndexJsonTree(
		"value.json",
		JSON.stringify({ link, source: { kind } }),
	),
});

const linkedAll = (links: string[], kind = "community") => ({
	content: parseIndexJsonTree(
		"value.json",
		JSON.stringify({ links, source: { kind } }),
	),
});

const brand = "41423942-68d6-4498-866b-79ea0e174db9";
const alias = "522f6647-40a2-475c-ba32-8c3dd554c0f5";
const device = "45d6565b-b3ee-412d-8e43-f74e34222d50";
const source = { kind: "community" } as const;

const lookup = new IndexExportTraitValueLookup(
	new IndexExportTree([
		[`${shard("brands", brand)}/v1-name.json`, valued("Acme")],
		[`${shard("brands", brand)}/v1-csa-vendor-ids.jsonc`, valuedAll([1])],
		[
			`${shard("brands", alias)}/v1-alias-of.json`,
			linked(`entity:brand:${brand}`),
		],
		// malformed, not a string
		[`${shard("brands", alias)}/v1-name.json`, valued(1)],
		// malformed, empty
		[`${shard("brands", alias)}/v1-csa-vendor-ids.json`, valuedAll([])],
		[
			`${shard("devices", device)}/v1-connectivity.json`,
			valuedAll(["zigbee", "thread"]),
		],
		[`${shard("devices", device)}/v1-overview/en.json`, valued("Cools")],
		[`${shard("devices", device)}/v1-overview/de.json`, valued("Kühlt")],
		[
			`${shard("devices", device)}/v1-categories.json`,
			linkedAll(
				["entity:category:fan", "entity:category:lighting"],
				"inferred",
			),
		],
		// not of the trait's resource
		[
			`${shard("devices", device)}/v1-successor-devices.json`,
			linkedAll([`entity:device:${device}`, "entity:brand:fan"]),
		],
		[
			"entities/categories/fan/v1-parent.json",
			linked("entity:category:climate-control"),
		],
		[
			"entities/categories/fan/v1-highlights.json",
			linkedAll(["trait:device:v1-fan-speed-levels"]),
		],
		["traits/devices/v1-name/definition.jsonc", valued(null)],
	]),
);

test("index export trait value lookup", async (t: TestContext) => {
	await t.test("entities", (t: TestContext) => {
		t.assert.deepStrictEqual(
			[...lookup.identifiers("brand")].toSorted(),
			[brand, alias].toSorted(),
		);
		t.assert.strictEqual(
			lookup.root("category", "fan"),
			"entities/categories/fan",
		);
		t.assert.strictEqual(lookup.root("category", "lighting"), null);
	});

	await t.test("value", (t: TestContext) => {
		t.assert.deepStrictEqual(
			lookup.value("brand", brand, "v1-name", Schema.String),
			{ value: "Acme", source },
		);
		// `.jsonc` is exclusive to definitions
		t.assert.strictEqual(
			lookup.values("brand", brand, "v1-csa-vendor-ids", Schema.Number),
			null,
		);
		t.assert.strictEqual(
			lookup.value("brand", alias, "v1-name", Schema.String),
			null,
		);
		t.assert.strictEqual(
			lookup.value("brand", brand, "v1-absent", Schema.String),
			null,
		);
		// encodings other than `value`, or holding `values`
		t.assert.strictEqual(
			lookup.value("device", device, "v1-overview", Schema.String),
			null,
		);
		t.assert.strictEqual(
			lookup.value(
				"device",
				device,
				"v1-connectivity",
				Schema.Array(Schema.String),
			),
			null,
		);
	});

	await t.test("values", (t: TestContext) => {
		t.assert.deepStrictEqual(
			lookup.values("device", device, "v1-connectivity", Schema.String),
			{ value: ["zigbee", "thread"], source },
		);
		t.assert.strictEqual(
			lookup.values("brand", alias, "v1-csa-vendor-ids", Schema.Number),
			null,
		);
		// holding a single `value`
		t.assert.strictEqual(
			lookup.values("brand", brand, "v1-name", Schema.String),
			null,
		);
	});

	await t.test("translated", (t: TestContext) => {
		t.assert.deepStrictEqual(
			lookup.translated("device", device, "v1-overview", Schema.String),
			new Map([
				["en", { value: "Cools", source }],
				["de", { value: "Kühlt", source }],
			]),
		);
	});

	await t.test("link", (t: TestContext) => {
		// constrained to uris of the resource
		const aliased: `entity:brand:${string}` | undefined = lookup.link(
			"brand",
			alias,
			"v1-alias-of",
			"entity-brand",
		)?.value;
		t.assert.strictEqual(aliased, `entity:brand:${brand}`);

		t.assert.deepStrictEqual(
			lookup.link("brand", alias, "v1-alias-of", "entity-brand"),
			{ value: `entity:brand:${brand}`, source },
		);
		t.assert.deepStrictEqual(
			lookup.link("category", "fan", "v1-parent", "entity-category"),
			{ value: "entity:category:climate-control", source },
		);
		t.assert.strictEqual(
			lookup.link("brand", brand, "v1-alias-of", "entity-brand"),
			null,
		);
		// not of the given resource
		t.assert.strictEqual(
			lookup.link("brand", alias, "v1-alias-of", "entity-device"),
			null,
		);
		// encodings other than `link`, or holding `links`
		t.assert.strictEqual(
			lookup.link("brand", brand, "v1-name", "entity-brand"),
			null,
		);
		t.assert.strictEqual(
			lookup.link("device", device, "v1-categories", "entity-category"),
			null,
		);
	});

	await t.test("links", (t: TestContext) => {
		t.assert.deepStrictEqual(
			lookup.links("device", device, "v1-categories", "entity-category"),
			{
				value: ["entity:category:fan", "entity:category:lighting"],
				source: { kind: "inferred" },
			},
		);
		t.assert.deepStrictEqual(
			lookup.links("category", "fan", "v1-highlights", "trait-device"),
			{ value: ["trait:device:v1-fan-speed-levels"], source },
		);
		// any link not of the resource renders all malformed
		t.assert.strictEqual(
			lookup.links("device", device, "v1-successor-devices", "entity-device"),
			null,
		);
		// holding a single `link`
		t.assert.strictEqual(
			lookup.links("brand", alias, "v1-alias-of", "entity-brand"),
			null,
		);
	});

	await t.test("entity", (t: TestContext) => {
		const fan = lookup.entity("category", "fan");
		t.assert.strictEqual(fan.root(), "entities/categories/fan");
		t.assert.deepStrictEqual(fan.link("v1-parent", "entity-category"), {
			value: "entity:category:climate-control",
			source,
		});
		t.assert.deepStrictEqual(fan.links("v1-highlights", "trait-device"), {
			value: ["trait:device:v1-fan-speed-levels"],
			source,
		});

		t.assert.deepStrictEqual(
			lookup.entity("brand", brand).value("v1-name", Schema.String),
			{ value: "Acme", source },
		);
		t.assert.deepStrictEqual(
			lookup.entity("device", device).translated("v1-overview", Schema.String),
			lookup.translated("device", device, "v1-overview", Schema.String),
		);

		// absent entities hold nothing
		const lighting = lookup.entity("category", "lighting");
		t.assert.strictEqual(lighting.root(), null);
		t.assert.strictEqual(lighting.value("v1-name", Schema.String), null);
		t.assert.strictEqual(lighting.links("v1-highlights", "trait-device"), null);
	});

	await t.test("linked", (t: TestContext) => {
		// dereferenced
		const aliased = lookup
			.entity("brand", alias)
			.linked("v1-alias-of", "brand");
		t.assert.strictEqual(aliased?.id, brand);
		t.assert.deepStrictEqual(aliased?.value("v1-name", Schema.String), {
			value: "Acme",
			source,
		});

		// present as a link, absent as an entity
		const parent = lookup
			.entity("category", "fan")
			.linked("v1-parent", "category");
		t.assert.strictEqual(parent?.id, "climate-control");
		t.assert.strictEqual(parent?.root(), null);

		t.assert.strictEqual(
			lookup.entity("brand", brand).linked("v1-alias-of", "brand"),
			null,
		);

		t.assert.deepStrictEqual(
			lookup
				.entity("device", device)
				.linkedAll("v1-categories", "category")
				.map(({ id }) => id),
			["fan", "lighting"],
		);
	});
});
