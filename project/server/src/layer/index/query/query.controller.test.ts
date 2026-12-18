import { type TestContext, test } from "node:test";

import { logger } from "../../../logger.ts";
import { testDatabase } from "../../../service/database/utility.ts";
import { ServiceIngress } from "../../ingress/ingress.service.ts";
import { invoke } from "../../test.ts";
import { IndexExportDeriveDevice } from "../export/derive/device.ts";
import { HEAD_ENTITY_INSERTS } from "../index.service.ts";
import { ControllerIndexQuery } from "./query.controller.ts";
import { ServiceIndexQuery } from "./query.service.ts";

import type { IDatabase } from "../../../service/database/index.ts";
import type { SchedulerScheduledDeriveDeviceDeviceMono } from "../../../service/scheduler/scheduled/derive/device/index.ts";
import type { ServiceSchedulerScheduledDeriveDevice } from "../../scheduler/scheduled/derive/device.service.ts";

const ORIGIN = "https://example.com";

logger.silent = true;

// identified by their name as the export does
const acme = IndexExportDeriveDevice.brand("Acme");
const globex = IndexExportDeriveDevice.brand("Globex");
const initech = IndexExportDeriveDevice.brand("Initech");
const devices = {
	bulb: "aaaa0000-0000-4000-8000-000000000000",
	plug: "bbbb0000-0000-4000-8000-000000000000",
	nameless: "cccc0000-0000-4000-8000-000000000000",
	dangling: "dddd0000-0000-4000-8000-000000000000",
	duplicate: "ffff0000-0000-4000-8000-000000000000",
} as const;

const community = { kind: "community" } as const;

const definition = (
	entity_kind: string,
	trait: string,
	value: Record<string, unknown>,
) => ({
	entity_kind,
	trait,
	value: JSON.stringify(value),
	history_hash: "d",
});

const picker = (resource: Record<string, unknown>, multiple = false) => ({
	type: "picker",
	resource,
	pattern: { multiple },
});

const entity = (
	entity_kind: string,
	id: string,
	trait: string,
	value: unknown,
	language: string | null = null,
) => ({
	entity_kind,
	id,
	trait,
	language,
	value: JSON.stringify(value),
	history_hash: "h",
	source: JSON.stringify(community),
});

