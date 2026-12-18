import { type TestContext, test } from "node:test";

import { Schema } from "effect";

import { testDatabaseSwappable } from "../../../../service/database/utility.ts";
import {
	DeviceCategoryIdValue,
	DeviceConnectivityValue,
} from "../../../../service/scheduler/scheduled/derive/device/index.ts";
import { floor } from "../../../../type/codec/integer.ts";
import { Uuid } from "../../../../type/codec/uuid.ts";
import { ServiceSchedulerScheduledDeriveDeviceIndexed } from "./device-indexed.service.ts";

import type { QueryPolyDevice } from "../../../../service/scheduler/scheduled/derive/device/index.ts";

const uuid = Schema.decodeSync(Uuid);
const category = Schema.decodeUnknownSync(DeviceCategoryIdValue);
const connectivity = Schema.decodeUnknownSync(DeviceConnectivityValue);

// a has an index counterpart, b and c don't
const a = uuid("a0000000-0000-4000-8000-000000000000");
const b = uuid("b0000000-0000-4000-8000-000000000000");
const c = uuid("c0000000-0000-4000-8000-000000000000");
const brand = "d0000000-0000-4000-8000-000000000000";
const alias = "e0000000-0000-4000-8000-000000000000";

const ids = async (iterable: AsyncIterable<{ id: string }>) =>
	(await Array.fromAsync(iterable)).map(({ id }) => id);

