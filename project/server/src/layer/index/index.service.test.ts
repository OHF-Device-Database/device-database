import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { logger } from "../../logger.ts";
import { testDatabaseSwappable } from "../../service/database/utility.ts";
import { changes } from "./forge/base.ts";
import { advance, encoding, restore, ServiceIndex } from "./index.service.ts";
import { shard } from "./locate.ts";

import type { IDatabase } from "../../service/database/index.ts";
import type {
	IndexForge,
	IndexForgeChange,
	IndexForgeCommit,
	IndexForgeEntry,
} from "./forge/base.ts";

logger.silent = true;

test("index trait encoding", (t: TestContext) => {
	for (const [definition, expected] of [
		[{ type: "toggle" }, "value"],
		[{ type: "text", translated: true }, "multilingual-value"],
		[
			{ type: "picker", resource: { type: "none" }, options: [{ id: "a" }] },
			"value",
		],
		[
			{
				type: "picker",
				resource: { type: "external", id: "csa-vendor" },
				pattern: { multiple: true },
			},
			"value",
		],
		[
			{ type: "picker", resource: { type: "internal", id: "entity-brand" } },
			"link",
		],
		[
			{
				type: "picker",
				resource: { type: "internal", id: "trait-device" },
				pattern: { multiple: true },
			},
			"link",
		],
		// resources as plain ids, or internal ones not living in the tree
		[{ type: "picker", resource: "entity-brand" }, null],
		[
			{
				type: "picker",
				resource: { type: "internal", id: "csa-vendor" },
			},
			null,
		],
		[{ type: "picker", resource: { type: "external" } }, null],
	] as const) {
		t.assert.strictEqual(
			encoding(definition),
			expected,
			JSON.stringify(definition),
		);
	}
});

const hash = (content: string) =>
	createHash("sha1").update(content).digest("hex");

type File = { content: string; symlink?: true };
type Commit = {
	hash: string;
	parent?: string;
	files: Record<string, File>;
};

const tree = (files: Record<string, File>): IndexForgeEntry[] =>
	Object.entries(files).map(([path, file]) => ({
		path,
		mode: file.symlink ? "120000" : "100644",
		hash: hash(file.content),
	}));

/** in-memory forge, a commit's tree shares its hash, blobs are addressed by content hash */
class FakeForge implements IndexForge {
	readonly commits = new Map<string, Commit>();
	tip = "";
	readonly calls: string[] = [];

	commit(commit: Commit) {
		this.commits.set(commit.hash, commit);
		this.tip = commit.hash;
	}

	async head(): Promise<string> {
		this.calls.push("head");
		return this.tip;
	}

	async *ancestry(id: string): AsyncIterable<IndexForgeCommit> {
		this.calls.push(`ancestry ${id}`);

		let commit = this.commits.get(id);
		while (typeof commit !== "undefined") {
			yield {
				hash: commit.hash,
				tree: commit.hash,
				createdAt: 0,
				author: { kind: "github", id: 1 },
			};
			commit = this.commits.get(commit.parent ?? "");
		}
	}

	async tree(id: string): Promise<IndexForgeEntry[]> {
		this.calls.push(`tree ${id}`);

		const commit = this.commits.get(id);
		if (typeof commit === "undefined") {
			throw new Error(`unknown tree <${id}>`);
		}

		return tree(commit.files);
	}

	async diff(from: string, to: string): Promise<IndexForgeChange[]> {
		this.calls.push(`diff ${from} ${to}`);

		const [before, after] = [from, to].map((id) => {
			const commit = this.commits.get(id);
			if (typeof commit === "undefined") {
				throw new Error(`unknown tree <${id}>`);
			}
			return tree(commit.files);
		});
		return changes(before ?? [], after ?? []);
	}

	async blob(id: string): Promise<Buffer> {
		for (const commit of this.commits.values()) {
			for (const file of Object.values(commit.files)) {
				if (hash(file.content) === id) {
					return Buffer.from(file.content);
				}
			}
		}

		throw new Error(`unknown blob <${id}>`);
	}
}

const brand = "41423942-68d6-4498-866b-79ea0e174db9";
const alias = "522f6647-40a2-475c-ba32-8c3dd554c0f5";
const device = "45d6718c-bb96-4a86-b646-94418980cb88";

const value = (value: unknown, source: unknown = { kind: "inferred" }) => ({
	content: JSON.stringify({ value, source }),
});

const linked = (link: string, source: unknown = { kind: "inferred" }) => ({
	content: JSON.stringify({ link, source }),
});

const linkedAll = (
	links: unknown[],
	source: unknown = { kind: "inferred" },
) => ({
	content: JSON.stringify({ links, source }),
});