const rows = {
	definitions: [
		definition("brand", "v1-name", { type: "text" }),
		definition(
			"brand",
			"v1-alias-of",
			picker({ type: "internal", id: "entity-brand" }),
		),
		definition(
			"brand",
			"v1-csa-vendor-ids",
			picker({ type: "external", id: "csa-vendor" }, true),
		),
		definition("category", "v1-name", { type: "text", translated: true }),
		definition(
			"category",
			"v1-parent",
			picker({ type: "internal", id: "entity-category" }),
		),
		definition(
			"category",
			"v1-highlights",
			picker({ type: "internal", id: "trait-device" }, true),
		),
		definition(
			"category",
			"v1-category-ha",
			picker({ type: "external", id: "category-ha" }),
		),
		// comments retained in definitions
		{
			...definition("device", "v1-name", {}),
			value: '{"type": "text"} // name',
		},
		definition(
			"device",
			"v1-brand",
			picker({ type: "internal", id: "entity-brand" }),
		),
		definition(
			"device",
			"v1-categories",
			picker({ type: "internal", id: "entity-category" }, true),
		),
		definition("device", "v1-connectivity", {
			...picker({ type: "none" }, true),
			options: [{ id: "zigbee" }, { id: "wifi" }],
		}),
		definition("device", "v1-width-mm", { type: "number", unit: "mm" }),
		definition("device", "v1-color-temperature", { type: "range" }),
		definition("device", "v1-local-operation", { type: "toggle" }),
		definition(
			"device",
			"v1-successor-devices",
			picker({ type: "internal", id: "entity-device" }, true),
		),
		definition(
			"device",
			"v1-duplicate-of",
			picker({ type: "internal", id: "entity-device" }),
		),
		definition("device", "v1-overview", { type: "text", translated: true }),
		// not a trait type
		definition("device", "v1-photos", { type: "photos" }),
	],
	translations: [
		{
			entity_kind: "device",
			trait: "v1-connectivity",
			language: "en",
			value: JSON.stringify({
				label: "Connectivity",
				description: "Supported standards.",
				hint: "Radios built in.",
				options: { zigbee: { title: "Zigbee" } },
			}),
			history_hash: "t",
		},
		{
			entity_kind: "device",
			trait: "v1-connectivity",
			language: "de",
			value: JSON.stringify({
				label: "Konnektivität",
				options: { zigbee: { title: "Zigbee" } },
			}),
			history_hash: "t",
		},
		{
			entity_kind: "device",
			trait: "v1-width-mm",
			language: "en",
			value: JSON.stringify({ label: "Width", description: "Width." }),
			history_hash: "t",
		},
	],
	entities: [
		entity("brand", acme, "v1-name", "Acme"),
		entity("brand", acme, "v1-csa-vendor-ids", [4447]),
		entity("brand", globex, "v1-name", "Globex"),
		// more than served at once
		entity(
			"brand",
			globex,
			"v1-csa-vendor-ids",
			Array.from({ length: 25 }, (_, idx) => 1000 + idx),
		),
		entity("brand", initech, "v1-name", "Initech"),
		entity("brand", initech, "v1-alias-of", acme),
		entity("category", "lighting", "v1-name", "Lighting", "en"),
		entity("category", "lighting", "v1-name", "Beleuchtung", "de"),
		entity("category", "bulb", "v1-name", "Bulb", "en"),
		entity("category", "bulb", "v1-parent", "lighting"),
		entity("category", "bulb", "v1-highlights", ["v1-width-mm"]),
		entity("category", "bulb", "v1-category-ha", "lighting.bulbs_lamps"),
		entity("category", "climate", "v1-name", "Climate", "en"),
		// before `lighting.bulbs_lamps` by name, after it by id
		entity("category", "climate", "v1-category-ha", "sensors.air_quality"),
		entity("device", devices.bulb, "v1-name", "Bulb X1"),
		entity("device", devices.bulb, "v1-brand", acme),
		entity("device", devices.bulb, "v1-categories", ["bulb"]),
		entity("device", devices.bulb, "v1-connectivity", ["zigbee"]),
		entity("device", devices.bulb, "v1-width-mm", 60),
		entity("device", devices.bulb, "v1-color-temperature", {
			min: 2700,
			max: 6500,
		}),
		entity("device", devices.bulb, "v1-local-operation", true),
		entity("device", devices.bulb, "v1-overview", "Bright", "en"),
		entity("device", devices.plug, "v1-name", "Plug"),
		entity("device", devices.plug, "v1-brand", globex),
		entity("device", devices.plug, "v1-categories", ["climate"]),
		entity("device", devices.plug, "v1-connectivity", ["wifi", "zigbee"]),
		entity("device", devices.plug, "v1-width-mm", 90),
		entity("device", devices.plug, "v1-local-operation", false),
		// served by id alone, not listed nor counted
		entity("device", devices.duplicate, "v1-name", "Bulb X1 Copy"),
		entity("device", devices.duplicate, "v1-brand", globex),
		entity("device", devices.duplicate, "v1-connectivity", ["wifi"]),
		entity("device", devices.duplicate, "v1-duplicate-of", devices.bulb),
		// left out, lacking a name, yet counted toward what it links
		entity("device", devices.nameless, "v1-brand", initech),
		entity("device", devices.nameless, "v1-categories", ["climate"]),
		// left out, its brand being absent
		entity("device", devices.dangling, "v1-name", "Dangling"),
		entity("device", devices.dangling, "v1-brand", devices.nameless),
	],
	vendors: [
		{
			vid: 4447,
			name: null,
			company_legal_name: "Acme Inc.",
			// stray whitespace as some carry it, titled without
			company_preferred_name: " Acme Corp ",
		},
		// first by id, last by title
		{
			vid: 1000,
			name: "Zeta",
			company_legal_name: "Zeta GmbH",
			company_preferred_name: null,
		},
	],
};

