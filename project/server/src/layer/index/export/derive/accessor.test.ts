import { type TestContext, test } from "node:test";

import { logger } from "../../../../logger.ts";
import { parseIndexJsonTree } from "../../json.ts";
import { shard } from "../../locate.ts";
import { IndexExportTraitValueLookup } from "../lookup.ts";
import { IndexExportTree } from "../tree.ts";
import { IndexExportDeviceAccessor } from "./accessor.ts";
import { IndexExportDeriveDevice } from "./device.ts";

import type { IndexExportableDevice } from "./base.ts";

logger.silent = true;

const derived: IndexExportableDevice = {
	id: "bbbb0000-0000-4000-8000-000000000000",
	integration: "deconz",
	manufacturer: " Acme ",
	model: "Bulb X1",
	model_id: "x1",
	derived_device_id_canonical: "cccc0000-0000-4000-8000-000000000000",
};

test("index export device accessor", async (t: TestContext) => {
	await t.test("agrees across sources", (t: TestContext) => {
		// the tree as the export lays out the derived device
		const tree = IndexExportDeriveDevice.traits(
			new IndexExportDeviceAccessor(derived),
		);
		t.assert.ok(tree !== null);
		const indexed = new IndexExportDeviceAccessor(
			new IndexExportTraitValueLookup(tree).entity("device", derived.id),
		);
		const telemetry = new IndexExportDeviceAccessor(derived);

		for (const accessor of [telemetry, indexed]) {
			t.assert.strictEqual(accessor.id, derived.id);
			t.assert.strictEqual(accessor.name, "Bulb (x1)");
			t.assert.strictEqual(
				accessor.brandId,
				IndexExportDeriveDevice.brand("Acme"),
			);
			t.assert.strictEqual(accessor.brandName, "Acme");
			t.assert.strictEqual(
				accessor.duplicateOf,
				derived.derived_device_id_canonical,
			);
			t.assert.deepStrictEqual(accessor.connectivity, ["zigbee"]);
			t.assert.strictEqual(accessor.localOperation, true);
		}

		// as reported
		t.assert.strictEqual(telemetry.model, "Bulb X1");
		t.assert.strictEqual(telemetry.modelId, "x1");
		// as encoded in the name, the model id stripped from the model
		t.assert.strictEqual(indexed.model, "Bulb");
		t.assert.strictEqual(indexed.modelId, "x1");
	});

	await t.test("absent from tree", (t: TestContext) => {
		const accessor = new IndexExportDeviceAccessor(
			new IndexExportTraitValueLookup(
				new IndexExportTree([
					[
						`${shard("devices", derived.id)}/v1-name.json`,
						{
							content: parseIndexJsonTree(
								"value.json",
								'{"value": "Bulb", "source": {"kind": "community"}}',
							),
						},
					],
				]),
			).entity("device", derived.id),
		);

		t.assert.strictEqual(accessor.name, "Bulb");
		t.assert.strictEqual(accessor.model, "Bulb");
		t.assert.strictEqual(accessor.modelId, null);
		t.assert.strictEqual(accessor.brandId, null);
		t.assert.strictEqual(accessor.brandName, null);
		t.assert.strictEqual(accessor.duplicateOf, null);
		t.assert.deepStrictEqual(accessor.connectivity, []);
		t.assert.strictEqual(accessor.localOperation, null);
	});
});