const definition = (definition: Record<string, unknown>) => ({
	content: JSON.stringify(definition),
});

const text = definition({ type: "text" });
const link = (resource: string, multiple: boolean) =>
	definition({
		type: "picker",
		resource: { type: "internal", id: resource },
		pattern: { multiple },
	});

/** trait definitions of the initial commit */
const definitions: Record<string, File> = {
	"traits/brands/name/definition.jsonc": text,
	"traits/brands/alias-of/definition.jsonc": link("entity-brand", false),
	"traits/brands/vendor-ids/definition.jsonc": definition({
		type: "picker",
		resource: { type: "external", id: "csa-vendor" },
		pattern: { multiple: true },
	}),
	"traits/categories/name/definition.jsonc": text,
	"traits/categories/highlights/definition.jsonc": link("trait-device", true),
	"traits/categories/parent/definition.jsonc": link("entity-category", false),
	"traits/devices/name/definition.jsonc": text,
	"traits/devices/overview/definition.jsonc": definition({
		type: "text",
		translated: true,
	}),
	"traits/devices/brand/definition.jsonc": link("entity-brand", false),
	"traits/devices/categories/definition.jsonc": link("entity-category", true),
	"traits/devices/fitting/definition.jsonc": text,
	"traits/devices/malformed/definition.jsonc": text,
};

/** trait files of the initial commit */
const initial: Record<string, File> = {
	"README.md": { content: "readme" },
	...definitions,
	[`${shard("brands", brand)}/name.json`]: value("Acme", {
		kind: "database",
		value: "csa",
	}),
	[`${shard("brands", alias)}/name.json`]: value("ACME"),
	[`${shard("brands", alias)}/alias-of.json`]: linked(`entity:brand:${brand}`),
	[`${shard("brands", brand)}/vendor-ids.json`]: {
		content: JSON.stringify({ values: [1, 2], source: { kind: "inferred" } }),
	},
	// `value` held by a trait of `pattern.multiple`
	[`${shard("brands", alias)}/vendor-ids.json`]: value([3]),
	"entities/categories/lighting/highlights.json": linkedAll([
		"trait:device:fitting",
	]),
	"entities/categories/fan/name.json": value("Fan"),
	"entities/categories/fan/parent.json": linked(
		"entity:category:climate-control",
	),
	// not of the trait's resource
	"entities/categories/fan/highlights.json": linkedAll(["entity:category:fan"]),
	[`${shard("devices", device)}/name.json`]: value("Cooler"),
	[`${shard("devices", device)}/overview/en.json`]: value("Cools"),
	[`${shard("devices", device)}/overview/de.json`]: value("Kühlt"),
	[`${shard("devices", device)}/brand.json`]: linked(`entity:brand:${brand}`),
	[`${shard("devices", device)}/categories.json`]: linkedAll(
		["entity:category:fan", "entity:category:lighting"],
		{ kind: "community" },
	),
	// trait values are expected to be well-formed json
	[`${shard("devices", device)}/malformed.json`]: { content: "{" },
	// values of traits lacking a definition are skipped
	[`${shard("devices", device)}/undefined.json`]: value("x"),
};

const rows = (db: IDatabase<"index">, sql: string) =>
	[...db.raw.query(sql, { returnArray: false }, {})].map((row) => ({
		...row,
	}));

