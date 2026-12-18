import { type TestContext, test } from "node:test";

import { shard } from "../../locate.ts";
import { IndexExportDeviceAccessor } from "./accessor.ts";
import { IndexExportDeriveDevice } from "./device.ts";

import type { IndexExportTree } from "../tree.ts";
import type { IndexExportableDevice } from "./base.ts";

const brand = IndexExportDeriveDevice.brand("Acme");
const devices = {
	bulb: "bbbb0000-0000-4000-8000-000000000000",
	plug: "cccc0000-0000-4000-8000-000000000000",
} as const;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const value = (value: unknown, kind = "ha-telemetry") =>
	json({ value, source: { kind } });

const linked = (link: string, kind = "ha-telemetry") =>
	json({ link, source: { kind } });

const flatten = (entries: IndexExportTree) =>
	Object.fromEntries(
		[...entries].map(([path, node]) => [path, node.content.toString()]),
	);

test("index export derive device name", (t: TestContext) => {
	for (const [model, modelId, expected] of [
		["Bulb", "X1", "Bulb (X1)"],
		// trailing model id stripped from model
		["Bulb X1", "x1", "Bulb (x1)"],
		["Bulb - X1 ", "X1", "Bulb (X1)"],
		// not on a word boundary
		["Hue1", "1", "Hue1 (1)"],
		// nothing left when stripped
		["- X1", "X1", "- X1 (X1)"],
		["X1", "X1", "X1"],
		["X1", " x1 ", "X1"],
		["Bulb", null, "Bulb"],
		[null, "X1", "X1"],
		["", "X1", "X1"],
		[" ", "X1", "X1"],
		[null, null, null],
		["", "", null],
	] as const) {
		t.assert.strictEqual(
			IndexExportDeriveDevice.name(model, modelId),
			expected,
			`${model} ${modelId}`,
		);
	}
});

test("index export derive device parse name", (t: TestContext) => {
	for (const [name, expected] of [
		["Bulb (X1)", { model: "Bulb", modelId: "X1" }],
		["Hue1 (1)", { model: "Hue1", modelId: "1" }],
		["- X1 (X1)", { model: "- X1", modelId: "X1" }],
		["Bulb", { model: "Bulb", modelId: null }],
		// brackets not trailing, or not preceded by a model
		["Bulb (2nd gen) X1", { model: "Bulb (2nd gen) X1", modelId: null }],
		["(X1)", { model: "(X1)", modelId: null }],
	] as const) {
		t.assert.deepStrictEqual(
			IndexExportDeriveDevice.parseName(name),
			expected,
			name,
		);
	}

	// inverse of `name`
	for (const [model, modelId] of [
		["Bulb", "X1"],
		["Bulb", null],
	] as const) {
		const name = IndexExportDeriveDevice.name(model, modelId);
		t.assert.ok(name !== null);
		t.assert.deepStrictEqual(IndexExportDeriveDevice.parseName(name), {
			model,
			modelId,
		});
	}
});

test("index export derive device traits", async (t: TestContext) => {
	const root = shard("devices", devices.bulb);
	const device = (
		overrides: Partial<IndexExportableDevice> = {},
	): IndexExportableDevice => ({
		id: devices.bulb,
		integration: "unknown",
		manufacturer: "Acme",
		model: "Bulb",
		model_id: null,
		derived_device_id_canonical: null,
		...overrides,
	});
	const derive = (overrides: Partial<IndexExportableDevice> = {}) => {
		const traits = IndexExportDeriveDevice.traits(
			new IndexExportDeviceAccessor(device(overrides)),
		);
		if (traits === null) {
			throw new Error("no traits derived");
		}
		return flatten(traits);
	};

	const named = { [`${root}/v1-name.json`]: value("Bulb") };
	const branded = {
		...named,
		[`${shard("brands", brand)}/v1-name.json`]: value("Acme"),
		[`${root}/v1-brand.json`]: linked(`entity:brand:${brand}`),
	};

	await t.test("name", (t: TestContext) => {
		t.assert.strictEqual(
			derive({ model: "Bulb", model_id: "X1" })[`${root}/v1-name.json`],
			value("Bulb (X1)"),
		);

		// nothing at all, not even the brand
		t.assert.strictEqual(
			IndexExportDeriveDevice.traits(
				new IndexExportDeviceAccessor(device({ model: "", model_id: null })),
			),
			null,
		);
	});

	await t.test("brand", (t: TestContext) => {
		// identified trimmed and case-insensitively, named as reported
		t.assert.deepStrictEqual(derive({ manufacturer: " ACME " }), {
			...branded,
			[`${shard("brands", brand)}/v1-name.json`]: value("ACME"),
		});

		// derived from `BRAND_NAMESPACE`, changing it re-identifies every brand
		t.assert.strictEqual(
			IndexExportDeriveDevice.brand("Globex"),
			"cb5cf5a0-63cf-5227-84d9-6188beeba024",
		);
	});

	await t.test("duplicate-of", (t: TestContext) => {
		t.assert.strictEqual(
			derive({ derived_device_id_canonical: devices.plug })[
				`${root}/v1-duplicate-of.json`
			],
			linked(`entity:device:${devices.plug}`, "inferred"),
		);
	});

	await t.test("inferred", (t: TestContext) => {
		t.assert.deepStrictEqual(
			derive({
				integration: "deconz",
			}),
			{
				...branded,
				[`${root}/v1-connectivity.json`]: json({
					values: ["zigbee"],
					source: { kind: "inferred" },
				}),
				[`${root}/v1-local-operation.json`]: value(true, "inferred"),
			},
		);

		// transport is ambiguous
		t.assert.deepStrictEqual(derive({ integration: "matter" }), {
			...branded,
			[`${root}/v1-local-operation.json`]: value(true, "inferred"),
		});
		t.assert.deepStrictEqual(derive({ integration: "homee" }), {
			...branded,
			[`${root}/v1-local-operation.json`]: value(true, "inferred"),
		});

		t.assert.strictEqual(
			derive({ integration: "zerproc" })[`${root}/v1-connectivity.json`],
			json({ values: ["bluetooth"], source: { kind: "inferred" } }),
		);
	});

	await t.test("local operation", (t: TestContext) => {
		const local = (integration: string) =>
			derive({ integration })[`${root}/v1-local-operation.json`];

		// local network, alone or along with other paths but the cloud
		t.assert.strictEqual(local("yeelight"), value(true, "inferred"));
		t.assert.strictEqual(local("homee"), value(true, "inferred"));
		// other local paths
		t.assert.strictEqual(local("zha"), value(true, "inferred"));
		// the cloud, alone or along with the local network
		t.assert.strictEqual(local("tado"), value(false, "inferred"));
		t.assert.strictEqual(local("xiaomi_miio"), value(false, "inferred"));
		// cloud iot class without stated connectivity
		t.assert.strictEqual(local("myq"), value(false, "inferred"));
		// neither stated
		t.assert.strictEqual(local("unknown"), undefined);
	});
});