const populate = (db: IDatabase<"index">) => {
	db.raw.exec(
		"insert into history (hash, sequence, created_at) values ('d', 0, 0), ('t', 1, 0), ('h', 2, 0)",
	);
	for (const row of rows.definitions) {
		db.raw.exec(
			"insert into head_trait_definition (entity_kind, trait, value, history_hash) values (@entity_kind, @trait, @value, @history_hash)",
			row,
		);
	}
	for (const row of rows.translations) {
		db.raw.exec(
			"insert into head_trait_translation (entity_kind, trait, language, value, history_hash) values (@entity_kind, @trait, @language, @value, @history_hash)",
			row,
		);
	}
	for (const [idx, { source, ...row }] of rows.entities.entries()) {
		db.raw.exec(
			"insert into history_change_entity (id, history_hash, entity_kind, entity_id, trait, language, change, source) values (@idx, @history_hash, @entity_kind, @id, @trait, @language, json_object('kind', 'added', 'value', json(@value)), @source)",
			{
				idx: String(idx),
				history_hash: row.history_hash,
				entity_kind: row.entity_kind,
				id: row.id,
				trait: row.trait,
				language: row.language,
				value: row.value,
				source,
			},
		);
	}
	for (const row of rows.vendors) {
		db.raw.exec(
			"insert into external_dcl_vendor (vid, name, company_legal_name, company_preferred_name) values (@vid, @name, @company_legal_name, @company_preferred_name)",
			row,
		);
	}
	// head of the changes above, as rebuilt along with history, within a transaction as entities are referenced deferred
	db.raw.exec("begin");
	for (const { query } of HEAD_ENTITY_INSERTS) {
		db.raw.exec(query);
	}
	db.raw.exec("commit");
	// indexed or not, linking brands or aliases of them
	for (const [id, manufacturer, count] of [
		[devices.bulb, " ACME ", 5],
		// more submitted than all devices of other brands, yet a brand of a single device
		[devices.plug, "Globex", 50],
		[devices.nameless, "Initech", 10],
		[devices.duplicate, "Globex", 100],
		["eeee0000-0000-4000-8000-000000000000", "Globex", 20],
	] as const) {
		db.raw.exec(
			"insert into derived.derived_device (id, integration, manufacturer, count) values (@id, 'zha', @manufacturer, @count)",
			{ id, manufacturer, count },
		);
	}
};

const derived: SchedulerScheduledDeriveDeviceDeviceMono = {
	integration: "zha",
	manufacturer: "Acme",
	model: "Bulb",
	firstEncounteredAt: new Date("2026-01-01T00:00:00Z"),
	versions: {
		software: [
			{
				version: "1.0",
				active: 2,
				firstEncounteredAt: new Date("2026-01-02T00:00:00Z"),
			},
		],
		hardware: [],
	},
	entities: [{ domain: "light" }],
	count: 2,
	duplicates: [],
};

let controller: ControllerIndexQuery;

const get = (
	handler: keyof ControllerIndexQuery & string,
	{
		path = "/",
		params = {},
		query = {},
	}: {
		path?: string;
		params?: Record<string, string>;
		query?: Record<string, string | string[]>;
	},
) =>
	invoke(controller, handler, { params, query, originalUrl: path }) as Promise<{
		code: number;
		body: unknown;
		headers?: Record<string, string>;
	}>;

const identifiers = (body: unknown) =>
	(body as { id: string }[]).map(({ id }) => id);

const url = (path: string) => `${ORIGIN}${path}`;

type Label = Record<string, { title: string; description?: string }>;

const PLURAL = {
	brand: "brands",
	category: "categories",
	device: "devices",
} as const;

/** entity or trait within the index as referred to */
const reference = (
	resource: `${"entity" | "trait"}-${keyof typeof PLURAL}`,
	id: string,
	label: Label,
) => {
	const [scheme, kind] = resource.split("-") as [
		"entity" | "trait",
		keyof typeof PLURAL,
	];
	return {
		kind: resource,
		id,
		uri: `${scheme}:${kind}:${id}`,
		url: url(
			scheme === "trait"
				? `/api/unstable/index/traits/${kind}/${id}`
				: `/api/unstable/index/entities/${PLURAL[kind]}/${id}`,
		),
		label,
	};
};

/** static option, or resource outside the index, by id */
const identifier = (value: string | number, label: Label) => ({
	value,
	label,
});

const en = (title: string, description?: string): Label => ({
	en: typeof description === "undefined" ? { title } : { title, description },
});

