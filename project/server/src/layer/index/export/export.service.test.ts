import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { logger } from "../../../logger.ts";
import * as headDelete from "../../../service/database/query/index/head-delete.ts";
import { testDatabase } from "../../../service/database/utility.ts";
import { HEAD_ENTITY_INSERTS } from "../index.service.ts";
import { parseIndexJsonTree } from "../json.ts";
import { shard } from "../locate.ts";
import { ServiceIndexExportCorrelateDcl } from "./correlate/dcl.service.ts";
import { IndexExportDeriveDevice } from "./derive/device.ts";
import {
	IndexExportTreeMalformedError,
	ServiceIndexExport,
} from "./export.service.ts";
import { IndexExportTree } from "./tree.ts";

import type { IDatabase } from "../../../service/database/index.ts";

logger.silent = true;

// indexed under the identifier the export derives for it
const brand = IndexExportDeriveDevice.brand("Acme");
const alias = "522f6647-40a2-475c-ba32-8c3dd554c0f5" as const;

const devices = {
	indexed: "aaaa0000-0000-4000-8000-000000000000",
	bulb: "bbbb0000-0000-4000-8000-000000000000",
	plug: "cccc0000-0000-4000-8000-000000000000",
	cover: "dddd0000-0000-4000-8000-000000000000",
	malformed: "eeee0000-0000-4000-8000-000000000000",
	nameless: "ffff0000-0000-4000-8000-000000000000",
} as const;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const linked = (link: string, source: unknown = { kind: "ha-telemetry" }) =>
	json({ link, source });

const linkedAll = (
	links: string[],
	source: unknown = { kind: "ha-telemetry" },
) => json({ links, source });

const node = (value: unknown) => ({
	content: parseIndexJsonTree("value.json", json(value)),
});

const seed = new IndexExportTree([
	["traits/devices/v1-name/definition.jsonc", node("name")],
	["traits/devices/v1-overview/definition.jsonc", node("overview")],
	...["lighting", "bulb", "networking", "router", "device-tracker"].map(
		(category) =>
			[
				`entities/categories/${category}/v1-name/en.json`,
				node(category),
			] as const,
	),
	[
		"entities/categories/bulb/v1-category-ha.json",
		node({ value: "lighting.bulbs_lamps", source: { kind: "community" } }),
	],
]);

const value = (value: unknown, kind = "ha-telemetry") =>
	json({ value, source: { kind } });

const entities = (...entities: [string, string | null][]) =>
	JSON.stringify(
		entities.map(([domain, original_device_class]) => ({
			domain,
			original_device_class,
		})),
	);

/** head of entities rebuilt from history as indexing does, definitions kept, within a transaction as entities are referenced deferred */
const rebuild = (db: IDatabase<"index">) => {
	db.raw.exec("begin");
	for (const [name, { query }] of Object.entries(headDelete)) {
		if (!name.startsWith("deleteHeadTrait")) {
			db.raw.exec(query);
		}
	}
	for (const { query } of HEAD_ENTITY_INSERTS) {
		db.raw.exec(query);
	}
	db.raw.exec("commit");
};

