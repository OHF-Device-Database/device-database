import { type TestContext, test } from "node:test";

import {
	IndexExportCategoryHaId,
	IndexExportCategoryId,
	IndexExportCorrelateCategory,
} from "./category.ts";

const idHa = (id: string) => IndexExportCategoryHaId.make(id);
const id = (id: string) => IndexExportCategoryId.make(id);

test("index export categories resolve ha categories", (t: TestContext) => {
	const resolved = IndexExportCorrelateCategory.resolveHaCategories(
		new Map(
			[
				["climate-control", "climate"],
				["thermostat", "climate.thermostats_heating"],
				["heater", "climate.thermostats_heating"],
				["fan", "climate.fans_ventilation"],
				["router", "computers_network.routers_network"],
				["networking", "computers_network.routers_network"],
			].map(([self, ha]) => [id(self), idHa(ha)] as const),
		),
	);

	t.assert.strictEqual(resolved.get(idHa("climate.fans_ventilation")), "fan");
	// ambiguous, resolved through parent
	t.assert.strictEqual(
		resolved.get(idHa("climate.thermostats_heating")),
		"climate-control",
	);
	// uncorrelated, resolved through parent
	t.assert.strictEqual(
		resolved.get(idHa("climate.water_heaters")),
		"climate-control",
	);
	// ambiguous without a parent to resolve through
	t.assert.strictEqual(
		resolved.get(idHa("computers_network.routers_network")),
		undefined,
	);
	t.assert.strictEqual(resolved.get(idHa("lighting")), undefined);
});