test("index query", async (t: TestContext) => {
	await using db = await testDatabase(
		"index",
		{ derived: true, index: true },
		undefined,
		// derived is populated alongside
		false,
	);
	populate(db);
	controller = new ControllerIndexQuery(
		new ServiceIndexQuery(db),
		new ServiceIngress({
			external: { authority: "example.com", secure: true },
		}),
		{
			device: async ({ id }: { id: string }) =>
				id === devices.bulb || id === devices.duplicate ? derived : null,
		} as unknown as ServiceSchedulerScheduledDeriveDevice,
	);

	await t.test("lists devices", async (t: TestContext) => {
		const response = await get("devices", {
			path: "/api/unstable/index/entities/devices",
		});
		t.assert.strictEqual(response.code, 200);
		// by count in derived as their options are, those lacking a name or brand left out, as are duplicates
		t.assert.deepStrictEqual(identifiers(response.body), [
			devices.plug,
			devices.bulb,
		]);
		t.assert.strictEqual(response.headers?.["content-range"], "items 0-2/2");

		const search = async (query: Record<string, string | string[]>) =>
			identifiers((await get("devices", { query })).body);

		// names of brands are searched as well
		t.assert.deepStrictEqual(await search({ term: "acme x1" }), [devices.bulb]);
		t.assert.deepStrictEqual(await search({ term: "initech" }), []);
		t.assert.deepStrictEqual(await search({ term: "copy" }), []);
		// categories match descendants
		t.assert.deepStrictEqual(
			await search({ trait: "v1-categories=lighting" }),
			[devices.bulb],
		);
		// same trait matches any, different traits match all
		t.assert.deepStrictEqual(
			await search({
				trait: ["v1-connectivity=wifi", "v1-connectivity=zigbee"],
			}),
			[devices.plug, devices.bulb],
		);
		t.assert.deepStrictEqual(
			await search({
				trait: ["v1-connectivity=zigbee", "v1-width-mm[min]=80"],
			}),
			[devices.plug],
		);
		t.assert.deepStrictEqual(
			await search({ trait: "v1-color-temperature[covers]=3000..6500" }),
			[devices.bulb],
		);
		t.assert.deepStrictEqual(
			await search({ trait: "v1-color-temperature[covers]=2000" }),
			[],
		);
		t.assert.deepStrictEqual(
			await search({ trait: "v1-local-operation=false" }),
			[devices.plug],
		);
		t.assert.deepStrictEqual(await search({ trait: "v1-overview[exists]" }), [
			devices.bulb,
		]);

		t.assert.deepStrictEqual(
			await get("devices", { query: { trait: "v1-photos[exists]" } }),
			{
				code: 400,
				contentType: "text/plain",
				body: "invalid trait filter",
				headers: { "access-control-allow-origin": "*" },
			},
		);
	});

	await t.test("embeds linked entities", async (t: TestContext) => {
		const response = await get("device", { params: { id: devices.bulb } });
		t.assert.strictEqual(response.code, 200);

		const body = response.body as {
			traits: Record<string, unknown>;
			derived: unknown;
		};
		t.assert.deepStrictEqual(body.traits["v1-brand"], {
			type: "instance",
			value: {
				...reference("entity-brand", acme, en("Acme")),
				// links of instances referred to, external resources by id along with their label
				traits: {
					"v1-name": {
						type: "scalar",
						value: "Acme",
						source: community,
						revision: "h",
					},
					"v1-csa-vendor-ids": {
						type: "array",
						value: {
							kind: "identifiers",
							items: [identifier(4447, en("Acme Corp"))],
							total: 1,
							next: undefined,
						},
						source: community,
						revision: "h",
					},
				},
			},
			source: community,
			revision: "h",
		});
		t.assert.deepStrictEqual(body.traits["v1-overview"], {
			translations: {
				en: {
					type: "scalar",
					value: "Bright",
					source: community,
					revision: "h",
				},
			},
		});
		t.assert.deepStrictEqual(body.derived, {
			integration: { domain: "zha", name: "Zigbee Home Automation" },
			first_encountered: "2026-01-01T00:00:00.000Z",
			versions: {
				software: [
					{
						version: "1.0",
						active: 2,
						first_encountered: "2026-01-02T00:00:00.000Z",
					},
				],
				hardware: [],
			},
			entities: [{ domain: "light", original_device_class: undefined }],
		});

		// lacking derived facts, a name, or absent
		for (const id of [devices.plug, devices.nameless, "unknown"]) {
			t.assert.strictEqual(
				(await get("device", { params: { id } })).code,
				404,
				id,
			);
		}
		// duplicates by id
		t.assert.strictEqual(
			(await get("device", { params: { id: devices.duplicate } })).code,
			200,
		);
	});

	await t.test("serves brands and categories", async (t: TestContext) => {
		// by count of devices linking them as their options are, aliases of another brand left out, though served by id
		t.assert.deepStrictEqual(
			identifiers(
				(
					await get("brands", {
						path: "/api/unstable/index/entities/brands",
					})
				).body,
			),
			[acme, globex],
		);
		t.assert.strictEqual(
			(await get("brand", { params: { id: initech } })).code,
			200,
		);
		const brand = (await get("brand", { params: { id: acme } })).body as {
			traits: Record<string, unknown>;
		};
		t.assert.deepStrictEqual(brand.traits["v1-csa-vendor-ids"], {
			type: "array",
			value: {
				kind: "identifiers",
				items: [identifier(4447, en("Acme Corp"))],
				total: 1,
				next: undefined,
			},
			source: community,
			revision: "h",
		});

		const category = (await get("category", { params: { id: "bulb" } }))
			.body as { traits: Record<string, unknown> };
		const lighting = {
			en: { title: "Lighting" },
			de: { title: "Beleuchtung" },
		};
		t.assert.deepStrictEqual(category.traits["v1-parent"], {
			type: "instance",
			value: {
				...reference("entity-category", "lighting", lighting),
				traits: {
					"v1-name": {
						translations: {
							en: {
								type: "scalar",
								value: "Lighting",
								source: community,
								revision: "h",
							},
							de: {
								type: "scalar",
								value: "Beleuchtung",
								source: community,
								revision: "h",
							},
						},
					},
				},
			},
			source: community,
			revision: "h",
		});
		// traits are referred to, labeled by their labels
		t.assert.deepStrictEqual(category.traits["v1-highlights"], {
			type: "array",
			value: {
				kind: "instances",
				items: [
					reference("trait-device", "v1-width-mm", en("Width", "Width.")),
				],
				total: 1,
				next: undefined,
			},
			source: community,
			revision: "h",
		});
		// labeled by data files shipped rather than the database
		t.assert.deepStrictEqual(category.traits["v1-category-ha"], {
			type: "scalar",
			value: identifier("lighting.bulbs_lamps", en("Bulbs & lamps")),
			source: community,
			revision: "h",
		});

		const categories = async (query: Record<string, string>) =>
			identifiers((await get("categories", { query })).body);
		t.assert.deepStrictEqual(await categories({}), [
			"bulb",
			"climate",
			"lighting",
		]);
		t.assert.deepStrictEqual(await categories({ parent: "" }), [
			"climate",
			"lighting",
		]);
		t.assert.deepStrictEqual(await categories({ parent: "lighting" }), [
			"bulb",
		]);
		t.assert.deepStrictEqual(await categories({ term: "beleuchtung" }), [
			"lighting",
		]);

		t.assert.strictEqual(
			(await get("brand", { params: { id: devices.bulb } })).code,
			404,
		);
	});

	await t.test(
		"pages values of traits holding multiple",
		async (t: TestContext) => {
			const vids = (from: number, to: number) =>
				Array.from({ length: to - from }, (_, idx) => {
					const value = 1000 + from + idx;
					return identifier(value, en(value === 1000 ? "Zeta" : String(value)));
				});
			const values = url(
				`/api/unstable/index/entities/brands/${globex}/traits/v1-csa-vendor-ids/value`,
			);

			// the first page served along with the entity
			const brand = (await get("brand", { params: { id: globex } })).body as {
				traits: Record<string, { value: unknown }>;
			};
			t.assert.deepStrictEqual(brand.traits["v1-csa-vendor-ids"]?.value, {
				kind: "identifiers",
				items: vids(0, 20),
				total: 25,
				next: `${values}?page=1&size=20`,
			});

			const trait = async (
				handler: "brandTrait" | "categoryTrait" | "deviceTrait",
				id: string,
				trait: string,
				query: Record<string, string> = {},
			) => await get(handler, { params: { id, trait }, query });

			t.assert.deepStrictEqual(
				(
					(
						await trait("brandTrait", globex, "v1-csa-vendor-ids", {
							page: "1",
							size: "10",
						})
					).body as { value: unknown }
				).value,
				{
					kind: "identifiers",
					items: vids(10, 20),
					total: 25,
					next: `${values}?page=2&size=10`,
				},
			);
			t.assert.deepStrictEqual(
				(
					(
						await trait("brandTrait", globex, "v1-csa-vendor-ids", {
							page: "2",
							size: "10",
						})
					).body as { value: unknown }
				).value,
				{
					kind: "identifiers",
					items: vids(20, 25),
					total: 25,
					next: undefined,
				},
			);

			// of instances, the first page, further pages served as of the entity itself
			t.assert.deepStrictEqual(
				(
					(await trait("deviceTrait", devices.plug, "v1-brand")).body as {
						value: { traits: Record<string, unknown> };
					}
				).value.traits["v1-csa-vendor-ids"],
				{
					type: "array",
					value: {
						kind: "identifiers",
						items: vids(0, 20),
						total: 25,
						next: `${values}?page=1&size=20`,
					},
					source: community,
					revision: "h",
				},
			);

			// links as instances within the window
			const categories = await trait(
				"deviceTrait",
				devices.bulb,
				"v1-categories",
			);
			t.assert.strictEqual(categories.code, 200);
			t.assert.deepStrictEqual(
				identifiers(
					(categories.body as { value: { items: unknown[] } }).value.items,
				),
				["bulb"],
			);
			// links of instances referred to, external resources by id along with their label
			t.assert.deepStrictEqual(
				(
					categories.body as {
						value: { items: { traits: Record<string, unknown> }[] };
					}
				).value.items[0]?.traits,
				{
					"v1-name": {
						translations: {
							en: {
								type: "scalar",
								value: "Bulb",
								source: community,
								revision: "h",
							},
						},
					},
					"v1-parent": {
						type: "reference",
						value: reference("entity-category", "lighting", {
							en: { title: "Lighting" },
							de: { title: "Beleuchtung" },
						}),
						source: community,
						revision: "h",
					},
					"v1-highlights": {
						type: "array",
						value: {
							kind: "references",
							items: [
								reference("trait-device", "v1-width-mm", en("Width", "Width.")),
							],
							total: 1,
							next: undefined,
						},
						source: community,
						revision: "h",
					},
					"v1-category-ha": {
						type: "scalar",
						value: identifier("lighting.bulbs_lamps", en("Bulbs & lamps")),
						source: community,
						revision: "h",
					},
				},
			);
			// single values as served along with the entity
			t.assert.deepStrictEqual(
				(await trait("categoryTrait", "bulb", "v1-category-ha")).body,
				(
					(await get("category", { params: { id: "bulb" } })).body as {
						traits: Record<string, unknown>;
					}
				).traits["v1-category-ha"],
			);
			// duplicates by id
			t.assert.strictEqual(
				(await trait("deviceTrait", devices.duplicate, "v1-name")).code,
				200,
			);

			// not set, undefined, or of entities not served
			for (const [id, name] of [
				[devices.plug, "v1-overview"],
				[devices.plug, "v1-unknown"],
				[devices.nameless, "v1-brand"],
				["unknown", "v1-name"],
			] as const) {
				t.assert.strictEqual(
					(await trait("deviceTrait", id, name)).code,
					404,
					`${id} ${name}`,
				);
			}
		},
	);

	await t.test("serves trait definitions", async (t: TestContext) => {
		const traits = (await get("traits", { params: { entity: "device" } }))
			.body as { id: string }[];
		// not a trait type
		t.assert.deepStrictEqual(identifiers(traits), [
			"v1-brand",
			"v1-categories",
			"v1-color-temperature",
			"v1-connectivity",
			"v1-duplicate-of",
			"v1-local-operation",
			"v1-name",
			"v1-overview",
			"v1-successor-devices",
			"v1-width-mm",
		]);
		// of the kind alone
		t.assert.deepStrictEqual(
			identifiers((await get("traits", { params: { entity: "brand" } })).body),
			["v1-alias-of", "v1-csa-vendor-ids", "v1-name"],
		);

		// ordered by trait, across pages
		const paged = await get("traits", {
			path: "/api/unstable/index/traits/device?page=0&size=10",
			params: { entity: "device" },
			query: { page: "0", size: "10" },
		});
		t.assert.deepStrictEqual(identifiers(paged.body), identifiers(traits));
		t.assert.strictEqual(paged.headers?.["content-range"], "items 0-10/10");
		// past the last page, still counted
		t.assert.strictEqual(
			(
				await get("traits", {
					params: { entity: "device" },
					query: { page: "1", size: "10" },
				})
			).headers?.["content-range"],
			"items 10-10/10",
		);

		t.assert.deepStrictEqual(
			(
				await get("trait", {
					params: { entity: "device", trait: "v1-connectivity" },
				})
			).body,
			{
				id: "v1-connectivity",
				url: url("/api/unstable/index/traits/device/v1-connectivity"),
				entity: "device",
				type: "picker",
				unit: undefined,
				pattern: { multiple: true },
				options: {
					items: [
						identifier("zigbee", {
							en: { title: "Zigbee" },
							de: { title: "Zigbee" },
						}),
						// untitled
						identifier("wifi", en("wifi")),
					],
					total: 2,
					next: undefined,
				},
				translations: {
					en: {
						label: "Connectivity",
						description: "Supported standards.",
						hint: "Radios built in.",
						placeholder: undefined,
						options: { zigbee: { title: "Zigbee" } },
					},
					de: {
						label: "Konnektivität",
						description: "",
						hint: undefined,
						placeholder: undefined,
						options: { zigbee: { title: "Zigbee" } },
					},
				},
				revision: "d",
			},
		);
		t.assert.strictEqual(
			(
				await get("trait", {
					params: { entity: "brand", trait: "v1-connectivity" },
				})
			).code,
			404,
		);
	});

	await t.test("lists options of pickers", async (t: TestContext) => {
		const options = async (
			entity: string,
			trait: string,
			query: Record<string, string> = {},
		) => get("traitOptions", { params: { entity, trait }, query });

		t.assert.deepStrictEqual(
			(await options("device", "v1-brand", { term: "glob" })).body,
			[{ ...reference("entity-brand", globex, en("Globex")), count: 1 }],
		);
		// devices by their count in derived, brands by indexed devices linking them or their aliases, duplicates and aliases left out
		t.assert.deepStrictEqual((await options("device", "v1-brand")).body, [
			{ ...reference("entity-brand", acme, en("Acme")), count: 2 },
			{ ...reference("entity-brand", globex, en("Globex")), count: 1 },
		]);
		t.assert.deepStrictEqual(
			(await options("device", "v1-successor-devices")).body,
			[
				{ ...reference("entity-device", devices.plug, en("Plug")), count: 50 },
				{
					...reference("entity-device", devices.bulb, en("Bulb X1")),
					count: 5,
				},
			],
		);
		// categories by their count, then by name, counted by indexed devices linking them directly, not by those of descendants
		t.assert.deepStrictEqual((await options("device", "v1-categories")).body, [
			{ ...reference("entity-category", "climate", en("Climate")), count: 2 },
			{ ...reference("entity-category", "bulb", en("Bulb")), count: 1 },
			{
				...reference("entity-category", "lighting", {
					en: { title: "Lighting" },
					de: { title: "Beleuchtung" },
				}),
				count: 0,
			},
		]);
		t.assert.deepStrictEqual(
			(await options("category", "v1-highlights", { term: "width" })).body,
			[reference("trait-device", "v1-width-mm", en("Width", "Width."))],
		);
		t.assert.deepStrictEqual(
			(await options("brand", "v1-csa-vendor-ids")).body,
			[identifier(4447, en("Acme Corp")), identifier(1000, en("Zeta"))],
		);
		// listed from data files shipped
		const ha = await options("category", "v1-category-ha", {
			term: "bulbs lamps",
		});
		t.assert.deepStrictEqual(ha.body, [
			identifier("lighting.bulbs_lamps", en("Bulbs & lamps")),
		]);
		t.assert.strictEqual(ha.headers?.["content-range"], "items 0-1/1");
		// not a picker
		t.assert.strictEqual((await options("device", "v1-width-mm")).code, 404);
	});

	await t.test("counts trait values", async (t: TestContext) => {
		const ref = (value: string) => identifier(value, en(value));
		const zigbee = identifier("zigbee", {
			en: { title: "Zigbee" },
			de: { title: "Zigbee" },
		});
		const acmeRef = reference("entity-brand", acme, en("Acme"));
		const globexRef = reference("entity-brand", globex, en("Globex"));
		const climate = reference("entity-category", "climate", en("Climate"));

		/** trait → distribution, keeping the order of the response */
		const distribution = async (
			entity: string,
			query: Record<string, string> = {},
		) =>
			Object.fromEntries(
				(
					(await get("distribution", { params: { entity }, query })).body as {
						id: string;
						distribution: unknown;
					}[]
				).map(({ id, distribution }) => [id, distribution]),
			);

		// definitions along with distributions, ordered by trait, definitions without options of their own
		const entries = (
			await get("distribution", { params: { entity: "device" } })
		).body as { id: string }[];
		t.assert.deepStrictEqual(
			identifiers(entries),
			identifiers(entries).toSorted(),
		);
		t.assert.deepStrictEqual(
			entries.find(({ id }) => id === "v1-width-mm"),
			{
				id: "v1-width-mm",
				url: url("/api/unstable/index/traits/device/v1-width-mm"),
				entity: "device",
				type: "number",
				unit: "mm",
				pattern: undefined,
				options: undefined,
				translations: {
					en: {
						label: "Width",
						description: "Width.",
						hint: undefined,
						placeholder: undefined,
						options: undefined,
					},
				},
				revision: "d",
				distribution: { kind: "bounds", min: 60, max: 90, count: 2 },
			},
		);
		// pickers along with their options present among matches alone
		t.assert.strictEqual(
			(
				entries.find(({ id }) => id === "v1-connectivity") as {
					options?: unknown;
				}
			).options,
			undefined,
		);

		// options most counted first, link traits referring to what they link to
		t.assert.deepStrictEqual(await distribution("device"), {
			"v1-brand": {
				kind: "options",
				options: [
					...[
						{ id: acme, ref: acmeRef },
						{ id: globex, ref: globexRef },
					]
						.toSorted((a, b) => a.id.localeCompare(b.id))
						.map(({ ref }) => ({ ...ref, count: 1 })),
				],
			},
			"v1-categories": {
				kind: "options",
				options: [
					{
						...reference("entity-category", "bulb", en("Bulb")),
						count: 1,
					},
					{ ...climate, count: 1 },
				],
			},
			"v1-color-temperature": {
				kind: "bounds",
				min: 2700,
				max: 6500,
				count: 1,
			},
			"v1-connectivity": {
				kind: "options",
				options: [
					{ ...zigbee, count: 2 },
					{ ...ref("wifi"), count: 1 },
				],
			},
			"v1-local-operation": {
				kind: "options",
				options: [
					{ value: false, count: 1 },
					{ value: true, count: 1 },
				],
			},
			"v1-name": { kind: "presence", count: 2 },
			"v1-overview": { kind: "presence", count: 1 },
			"v1-width-mm": { kind: "bounds", min: 60, max: 90, count: 2 },
		});
		t.assert.deepStrictEqual(
			await distribution("device", { trait: "v1-local-operation=false" }),
			{
				"v1-brand": {
					kind: "options",
					options: [{ ...globexRef, count: 1 }],
				},
				"v1-categories": {
					kind: "options",
					options: [{ ...climate, count: 1 }],
				},
				"v1-connectivity": {
					kind: "options",
					options: [
						{ ...ref("wifi"), count: 1 },
						{ ...zigbee, count: 1 },
					],
				},
				"v1-local-operation": {
					kind: "options",
					options: [{ value: false, count: 1 }],
				},
				"v1-name": { kind: "presence", count: 1 },
				"v1-width-mm": { kind: "bounds", min: 90, max: 90, count: 1 },
			},
		);
		// traits linked to are referred to, labeled by their labels
		const categories = (await distribution("category"))["v1-highlights"];
		t.assert.deepStrictEqual(categories, {
			kind: "options",
			options: [
				{
					...reference("trait-device", "v1-width-mm", en("Width", "Width.")),
					count: 1,
				},
			],
		});

		// external resources most counted first, then by title
		const vendors = (
			(await distribution("brand")) as Record<
				string,
				{
					options: { value: string; label: { en: { title: string } } }[];
				}
			>
		)["v1-csa-vendor-ids"]?.options.map(
			({ value, label }) => `${value}:${label.en.title}`,
		);
		t.assert.deepStrictEqual(vendors, [
			...Array.from({ length: 24 }, (_, idx) => `${1001 + idx}:${1001 + idx}`),
			"4447:Acme Corp",
			"1000:Zeta",
		]);

		// resources shipped as data files most counted first, then by name
		t.assert.deepStrictEqual(
			(await distribution("category"))["v1-category-ha"],
			{
				kind: "options",
				options: [
					{
						...identifier("sensors.air_quality", en("Air quality")),
						count: 1,
					},
					{
						...identifier("lighting.bulbs_lamps", en("Bulbs & lamps")),
						count: 1,
					},
				],
			},
		);

		t.assert.strictEqual(
			(
				await get("distribution", {
					params: { entity: "brand" },
					query: { trait: "v1-width-mm[exists]" },
				})
			).code,
			400,
		);
	});
});