const populate = (db: IDatabase<"index">) => {
	db.raw.exec(`
		insert into history (hash, sequence, created_at) values ('h', 0, 0);
		insert into head_trait_definition (entity_kind, trait, value, history_hash) values
			('device', 'v1-name', '{"type": "text"}', 'h'),
			('brand', 'v1-name', '{"type": "text"}', 'h'),
			('brand', 'v1-alias-of', '{"type": "picker", "resource": {"type": "internal", "id": "entity-brand"}}', 'h'),
			('category', 'v1-name', '{"type": "text", "translated": true}', 'h');
	`);
	db.raw.exec(
		`insert into history_change_entity (id, history_hash, entity_kind, entity_id, trait, language, change, source) values
			('1', 'h', 'brand', @brand, 'v1-name', null, '{"kind": "added", "value": "Acme"}', '{"kind": "community"}'),
			('2', 'h', 'brand', @alias, 'v1-name', null, '{"kind": "added", "value": "ACME"}', '{"kind": "community"}'),
			('3', 'h', 'brand', @alias, 'v1-alias-of', null, json_object('kind', 'added', 'value', @brand), '{"kind": "community"}'),
			('4', 'h', 'device', @device, 'v1-name', null, '{"kind": "added", "value": "Indexed"}', '{"kind": "community"}'),
			('5', 'h', 'category', 'networking', 'v1-name', 'en', '{"kind": "added", "value": "Networking"}', '{"kind": "community"}')`,
		{ brand, alias, device: devices.indexed },
	);
	rebuild(db);

	const insert = (
		id: string,
		integration: string,
		manufacturer: string,
		model: string | null,
		model_id: string | null,
		entities: string,
		canonical: string | null,
	) =>
		db.raw.exec(
			"insert into derived.derived_device (id, integration, manufacturer, model, model_id, entities, count, derived_device_id_canonical) values (@id, @integration, @manufacturer, @model, @model_id, @entities, 1, @canonical)",
			{ id, integration, manufacturer, model, model_id, entities, canonical },
		);

	insert(devices.indexed, "hue", "Acme", "Indexed", null, "[]", null);
	insert(
		devices.bulb,
		"zha",
		"acme ",
		"Bulb",
		"X1",
		entities(
			["light", null],
			["sensor", "temperature"],
			["sensor", "carbon_dioxide"],
			["sensor", "battery"],
			["binary_sensor", "carbon_monoxide"],
			["update", "firmware"],
		),
		null,
	);
	insert(
		devices.plug,
		"lifx",
		"Globex",
		"Plug X1",
		"x1",
		entities(
			["cover", "blind"],
			["cover", "shutter"],
			["sensor", "power"],
			["sensor", "energy"],
		),
		devices.bulb,
	);
	insert(
		devices.cover,
		"zwave_js",
		"Globex",
		null,
		"G2",
		entities(["cover", "awning"]),
		null,
	);
	insert(
		devices.malformed,
		"vodafone_station",
		"Globex",
		"E1",
		null,
		"nope",
		null,
	);

	// skipped, along with its brand
	insert(devices.nameless, "hue", "Initech", "", null, "[]", null);
};

const flatten = (entries: IndexExportTree) =>
	Object.fromEntries(
		[...entries].map(([path, node]) => [path, node.content.toString()]),
	);

