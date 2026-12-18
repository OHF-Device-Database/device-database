import { type TestContext, test } from "node:test";

import { parseIndexJsonTree } from "../../json.ts";
import { shard } from "../../locate.ts";
import {
	IndexExportCategoryHaId,
	IndexExportCategoryId,
	IndexExportCorrelateCategory,
} from "../correlate/category.ts";
import { IndexExportTraitValueLookup } from "../lookup.ts";
import { IndexExportTree } from "../tree.ts";
import { IndexExportDeriveIntegration } from "./integration.ts";

const device = "bbbb0000-0000-4000-8000-000000000000";
const root = shard("devices", device);

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const node = (value: unknown) => ({
	content: parseIndexJsonTree("value.json", json(value)),
});

const directories = [
	"air-quality-sensor",
	"environment-sensor",
	"sous-vide",
	"smart-home-hub",
];
const haCategories = new Map(
	[
		["sensors.air_quality", "air-quality-sensor"],
		["sensors.temperature_humidity", "environment-sensor"],
		["appliances_cleaning.cooking", "kitchen-and-household"],
		["hubs_protocols.smart_home_hubs", "smart-home-hub"],
	].map(
		([ha, self]) =>
			[
				IndexExportCategoryHaId.make(ha),
				IndexExportCategoryId.make(self),
			] as const,
	),
);

const derive = (
	integration: string,
	// present in the tree looked up
	categories: readonly string[] = directories,
) =>
	Object.fromEntries(
		[
			...new IndexExportDeriveIntegration(
				new IndexExportCorrelateCategory(
					new IndexExportTraitValueLookup(
						new IndexExportTree(
							categories.map((id) => [
								`entities/categories/${id}/v1-name/en.json`,
								node(id),
							]),
						),
					),
					haCategories,
				),
			).traits(device, integration),
		].map(([path, node]) => [path, node.content.toString()]),
	);

const categorized = (links: readonly string[]) => ({
	[`${root}/v1-categories.json`]: json({
		links: links.map((id) => `entity:category:${id}`),
		source: { kind: "inferred" },
	}),
});

test("index export derive integration traits", async (t: TestContext) => {
	await t.test("categories", (t: TestContext) => {
		// each of its ha categories, in order
		t.assert.deepStrictEqual(
			derive("sensirion_ble"),
			categorized(["air-quality-sensor", "environment-sensor"]),
		);

		// curated categories win over ha categories
		t.assert.deepStrictEqual(derive("anova"), categorized(["sous-vide"]));

		// deliberately left uncategorized, despite its ha category
		t.assert.deepStrictEqual(derive("smartthings"), {});

		// categories without directory are skipped
		t.assert.deepStrictEqual(
			derive("sensirion_ble", ["environment-sensor"]),
			categorized(["environment-sensor"]),
		);
	});

	await t.test("nothing implied", (t: TestContext) => {
		t.assert.deepStrictEqual(derive("unknown"), {});
		// none of the categories present
		t.assert.deepStrictEqual(derive("sensirion_ble", []), {});
	});
});