test("index", async (t: TestContext) => {
	await t.test("walks history into head", async (t: TestContext) => {
		await using databases = await testDatabaseSwappable("index", {
			derived: true,
			index: true,
		});
		const db = databases.index;
		const forge = new FakeForge();
		const service = new ServiceIndex(db, forge);

		forge.commit({ hash: "a", files: initial });
		await service.sync();

		t.assert.deepStrictEqual(
			rows(
				db,
				"select id, trait, value from head_entity where entity_kind = 'brand' order by 1, 2",
			),
			[
				{ id: brand, trait: "name", value: '"Acme"' },
				{ id: brand, trait: "vendor-ids", value: "[1,2]" },
				{ id: alias, trait: "alias-of", value: `"${brand}"` },
				{ id: alias, trait: "name", value: '"ACME"' },
			].toSorted((a, b) =>
				`${a.id}${a.trait}`.localeCompare(`${b.id}${b.trait}`),
			),
		);

		t.assert.deepStrictEqual(
			rows(
				db,
				"select id, trait, value from head_entity where entity_kind = 'category' order by 1, 2",
			),
			[
				{ id: "fan", trait: "name", value: '"Fan"' },
				{ id: "fan", trait: "parent", value: '"climate-control"' },
				{
					id: "lighting",
					trait: "highlights",
					value: '["fitting"]',
				},
			],
		);

		t.assert.deepStrictEqual(
			rows(
				db,
				"select trait, language, value from head_entity where entity_kind = 'device' order by 1, 2",
			),
			[
				{ trait: "brand", language: null, value: `"${brand}"` },
				{
					trait: "categories",
					language: null,
					value: '["fan","lighting"]',
				},
				{ trait: "name", language: null, value: '"Cooler"' },
				{ trait: "overview", language: "de", value: '"Kühlt"' },
				{ trait: "overview", language: "en", value: '"Cools"' },
			],
		);

		// sourced from link files
		t.assert.deepStrictEqual(
			rows(
				db,
				"select trait, source from history_change_entity where trait in ('brand', 'categories') order by 1",
			),
			[
				{ trait: "brand", source: '{"kind":"inferred"}' },
				{ trait: "categories", source: '{"kind":"community"}' },
			],
		);

		t.assert.deepStrictEqual(
			rows(
				db,
				"select entity_kind || '/' || trait trait, history_hash from head_trait_definition order by 1",
			),
			Object.keys(definitions)
				.map((path) => {
					const [, entity, trait] = path.split("/");
					const kind = (
						{
							brands: "brand",
							categories: "category",
							devices: "device",
						} as Record<string, string>
					)[entity];
					return { trait: `${kind}/${trait}`, history_hash: "a" };
				})
				.toSorted((a, b) => (a.trait < b.trait ? -1 : 1)),
		);

		// change that last set a trait is reachable through its commit
		t.assert.deepStrictEqual(
			rows(
				db,
				`select hb.history_hash, hc.author, hc.source from head_entity hb join history_change_entity hc on (hc.history_hash = hb.history_hash and hc.entity_kind = 'brand' and hc.entity_id = hb.id and hc.trait = hb.trait and hc.language is hb.language) where hb.entity_kind = 'brand' and hb.id = '${brand}' and hb.trait = 'name'`,
			),
			[
				{
					history_hash: "a",
					author: '{"kind":"github","id":1}',
					source: '{"kind":"database","value":"csa"}',
				},
			],
		);

		forge.commit({
			hash: "b",
			parent: "a",
			files: {
				...Object.fromEntries(
					Object.entries(initial).filter(
						([path]) => !path.endsWith("alias-of.json"),
					),
				),
				[`${shard("devices", device)}/name.json`]: value("Cooler 2"),
				[`${shard("devices", device)}/overview/de.json`]: value("Kühlt gut"),
			},
		});
		await service.sync();

		t.assert.deepStrictEqual(
			rows(
				db,
				"select history_hash, entity_id, trait, language, change ->> '$.kind' kind, author, source from history_change_entity where history_hash = 'b' order by trait",
			),
			[
				{
					history_hash: "b",
					entity_id: alias,
					trait: "alias-of",
					language: null,
					kind: "removed",
					author: '{"kind":"github","id":1}',
					source: '{"kind":"community"}',
				},
				{
					history_hash: "b",
					entity_id: device,
					trait: "name",
					language: null,
					kind: "modified",
					author: '{"kind":"github","id":1}',
					source: '{"kind":"inferred"}',
				},
				{
					history_hash: "b",
					entity_id: device,
					trait: "overview",
					language: "de",
					kind: "modified",
					author: '{"kind":"github","id":1}',
					source: '{"kind":"inferred"}',
				},
			],
		);
		t.assert.deepStrictEqual(
			rows(
				db,
				`select trait from head_entity where entity_kind = 'brand' and id = '${alias}'`,
			),
			[{ trait: "name" }],
		);
		t.assert.deepStrictEqual(
			rows(
				db,
				"select value from head_entity where entity_kind = 'device' and trait = 'name'",
			),
			[{ value: '"Cooler 2"' }],
		);

		t.assert.deepStrictEqual(
			rows(
				db,
				"select trait, language, history_hash from head_entity where entity_kind = 'device' and trait in ('brand', 'name', 'overview') order by 1, 2",
			),
			[
				{ trait: "brand", language: null, history_hash: "a" },
				{ trait: "name", language: null, history_hash: "b" },
				{ trait: "overview", language: "de", history_hash: "b" },
				{ trait: "overview", language: "en", history_hash: "a" },
			],
		);

		// walk stops at `a`, whose listing is kept from the previous sync, `b` diffed against it
		t.assert.deepStrictEqual(forge.calls.slice(-3), [
			"head",
			"ancestry b",
			"diff a b",
		]);

		// listed when not kept, e.g. after a restart
		forge.commit({
			hash: "c",
			parent: "b",
			files: {
				...forge.commits.get("b")?.files,
				[`${shard("devices", device)}/name.json`]: value("Cooler 3"),
			},
		});
		forge.calls.length = 0;
		await new ServiceIndex(db, forge).sync();
		t.assert.deepStrictEqual(forge.calls, [
			"head",
			"ancestry c",
			"tree b",
			"diff b c",
		]);

		// head already indexed → ancestry isn't walked
		forge.calls.length = 0;
		await service.sync();
		t.assert.deepStrictEqual(forge.calls, ["head"]);
	});

	await t.test(
		"rebuilds history rewritten by force push",
		async (t: TestContext) => {
			await using databases = await testDatabaseSwappable("index", {
				derived: true,
				index: true,
			});
			const db = databases.index;
			const forge = new FakeForge();
			const service = new ServiceIndex(db, forge);

			forge.commit({ hash: "a", files: initial });
			forge.commit({
				hash: "b",
				parent: "a",
				files: {
					...initial,
					[`${shard("devices", device)}/name.json`]: value("B"),
				},
			});
			await service.sync();

			// `b` is dropped, `c` takes its place
			forge.commit({
				hash: "c",
				parent: "a",
				files: {
					...initial,
					[`${shard("brands", brand)}/name.json`]: value("C"),
				},
			});
			await service.sync();

			t.assert.deepStrictEqual(
				rows(db, "select hash, sequence from history order by sequence"),
				[
					{ hash: "a", sequence: 1 },
					{ hash: "c", sequence: 2 },
				],
			);
			t.assert.deepStrictEqual(
				rows(
					db,
					"select value from head_entity where entity_kind = 'device' and trait = 'name'",
				),
				[{ value: '"Cooler"' }],
			);
			t.assert.deepStrictEqual(
				rows(
					db,
					`select value from head_entity where entity_kind = 'brand' and id = '${brand}' and trait = 'name'`,
				),
				[{ value: '"C"' }],
			);

			// history rewritten from root
			forge.commits.clear();
			forge.commit({
				hash: "x",
				files: {
					...definitions,
					[`${shard("brands", brand)}/name.json`]: value("X"),
				},
			});
			await service.sync();

			t.assert.deepStrictEqual(rows(db, "select hash, sequence from history"), [
				{ hash: "x", sequence: 1 },
			]);
			t.assert.deepStrictEqual(
				rows(
					db,
					"select count(*) count from head_entity where entity_kind = 'device'",
				),
				[{ count: 0 }],
			);
			t.assert.deepStrictEqual(
				rows(
					db,
					"select id, value from head_entity where entity_kind = 'brand'",
				),
				[{ id: brand, value: '"X"' }],
			);

			// force push onto an indexed ancestor → history is only truncated
			forge.commit({
				hash: "y",
				parent: "x",
				files: {
					...definitions,
					[`${shard("brands", brand)}/name.json`]: value("Y"),
				},
			});
			await service.sync();
			forge.tip = "x";
			forge.calls.length = 0;
			await service.sync();

			t.assert.deepStrictEqual(forge.calls, ["head"]);
			t.assert.deepStrictEqual(rows(db, "select hash, sequence from history"), [
				{ hash: "x", sequence: 1 },
			]);
			t.assert.deepStrictEqual(
				rows(
					db,
					"select id, value from head_entity where entity_kind = 'brand'",
				),
				[{ id: brand, value: '"X"' }],
			);
		},
	);

	await t.test(
		"reads values according to trait definitions",
		async (t: TestContext) => {
			await using databases = await testDatabaseSwappable("index", {
				derived: true,
				index: true,
			});
			const db = databases.index;
			const forge = new FakeForge();
			const service = new ServiceIndex(db, forge);

			const values = {
				[`${shard("devices", device)}/overview.json`]: value("Plain"),
				[`${shard("devices", device)}/overview/en.json`]: value("Cools"),
			};
			const overview = (sql: string) =>
				rows(db, `${sql} where trait = 'overview' order by 1, 2`);

			forge.commit({
				hash: "a",
				files: {
					"traits/devices/overview/definition.jsonc": text,
					...values,
				},
			});
			await service.sync();

			t.assert.deepStrictEqual(
				overview(
					"select language, value from (select * from head_entity where entity_kind = 'device')",
				),
				[{ language: null, value: '"Plain"' }],
			);

			// definition alone changes, baseline definitions are read from history
			forge.commit({
				hash: "b",
				parent: "a",
				files: {
					"traits/devices/overview/definition.jsonc": definition({
						type: "text",
						translated: true,
					}),
					...values,
				},
			});
			await service.sync();

			t.assert.deepStrictEqual(
				overview(
					"select language, value from (select * from head_entity where entity_kind = 'device')",
				),
				[{ language: "en", value: '"Cools"' }],
			);
			t.assert.deepStrictEqual(
				rows(
					db,
					"select history_hash, change ->> '$.kind' kind, (change ->> '$.value') ->> '$.translated' translated from history_change_trait_definition order by 1",
				),
				[
					{ history_hash: "a", kind: "added", translated: null },
					{ history_hash: "b", kind: "modified", translated: 1 },
				],
			);
			t.assert.deepStrictEqual(
				overview(
					"select language, change ->> '$.kind' kind from history_change_entity",
				),
				[
					{ language: null, kind: "added" },
					{ language: null, kind: "removed" },
					{ language: "en", kind: "added" },
				],
			);

			// malformed definition retains the last well-formed one
			forge.commit({
				hash: "c",
				parent: "b",
				files: {
					"traits/devices/overview/definition.jsonc": { content: "{" },
					...values,
				},
			});
			await service.sync();

			t.assert.deepStrictEqual(
				overview(
					"select language, value from (select * from head_entity where entity_kind = 'device')",
				),
				[{ language: "en", value: '"Cools"' }],
			);

			// values of removed definitions vanish
			forge.commit({ hash: "d", parent: "c", files: values });
			await service.sync();

			t.assert.deepStrictEqual(
				overview(
					"select language, value from (select * from head_entity where entity_kind = 'device')",
				),
				[],
			);
			t.assert.deepStrictEqual(
				rows(db, "select count(*) count from head_trait_definition"),
				[{ count: 0 }],
			);
			t.assert.deepStrictEqual(
				rows(
					db,
					"select change ->> '$.kind' kind from history_change_trait_definition where history_hash = 'd'",
				),
				[{ kind: "removed" }],
			);
		},
	);

	await t.test("stores trait translations", async (t: TestContext) => {
		await using databases = await testDatabaseSwappable("index", {
			derived: true,
			index: true,
		});
		const db = databases.index;
		const forge = new FakeForge();
		const service = new ServiceIndex(db, forge);

		const strings = (label: string) => ({
			content: JSON.stringify({ label }),
		});
		const head = () =>
			rows(
				db,
				"select language, value ->> '$.label' label, history_hash from head_trait_translation order by 1",
			);
		const history = (hash: string) =>
			rows(
				db,
				`select null language, change ->> '$.kind' kind from history_change_trait_definition where history_hash = '${hash}' union all select language, change ->> '$.kind' kind from history_change_trait_translation where history_hash = '${hash}' order by 1`,
			);

		forge.commit({
			hash: "a",
			files: {
				"traits/devices/name/definition.jsonc": text,
				"traits/devices/name/translations/en.json": strings("Name"),
				"traits/devices/name/translations/de.json": strings("Name"),
			},
		});
		await service.sync();

		t.assert.deepStrictEqual(head(), [
			{ language: "de", label: "Name", history_hash: "a" },
			{ language: "en", label: "Name", history_hash: "a" },
		]);
		t.assert.deepStrictEqual(history("a"), [
			{ language: null, kind: "added" },
			{ language: "de", kind: "added" },
			{ language: "en", kind: "added" },
		]);

		// baseline translations are compared by blob, definition is left as is
		forge.commit({
			hash: "b",
			parent: "a",
			files: {
				"traits/devices/name/definition.jsonc": text,
				"traits/devices/name/translations/en.json": strings("Title"),
				"traits/devices/name/translations/de.json": strings("Name"),
			},
		});
		await service.sync();

		t.assert.deepStrictEqual(head(), [
			{ language: "de", label: "Name", history_hash: "a" },
			{ language: "en", label: "Title", history_hash: "b" },
		]);
		t.assert.deepStrictEqual(history("b"), [
			{ language: "en", kind: "modified" },
		]);

		// malformed translation retains the last well-formed one
		forge.commit({
			hash: "c",
			parent: "b",
			files: {
				"traits/devices/name/definition.jsonc": text,
				"traits/devices/name/translations/en.json": { content: "{" },
			},
		});
		await service.sync();

		t.assert.deepStrictEqual(head(), [
			{ language: "en", label: "Title", history_hash: "b" },
		]);
		t.assert.deepStrictEqual(history("c"), [
			{ language: "de", kind: "removed" },
		]);
		// translations don't affect the definition
		t.assert.deepStrictEqual(
			rows(db, "select history_hash from head_trait_definition"),
			[{ history_hash: "a" }],
		);

		// translation malformed from the start, restored from history across syncs
		forge.commit({
			hash: "d",
			parent: "c",
			files: {
				"traits/devices/name/definition.jsonc": text,
				"traits/devices/name/translations/en.json": { content: "{" },
				"traits/devices/name/translations/fr.json": { content: "{" },
			},
		});
		await service.sync();
		forge.commit({
			hash: "e",
			parent: "d",
			files: {
				"traits/devices/name/definition.jsonc": text,
				"traits/devices/name/translations/en.json": strings("Name"),
				"traits/devices/name/translations/fr.json": strings("Nom"),
			},
		});
		await service.sync();

		t.assert.deepStrictEqual(history("d"), []);
		t.assert.deepStrictEqual(history("e"), [
			{ language: "en", kind: "modified" },
			{ language: "fr", kind: "added" },
		]);
	});

	await t.test(
		"reads `.jsonc` definitions, `.json` other files",
		async (t: TestContext) => {
			await using databases = await testDatabaseSwappable("index", {
				derived: true,
				index: true,
			});
			const db = databases.index;
			const forge = new FakeForge();
			const service = new ServiceIndex(db, forge);

			const root = shard("devices", device);
			const files = {
				"traits/devices/overview/definition.jsonc": {
					// `$schema` is retained, and doesn't stand in the way of reading the definition
					content:
						'{\n  "$schema": "../../../schemas/trait-definition.json",\n  // per language\n  "type": "text",\n  "translated": true,\n}',
				},
				"traits/devices/overview/translations/en.json": {
					content: '{"label": "Overview"}',
				},
				[`${root}/overview/en.json`]: value("Cools"),
			};
			const values = () =>
				rows(
					db,
					"select language, value, history_hash from head_entity where entity_kind = 'device' and trait = 'overview'",
				);
			const traits = () =>
				rows(
					db,
					"select null language, value ->> '$.translated' translated, value ->> '$.label' label, history_hash from head_trait_definition where trait = 'overview' union all select language, value ->> '$.translated' translated, value ->> '$.label' label, history_hash from head_trait_translation where trait = 'overview' order by 1",
				);

			forge.commit({ hash: "a", files });
			await service.sync();

			const indexed = {
				device: [{ language: "en", value: '"Cools"', history_hash: "a" }],
				trait: [
					{ language: null, translated: 1, label: null, history_hash: "a" },
					{
						language: "en",
						translated: null,
						label: "Overview",
						history_hash: "a",
					},
				],
			};
			t.assert.deepStrictEqual({ device: values(), trait: traits() }, indexed);
			t.assert.deepStrictEqual(
				rows(
					db,
					"select value from head_trait_definition where trait = 'overview'",
				),
				[{ value: files["traits/devices/overview/definition.jsonc"].content }],
			);

			// definitions aren't to be `.json`, translations and values not `.jsonc`, last well-formed contents are retained
			forge.commit({
				hash: "b",
				parent: "a",
				files: {
					"traits/devices/overview/definition.jsonc":
						files["traits/devices/overview/definition.jsonc"],
					"traits/devices/overview/definition.json": text,
					"traits/devices/overview/translations/en.jsonc": {
						content: '{"label": "Other", /* trailing */}',
					},
					[`${root}/overview/en.jsonc`]: {
						content:
							'{"value": "Other", "source": {"kind": "inferred"}, // trailing\n}',
					},
				},
			});
			await service.sync();

			t.assert.deepStrictEqual({ device: values(), trait: traits() }, indexed);

			// `.json` definitions are malformed, even when well-formed
			forge.commit({
				hash: "c",
				parent: "b",
				files: {
					"traits/devices/overview/definition.json": text,
					[`${root}/overview/en.json`]: value("Warms"),
				},
			});
			await service.sync();

			// retained as translated

			t.assert.deepStrictEqual(values(), [
				{ language: "en", value: '"Warms"', history_hash: "c" },
			]);
			t.assert.deepStrictEqual(traits(), [indexed.trait[0]]);
		},
	);

	await t.test("advances state per commit", async (t: TestContext) => {
		const forge = (...sets: Record<string, File>[]) => ({
			blob: async (id: string) => {
				const file = sets
					.flatMap((files) => Object.values(files))
					.find((file) => hash(file.content) === id);
				if (typeof file === "undefined") {
					throw new Error(`unknown blob <${id}>`);
				}

				return Buffer.from(file.content);
			},
		});
		const summary = (step: Awaited<ReturnType<typeof advance>>) => ({
			traits: step.traits
				.map(
					({ trait, language, change }) =>
						`${trait}/${language} ${change.kind}`,
				)
				.toSorted(),
			changes: step.changes
				.map(({ trait, language, change, source }) => ({
					trait,
					language,
					change,
					source,
				}))
				.toSorted((a, b) => (a.trait < b.trait ? -1 : 1)),
			missing: [...step.missing],
		});

		const root = shard("devices", device);
		const a: Record<string, File> = {
			"traits/devices/name/definition.jsonc": text,
			"traits/devices/name/translations/en.json": {
				content: '{"label":"Name"}',
			},
			"traits/devices/categories/definition.jsonc": link(
				"entity-category",
				true,
			),
			[`${root}/name.json`]: value("Cooler"),
			[`${root}/categories.json`]: linkedAll(["entity:category:lighting"]),
			[`${root}/undefined.json`]: value("x"),
		};
		const first = await advance(
			restore([], []),
			{ hash: "a" },
			tree(a),
			forge(a),
		);

		t.assert.deepStrictEqual(summary(first), {
			traits: ["categories/null added", "name/en added", "name/null added"],
			changes: [
				{
					trait: "categories",
					language: null,
					change: { kind: "added", value: ["lighting"] },
					source: { kind: "inferred" },
				},
				{
					trait: "name",
					language: null,
					change: { kind: "added", value: "Cooler" },
					source: { kind: "inferred" },
				},
			],
			missing: ["device/undefined"],
		});

		// malformed trait files retain their last well-formed contents
		const b: Record<string, File> = {
			"traits/devices/name/definition.jsonc": { content: "{" },
			"traits/devices/name/translations/en.json": { content: "{" },
			"traits/devices/categories/definition.jsonc": link(
				"entity-category",
				true,
			),
			[`${root}/name.json`]: value("Chiller"),
		};
		const second = await advance(
			first.state,
			{ hash: "b" },
			tree(b),
			forge(a, b),
		);

		t.assert.deepStrictEqual(summary(second), {
			traits: [],
			changes: [
				{
					trait: "categories",
					language: null,
					change: { kind: "removed" },
					source: { kind: "community" },
				},
				{
					trait: "name",
					language: null,
					change: { kind: "modified", value: "Chiller" },
					source: { kind: "inferred" },
				},
			],
			missing: [],
		});

		// values vanish along with their definition
		const c: Record<string, File> = {
			[`${root}/name.json`]: value("Chiller"),
		};
		const third = await advance(second.state, { hash: "c" }, tree(c), forge(c));

		t.assert.deepStrictEqual(summary(third), {
			traits: [
				"categories/null removed",
				"name/en removed",
				"name/null removed",
			],
			changes: [
				{
					trait: "name",
					language: null,
					change: { kind: "removed" },
					source: { kind: "community" },
				},
			],
			missing: ["device/name"],
		});
	});

	await t.test("restores state from history", async (t: TestContext) => {
		const root = shard("devices", device);
		const overview = definition({ type: "text", translated: true });
		const files: Record<string, File> = {
			"traits/devices/name/definition.jsonc": text,
			"traits/devices/name/translations/en.json": { content: "{" },
			"traits/devices/overview/definition.jsonc": overview,
			"traits/devices/brand/definition.jsonc": { content: "{" },
			[`${root}/name.json`]: value("Cooler"),
			[`${root}/overview/en.json`]: value("Cools"),
			[`${root}/overview/de.json`]: value("Kühlt"),
			[`${root}/brand.json`]: linked(`entity:brand:${brand}`),
		};

		const state = restore(tree(files), [
			{
				kind: "device",
				trait: "name",
				language: null,
				value: text.content,
			},
			// malformed in the tree, retains what history recorded last
			{
				kind: "device",
				trait: "name",
				language: "en",
				value: { label: "Name" },
			},
			{
				kind: "device",
				trait: "overview",
				language: null,
				value: overview.content,
			},
			// absent from the tree
			{
				kind: "device",
				trait: "fitting",
				language: null,
				value: '{"type": "text"}',
			},
		]);

		t.assert.deepStrictEqual(
			[...state.definitions.values()].map(({ trait, hash: blob, valid }) => ({
				trait,
				blob,
				encoding: valid?.encoding ?? null,
			})),
			[
				{ trait: "name", blob: hash(text.content), encoding: "value" },
				{
					trait: "overview",
					blob: hash(overview.content),
					encoding: "multilingual-value",
				},
				// never recorded → tracked by blob alone
				{ trait: "brand", blob: hash("{"), encoding: null },
			],
		);
		t.assert.deepStrictEqual(
			[...state.translations.values()].map(
				({ trait, language, hash: blob, valid }) => ({
					trait,
					language,
					blob,
					valid,
				}),
			),
			[
				{
					trait: "name",
					language: "en",
					blob: hash("{"),
					valid: { value: { label: "Name" } },
				},
			],
		);
		// units follow the restored encodings, values of undefined traits are omitted
		t.assert.deepStrictEqual(
			[...state.units.keys()].map((key) => JSON.parse(key)),
			[
				["device", device, "name", null],
				["device", device, "overview", "en"],
				["device", device, "overview", "de"],
			],
		);

		// the unchanged tree yields nothing, without fetching a single blob
		const step = await advance(state, { hash: "b" }, tree(files), {
			blob: () => Promise.reject(new Error("unexpected blob")),
		});
		t.assert.deepStrictEqual(
			{ traits: step.traits, changes: step.changes },
			{ traits: [], changes: [] },
		);
	});

	await t.test("is available once seeded", async (t: TestContext) => {
		await using databases = await testDatabaseSwappable("index", {
			derived: true,
			index: true,
		});
		const db = databases.index;
		const forge = new FakeForge();
		const service = new ServiceIndex(db, forge);

		t.assert.strictEqual(await service.available(), false);

		forge.commit({ hash: "a", files: initial });
		await service.sync();

		t.assert.strictEqual(await service.available(), true);
	});

	await t.test(
		"writes swappable databases through a copy swapped in",
		async (t: TestContext) => {
			await using databases = await testDatabaseSwappable("index", {
				derived: true,
				index: true,
			});
			const { index: db } = databases;
			const forge = new FakeForge();
			const service = new ServiceIndex(db, forge);
			const generations = async () =>
				(await readdir(join(db.domains.get("main")?.root ?? "", "generation")))
					.length;

			const initially = db.raw.location();
			forge.commit({ hash: "a", files: initial });
			await service.sync();

			t.assert.notStrictEqual(db.raw.location(), initially);
			t.assert.deepStrictEqual(rows(db, "select hash, sequence from history"), [
				{ hash: "a", sequence: 1 },
			]);
			t.assert.ok(
				Number(rows(db, "select count(*) count from head_entity")[0]?.count) >
					0,
			);
			// replaced generation discarded
			t.assert.strictEqual(await generations(), 1);

			// stale pulls write nothing, their copy discarded
			forge.commit({
				hash: "b",
				parent: "a",
				files: {
					...initial,
					[`${shard("devices", device)}/name.json`]: value("Cooler 2"),
				},
			});
			const pulled = await service.pull(await service.latest());
			t.assert.ok(pulled !== null);
			t.assert.strictEqual(await service.apply(pulled), true);
			const applied = db.raw.location();
			t.assert.strictEqual(await service.apply(pulled), false);
			t.assert.strictEqual(db.raw.location(), applied);
			t.assert.strictEqual(await generations(), 1);
			t.assert.deepStrictEqual(rows(db, "select hash, sequence from history"), [
				{ hash: "a", sequence: 1 },
				{ hash: "b", sequence: 2 },
			]);
		},
	);

	await t.test("skips stale pulls", async (t: TestContext) => {
		await using databases = await testDatabaseSwappable("index", {
			derived: true,
			index: true,
		});
		const db = databases.index;
		const forge = new FakeForge();
		const service = new ServiceIndex(db, forge);

		forge.commit({ hash: "a", files: initial });
		const pulled = await service.pull(await service.latest());
		t.assert.ok(pulled !== null);

		// history advances in the meantime
		await service.sync();

		t.assert.strictEqual(await service.apply(pulled), false);
		t.assert.deepStrictEqual(rows(db, "select hash from history"), [
			{ hash: "a" },
		]);
	});

	await t.test("skips without forge", async (t: TestContext) => {
		await using databases = await testDatabaseSwappable("index", {
			derived: true,
			index: true,
		});
		const db = databases.index;
		const service = new ServiceIndex(db, null);

		t.assert.strictEqual(await service.pull(await service.latest()), null);
		await service.sync();
		t.assert.deepStrictEqual(rows(db, "select count(*) count from history"), [
			{ count: 0 },
		]);
	});

	await t.test(
		"logs the outcome of requested syncs",
		async (t: TestContext) => {
			await using databases = await testDatabaseSwappable("index", {
				derived: true,
				index: true,
			});
			const db = databases.index;

			// child loggers write through the root logger
			const written = t.mock.method(logger, "write", () => true);
			const outcomes = () =>
				written.mock.calls.flatMap(({ arguments: [info] }) => {
					const { level, message } = info as { level: string; message: string };
					const outcome = /^(synced in|sync failed after)/.exec(message)?.[1];
					return typeof outcome === "undefined" ? [] : [`${level} ${outcome}`];
				});

			const offline = Object.assign(new FakeForge(), {
				head: async () => {
					throw new Error("offline");
				},
			});
			t.mock.method(console, "error", () => {});
			await new ServiceIndex(db, offline).request();
			t.assert.deepStrictEqual(outcomes(), ["error sync failed after"]);

			written.mock.resetCalls();
			const forge = new FakeForge();
			forge.commit({ hash: "a", files: initial });
			await new ServiceIndex(db, forge).request();
			t.assert.deepStrictEqual(outcomes(), ["info synced in"]);
		},
	);
});