test("index export", async (t: TestContext) => {
	await t.test("exports devices not indexed yet", async (t: TestContext) => {
		await using db = await testDatabase(
			"index",
			{ derived: true, index: true },
			undefined,
			false,
		);
		populate(db);

		const { entries, stats } = await new ServiceIndexExport(
			db,
			new ServiceIndexExportCorrelateDcl(db),
		).export({ seed });

		// seeded category names lack a source
		t.assert.deepStrictEqual(Object.fromEntries(stats.traits), {
			malformed: 4,
			community: 1,
			"ha-telemetry": 9,
			inferred: 9,
		});

		const brands = [...entries.keys()]
			.map(
				(path) =>
					/^entities\/brands\/(..)\/(..)\/([^/]+)\/v1-name\.json$/.exec(
						path,
					)?.[3],
			)
			.filter((id) => typeof id !== "undefined");
		t.assert.strictEqual(brands.length, 1);

		const [globex] = brands;
		t.assert.match(
			globex,
			/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);

		const bulb = shard("devices", devices.bulb);
		const plug = shard("devices", devices.plug);
		const cover = shard("devices", devices.cover);
		const malformed = shard("devices", devices.malformed);
		const inferred = { kind: "inferred" };

		t.assert.deepStrictEqual(flatten(entries), {
			"traits/devices/v1-overview/definition.jsonc": json("overview"),

			"entities/categories/lighting/v1-name/en.json": json("lighting"),
			"entities/categories/bulb/v1-name/en.json": json("bulb"),
			"entities/categories/bulb/v1-category-ha.json": json({
				value: "lighting.bulbs_lamps",
				source: { kind: "community" },
			}),
			"entities/categories/router/v1-name/en.json": json("router"),
			"entities/categories/device-tracker/v1-name/en.json":
				json("device-tracker"),

			[`${bulb}/v1-name.json`]: value("Bulb (X1)"),
			[`${bulb}/v1-brand.json`]: linked(`entity:brand:${brand}`),
			[`${bulb}/v1-connectivity.json`]: json({
				values: ["zigbee"],
				source: inferred,
			}),
			[`${bulb}/v1-local-operation.json`]: value(true, "inferred"),

			[`${plug}/v1-name.json`]: value("Plug (x1)"),
			[`${shard("brands", globex)}/v1-name.json`]: value("Globex"),
			[`${plug}/v1-brand.json`]: linked(`entity:brand:${globex}`),
			[`${plug}/v1-duplicate-of.json`]: linked(
				`entity:device:${devices.bulb}`,
				inferred,
			),
			[`${plug}/v1-categories.json`]: linkedAll(
				["entity:category:bulb"],
				inferred,
			),
			// integration on the local network
			[`${plug}/v1-local-operation.json`]: value(true, "inferred"),

			[`${cover}/v1-name.json`]: value("G2"),
			[`${cover}/v1-brand.json`]: linked(`entity:brand:${globex}`),
			[`${cover}/v1-connectivity.json`]: json({
				values: ["zwave"],
				source: inferred,
			}),
			[`${cover}/v1-local-operation.json`]: value(true, "inferred"),

			[`${malformed}/v1-name.json`]: value("E1"),
			[`${malformed}/v1-brand.json`]: linked(`entity:brand:${globex}`),
			[`${malformed}/v1-categories.json`]: linkedAll(
				["entity:category:router", "entity:category:device-tracker"],
				inferred,
			),
			[`${malformed}/v1-local-operation.json`]: value(true, "inferred"),
		});

		// linked categories are part of the tree
		for (const node of entries.values()) {
			const contents = node.content.toValue();
			const links =
				typeof contents === "object" && contents !== null && "links" in contents
					? contents.links
					: undefined;
			for (const link of Array.isArray(links) ? links : []) {
				const category =
					typeof link === "string"
						? /^entity:category:(.+)$/.exec(link)?.[1]
						: undefined;
				if (typeof category !== "undefined") {
					t.assert.ok(
						[...entries.keys()].some((path) =>
							path.startsWith(`entities/categories/${category}/`),
						),
						category,
					);
				}
			}
		}
	});

	await t.test("reexports when asked to", async (t: TestContext) => {
		await using db = await testDatabase(
			"index",
			{ derived: true, index: true },
			undefined,
			false,
		);
		populate(db);

		const { entries } = await new ServiceIndexExport(
			db,
			new ServiceIndexExportCorrelateDcl(db),
		).export({
			seed,
			reexport: true,
		});

		for (const path of seed.keys()) {
			t.assert.ok(entries.has(path), path);
		}
		t.assert.ok(
			entries.has(`${shard("devices", devices.indexed)}/v1-name.json`),
		);
	});

	await t.test("reads dcl and curated vendor ids", async (t: TestContext) => {
		await using db = await testDatabase(
			"index",
			{ derived: true, index: true },
			undefined,
			false,
		);
		populate(db);

		// curated vendor id, as indexed
		db.raw.exec(
			`insert into head_trait_definition (entity_kind, trait, value, history_hash) values
				('brand', 'v1-csa-vendor-ids', '{"type": "picker", "resource":{"type":"external","id":"csa-vendor"}, "pattern": {"multiple": true}}', 'h')`,
		);
		db.raw.exec(
			`insert into history_change_entity (id, history_hash, entity_kind, entity_id, trait, language, change, source) values
				('vids', 'h', 'brand', @brand, 'v1-csa-vendor-ids', null, '{"kind": "added", "value": [1]}', '{"kind": "community"}')`,
			{ brand },
		);
		rebuild(db);
		db.raw.exec(`
			insert into external_dcl_vendor (vid, name, company_legal_name, landing_page_url) values
				(1, 'Acme', null, 'https://acme.example'),
				(2, 'Globex', 'Globex Inc.', ' https://globex.example '),
				(3, 'ACME', null, '');
			insert into external_dcl_model (vid, pid, product_name, product_label, commissioning_custom_flow, user_manual_url, support_url) values
				(1, 1, 'Acme Bulb X1', null, 2, ' https://acme.example/x1.pdf ', 'acme.example/support'),
				(1, 2, 'Bulb X1', 'Test', 0, null, null),
				(3, 1, 'Bulb X1', null, 0, null, null),
				(2, 7, 'Plug X1', null, 0, null, null),
				(2, 8, 'PLUG-X1', null, 0, null, null);
			insert into external_dcl_compliance (vid, pid, software_version, certification_type, certification_status, date, cd_certificate_id, transport) values
				(1, 1, 1, 'matter', 2, '2026-01-01', ' CSA1 ', 'thread,bluetooth'),
				(1, 2, 1, 'matter', 2, '2026-01-01', 'CSA9', 'wi-fi'),
				(2, 7, 1, 'matter', 2, '2025-01-01', 'CSA2', 'wi-fi'),
				(2, 7, 2, 'matter', 2, '2026-01-01', 'CSA3', 'wi-fi'),
				(2, 8, 1, 'matter', 2, '2026-01-01', 'CSA4', 'wi-fi');
		`);

		const entries = flatten(
			(
				await new ServiceIndexExport(
					db,
					new ServiceIndexExportCorrelateDcl(db),
				).export({ seed })
			).entries,
		);

		const csa = (value: unknown) =>
			json({ value, source: { kind: "database", value: "csa" } });
		const bulb = shard("devices", devices.bulb);

		// curated vendor ids taken from the index, those inferred by name would disagree (`ACME`)
		t.assert.strictEqual(
			entries[`${bulb}/v1-matter-certificate-id.json`],
			csa("CSA1"),
		);
		// trimmed as read from the ledger
		t.assert.strictEqual(
			entries[`${bulb}/v1-user-manual-url.json`],
			csa("https://acme.example/x1.pdf"),
		);
		t.assert.ok(
			!(`${shard("brands", brand)}/v1-csa-vendor-ids.json` in entries),
		);

		// of the vendor inferred by name, trimmed as read from the ledger, those of indexed brands left out
		t.assert.strictEqual(
			entries[
				`${shard("brands", IndexExportDeriveDevice.brand("Globex"))}/v1-landing-page-url.json`
			],
			json({ value: "https://globex.example", source: { kind: "inferred" } }),
		);
		t.assert.ok(
			!(`${shard("brands", brand)}/v1-landing-page-url.json` in entries),
		);
	});
});