test("derived devices indexed", async (t: TestContext) => {
	await using databases = await testDatabaseSwappable("index", {
		derived: true,
		index: true,
	});
	const { derived, index } = databases;

	derived.raw.exec(`
		insert into derived_device (id, integration, manufacturer, model, model_id, first_encountered_at, count) values
			('${a}', 'hue', 'Signify Netherlands B.V.', 'LCT001', null, 0, 10),
			('${b}', 'hue', 'Signify Netherlands B.V.', 'LCT002', 'X2', 0, 5),
			('${c}', 'tuya', 'Tuya', 'Plug', null, 0, 3);
	`);
	index.raw.exec(`
		insert into history (hash, sequence, created_at) values ('h', 1, 0);
		insert into head_brand (id) values ('${brand}'), ('${alias}');
		insert into head_brand_text (id, trait, language, value, history_hash) values
			('${brand}', 'v1-name', null, 'Philips Hue', 'h'),
			('${alias}', 'v1-name', null, 'Signify', 'h');
		insert into head_brand_picker (id, trait, position, value, history_hash) values
			('${alias}', 'v1-alias-of', -1, '${brand}', 'h');
		insert into head_device (id) values ('${a}');
		insert into head_device_text (id, trait, language, value, history_hash) values
			('${a}', 'v1-name', null, 'Hue White (LCT001)', 'h');
		insert into head_device_picker (id, trait, position, value, history_hash) values
			('${a}', 'v1-brand', -1, '${alias}', 'h'),
			('${a}', 'v1-categories', 0, 'fan', 'h');
		insert into head_device_toggle (id, trait, value, history_hash) values
			('${a}', 'v1-local-operation', 0, 'h');
	`);

	const service = new ServiceSchedulerScheduledDeriveDeviceIndexed(index);

	await t.test("reads what responses derive from", async (t: TestContext) => {
		t.assert.deepStrictEqual(await service.version(), {
			derived: null,
			history: "h",
		});

		derived.raw.exec(
			"insert into derived_device_derivation (id, derived_at) values (1, 1765713600000)",
		);
		t.assert.deepStrictEqual(await service.version(), {
			derived: 1765713600000,
			history: "h",
		});
	});

	await t.test("prefers index values", async (t: TestContext) => {
		const device = await service.device({ id: a });
		t.assert.deepStrictEqual(
			{
				manufacturer: device?.manufacturer,
				model: device?.model,
				modelId: device?.modelId,
				categories: device?.categories,
				connectivity: device?.connectivity,
			},
			{
				// aliases followed
				manufacturer: "Philips Hue",
				// name in place of model, model id omitted
				model: "Hue White (LCT001)",
				modelId: undefined,
				categories: [{ id: "fan", source: "index" }],
				// not operating locally, its integration does
				connectivity: "online",
			},
		);
	});

	await t.test("falls back to derived values", async (t: TestContext) => {
		const device = await service.device({ id: b });
		t.assert.deepStrictEqual(
			{
				manufacturer: device?.manufacturer,
				model: device?.model,
				modelId: device?.modelId,
				categories: device?.categories,
				connectivity: device?.connectivity,
			},
			{
				manufacturer: "Signify Netherlands B.V.",
				model: "LCT002",
				modelId: "X2",
				categories: [{ id: "lighting", source: "integration-inferred" }],
				connectivity: "offline",
			},
		);

		t.assert.strictEqual(
			(await service.device({ id: c }))?.connectivity,
			"online",
		);
	});

	await t.test("filters by effective values", async (t: TestContext) => {
		const page = { offset: floor(0), limit: floor(50) };
		const cases: [QueryPolyDevice, string[]][] = [
			[{}, [a, b, c]],
			[{ include: { manufacturers: new Set(["Philips Hue"]) } }, [a]],
			[
				{ include: { manufacturers: new Set(["Signify Netherlands B.V."]) } },
				[b],
			],
			// `a` is categorized as a fan by the index
			[{ include: { categories: new Set([category("lighting")]) } }, [b]],
			// descendants included
			[
				{ include: { categories: new Set([category("climate-control")]) } },
				[a],
			],
			[{ exclude: { categories: new Set([category("lighting")]) } }, [a, c]],
			// `a` doesn't operate locally, although its integration does
			[
				{ include: { connectivities: new Set([connectivity("offline")]) } },
				[b],
			],
			[
				{ include: { connectivities: new Set([connectivity("online")]) } },
				[a, c],
			],
			[{ exclude: { connectivities: new Set([connectivity("online")]) } }, [b]],
			[{ term: "hue white" }, [a]],
			// nothing to search for
			[{ term: "" }, [a, b, c]],
			// as reported still matches
			[{ term: "signify" }, [a, b]],
		];

		for (const [query, expected] of cases) {
			t.assert.deepStrictEqual(
				await ids(service.devices.slice({ canonical: true, ...query }, page)),
				expected,
				JSON.stringify(query, (_, value) =>
					value instanceof Set ? [...value] : value,
				),
			);
			t.assert.strictEqual(
				await service.devices.count({ canonical: true, ...query }),
				expected.length,
			);
		}

		// cut before values are looked up, by count
		const second = await Array.fromAsync(
			service.devices.slice(
				{ canonical: true },
				{ offset: floor(1), limit: floor(1) },
			),
		);
		t.assert.deepStrictEqual(
			second.map(({ id, manufacturer }) => ({ id, manufacturer })),
			[{ id: b, manufacturer: "Signify Netherlands B.V." }],
		);
	});

	await t.test("counts filters by effective values", async (t: TestContext) => {
		const filters = await service.filters({ canonical: true });
		t.assert.deepStrictEqual(
			filters.manufacturers.toSorted((x, y) => x.name.localeCompare(y.name)),
			[
				{ name: "Philips Hue", count: 1 },
				{ name: "Signify Netherlands B.V.", count: 1 },
				{ name: "Tuya", count: 1 },
			],
		);
		t.assert.deepStrictEqual(
			{
				climate: filters.categories["climate-control"]?.count,
				fan: filters.categories["climate-control"]?.children.fan?.count,
				lighting: filters.categories.lighting?.count,
			},
			{ climate: 1, fan: 1, lighting: 1 },
		);
		t.assert.deepStrictEqual(filters.connectivity, {
			offline: { count: 1 },
			online: { count: 2 },
		});
	});
});
