import { type TestContext, test } from "node:test";

import {
	type IndexQueryTraitType,
	parseIndexQueryTraitFilters,
} from "./filter.ts";

const types = new Map<string, IndexQueryTraitType>([
	["v1-connectivity", "picker"],
	["v1-width-mm", "number"],
	["v1-color-temperature", "range"],
	["v1-local-operation", "toggle"],
	["v1-name", "text"],
]);

test("index query trait filters", async (t: TestContext) => {
	await t.test("parses operators by trait type", (t: TestContext) => {
		t.assert.deepStrictEqual(
			parseIndexQueryTraitFilters(
				[
					"v1-connectivity=zigbee",
					"v1-width-mm=60",
					"v1-width-mm[max]=80",
					"v1-color-temperature[min]=2000.5",
					"v1-color-temperature[covers]=2700",
					"v1-color-temperature[covers]=2700..6500",
					"v1-local-operation=true",
					"v1-name=Bulb = X1",
					"v1-name[exists]",
				],
				types,
			),
			[
				{ trait: "v1-connectivity", operator: "eq-picker", value: "zigbee" },
				{ trait: "v1-width-mm", operator: "eq-number", value: 60 },
				{ trait: "v1-width-mm", operator: "max", value: 80 },
				{ trait: "v1-color-temperature", operator: "min", value: 2000.5 },
				{
					trait: "v1-color-temperature",
					operator: "covers",
					min: 2700,
					max: 2700,
				},
				{
					trait: "v1-color-temperature",
					operator: "covers",
					min: 2700,
					max: 6500,
				},
				{ trait: "v1-local-operation", operator: "eq-toggle", value: true },
				{ trait: "v1-name", operator: "eq-text", value: "Bulb = X1" },
				{ trait: "v1-name", operator: "exists" },
			],
		);
		t.assert.deepStrictEqual(parseIndexQueryTraitFilters([], types), []);
	});

	await t.test("rejects invalid filters", (t: TestContext) => {
		for (const filter of [
			// unknown trait
			"v1-unknown=1",
			// malformed
			"v1-width-mm",
			"v1-width-mm[]=1",
			"V1-width-mm=1",
			// operator not applicable
			"v1-connectivity[min]=1",
			"v1-width-mm[covers]=1",
			"v1-color-temperature=2700",
			// malformed value
			"v1-width-mm=wide",
			"v1-width-mm[max]= ",
			"v1-color-temperature[covers]=6500..2700",
			"v1-color-temperature[covers]=..2700",
			"v1-local-operation=yes",
			"v1-name[exists]=1",
		]) {
			t.assert.strictEqual(
				parseIndexQueryTraitFilters(["v1-name[exists]", filter], types),
				null,
				filter,
			);
		}
	});
});