test("index export tree", async (t: TestContext) => {
	const directory = await mkdtemp(join(tmpdir(), "index-export-tree-"));
	t.after(() => rm(directory, { recursive: true, force: true }));

	await mkdir(join(directory, "traits/devices/trait/translations"), {
		recursive: true,
	});
	await writeFile(
		join(directory, "traits/devices/trait/definition.jsonc"),
		'{\n  // comment\n  "type": "toggle",\n}\n',
	);
	await writeFile(
		join(directory, "traits/devices/trait/translations/en.json"),
		'{"label":"Trait"}',
	);
	await mkdir(join(directory, "traits/devices/alias"));
	await symlink(
		"../trait/definition.jsonc",
		join(directory, "traits/devices/alias/definition.jsonc"),
	);
	await writeFile(join(directory, "traits/populate.ts"), "");
	await writeFile(join(directory, "README.md"), "");
	await writeFile(join(directory, "other.json"), "{");
	await mkdir(join(directory, "other"));
	await writeFile(join(directory, "other/value.json"), "{");
	await mkdir(join(directory, "entities"));
	await writeFile(join(directory, "entities/value.json"), '{"value":1}');
	// `link` encoding
	await mkdir(join(directory, "entities/device"), { recursive: true });
	await writeFile(
		join(directory, "entities/device/v1-categories.json"),
		'{"links":["entity:category:category"]}',
	);
	// symlinks aren't part of the tree, nor descended into
	await mkdir(join(directory, "entities/parent/v1-name"), { recursive: true });
	await writeFile(
		join(directory, "entities/parent/v1-name/value.json"),
		'{"value":3}',
	);
	await symlink("../parent", join(directory, "entities/device/v1-parent"));

	// readdir order is filesystem dependent, contents are kept verbatim
	t.assert.deepStrictEqual(
		flatten(await ServiceIndexExport.fromTree(directory)),
		{
			"entities/device/v1-categories.json":
				'{"links":["entity:category:category"]}',
			"entities/parent/v1-name/value.json": '{"value":3}',
			"entities/value.json": '{"value":1}',
			"traits/devices/trait/definition.jsonc":
				'{\n  // comment\n  "type": "toggle",\n}\n',
			"traits/devices/trait/translations/en.json": '{"label":"Trait"}',
		},
	);

	await mkdir(join(directory, "traits/devices/malformed"));
	for (const [path, content, error] of [
		[
			"traits/devices/malformed/definition.jsonc",
			"{",
			IndexExportTreeMalformedError,
		],
		// comments are exclusive to `.jsonc`
		[
			"traits/commented.json",
			'{"value":2 /* comment */}',
			IndexExportTreeMalformedError,
		],
		// `.jsonc` is exclusive to definitions
		["entities/commented.jsonc", '{"value":2}', IndexExportTreeMalformedError],
		[
			"traits/devices/trait/translations/de.jsonc",
			'{"label":"Merkmal"}',
			IndexExportTreeMalformedError,
		],
		// definitions are `.jsonc`, even when well-formed
		[
			"traits/devices/malformed/definition.json",
			"{}",
			IndexExportTreeMalformedError,
		],
	] as const) {
		await writeFile(join(directory, path), content);
		await t.assert.rejects(ServiceIndexExport.fromTree(directory), error, path);
		await rm(join(directory, path));
	}
});

test("index export database", async (t: TestContext) => {
	await using db = await testDatabase("index", {
		derived: false,
		index: true,
	});

	const community = { kind: "community", url: "https://example.com" };
	const telemetry = { kind: "ha-telemetry" };
	const rows = [
		["brand", brand, "v1-name", null, "Acme", community],
		["brand", brand, "v1-csa-vendor-ids", null, [1, 2], community],
		["device", devices.bulb, "v1-name", null, "Bulb", telemetry],
		["device", devices.bulb, "v1-brand", null, brand, community],
		[
			"device",
			devices.bulb,
			"v1-categories",
			null,
			["bulb", "lighting"],
			community,
		],
		// definition removed since
		["device", devices.bulb, "v1-gone", null, "gone", community],
		["category", "lighting", "v1-name", "en", "Lighting", community],
		["category", "bulb", "v1-name", "en", "Bulb", community],
		["category", "bulb", "v1-parent", null, "lighting", community],
	] as const;

	db.raw.exec(`
		insert into history (hash, sequence, created_at) values ('h', 0, 0);
		insert into head_trait_definition (entity_kind, trait, value, history_hash) values
			('brand', 'v1-name', '{"$schema":"../../../schemas/trait-definition.json","type":"text"} // comment', 'h'),
			('brand', 'v1-csa-vendor-ids', '{"type":"picker","resource":{"type":"external","id":"csa-vendor"},"pattern":{"multiple":true}}', 'h'),
			('device', 'v1-name', '{"type":"text"}', 'h'),
			('device', 'v1-brand', '{"type":"picker","resource":{"type":"internal","id":"entity-brand"}}', 'h'),
			('device', 'v1-categories', '{"type":"picker","resource":{"type":"internal","id":"entity-category"},"pattern":{"multiple":true}}', 'h'),
			('category', 'v1-name', '{"type":"text","translated":true}', 'h'),
			('category', 'v1-parent', '{"type":"picker","resource":{"type":"internal","id":"entity-category"}}', 'h');
		insert into head_trait_translation (entity_kind, trait, language, value, history_hash) values
			('device', 'v1-name', 'en', '{"label":"Name"}', 'h');
	`);

	for (const [
		idx,
		[kind, id, trait, language, value, source],
	] of rows.entries()) {
		db.raw.exec(
			"insert into history_change_entity (id, history_hash, entity_kind, entity_id, trait, language, change, source) values (@idx, 'h', @kind, @id, @trait, @language, @change, @source)",
			{
				idx: String(idx),
				kind,
				id,
				trait,
				language,
				change: JSON.stringify({ kind: "added", value }),
				source: JSON.stringify(source),
			},
		);
	}
	rebuild(db);

	const bulb = shard("devices", devices.bulb);

	const exported = await new ServiceIndexExport(
		db,
		new ServiceIndexExportCorrelateDcl(db),
	).fromIndex();
	t.assert.deepStrictEqual(flatten(exported), {
		"traits/brands/v1-name/definition.jsonc":
			'{"$schema":"../../../schemas/trait-definition.json","type":"text"} // comment',
		"traits/brands/v1-csa-vendor-ids/definition.jsonc":
			'{"type":"picker","resource":{"type":"external","id":"csa-vendor"},"pattern":{"multiple":true}}',
		"traits/devices/v1-name/definition.jsonc": '{"type":"text"}',
		"traits/devices/v1-name/translations/en.json": json({ label: "Name" }),
		"traits/devices/v1-brand/definition.jsonc":
			'{"type":"picker","resource":{"type":"internal","id":"entity-brand"}}',
		"traits/devices/v1-categories/definition.jsonc":
			'{"type":"picker","resource":{"type":"internal","id":"entity-category"},"pattern":{"multiple":true}}',
		"traits/categories/v1-name/definition.jsonc":
			'{"type":"text","translated":true}',
		"traits/categories/v1-parent/definition.jsonc":
			'{"type":"picker","resource":{"type":"internal","id":"entity-category"}}',

		[`${shard("brands", brand)}/v1-name.json`]: json({
			value: "Acme",
			source: community,
		}),
		// resources outside the tree are picked by id
		[`${shard("brands", brand)}/v1-csa-vendor-ids.json`]: json({
			values: [1, 2],
			source: community,
		}),
		[`${bulb}/v1-name.json`]: value("Bulb"),
		[`${bulb}/v1-brand.json`]: linked(`entity:brand:${brand}`, community),
		[`${bulb}/v1-categories.json`]: linkedAll(
			["entity:category:bulb", "entity:category:lighting"],
			community,
		),
		"entities/categories/lighting/v1-name/en.json": json({
			value: "Lighting",
			source: community,
		}),
		"entities/categories/bulb/v1-name/en.json": json({
			value: "Bulb",
			source: community,
		}),
		"entities/categories/bulb/v1-parent.json": linked(
			"entity:category:lighting",
			community,
		),
	});

	// written and read back as is
	const directory = await mkdtemp(join(tmpdir(), "index-export-roundtrip-"));
	t.after(() => rm(directory, { recursive: true, force: true }));
	await exported.write(directory);
	t.assert.deepStrictEqual(
		flatten(await ServiceIndexExport.fromTree(directory)),
		flatten(exported),
	);
});
