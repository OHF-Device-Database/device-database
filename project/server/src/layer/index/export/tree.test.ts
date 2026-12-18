import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { parseIndexJsonTree } from "../json.ts";
import { shard } from "../locate.ts";
import {
	IndexExportTree,
	IndexExportTreeAmbiguousError,
	IndexExportTreeConflictError,
} from "./tree.ts";

const file = { content: parseIndexJsonTree("value.json", "{}") };

test("index export tree paths", async (t: TestContext) => {
	await t.test("rejects conflicting paths", (t: TestContext) => {
		for (const [present, path, error] of [
			["a/b", "a/b", IndexExportTreeConflictError],
			// ancestor is a node
			["a/b", "a/b/c", IndexExportTreeConflictError],
			// path is a directory
			["a/b/c", "a/b", IndexExportTreeConflictError],
			["a/value.json", "a/value.jsonc", IndexExportTreeAmbiguousError],
			["a/value.jsonc", "a/value.json", IndexExportTreeAmbiguousError],
		] as const) {
			const tree = new IndexExportTree([[present, file]]);
			t.assert.throws(() => tree.set(path, file), error, path);
			t.assert.deepStrictEqual([...tree.keys()], [present]);
		}

		t.assert.throws(
			() =>
				new IndexExportTree([
					["a/b", file],
					["a/b", file],
				]),
			IndexExportTreeConflictError,
		);
	});

	await t.test("accepts siblings", (t: TestContext) => {
		const tree = new IndexExportTree([
			["a/b", file],
			["a/c/d", file],
			["a/value.json", file],
			["ab", file],
		]);
		t.assert.deepStrictEqual(
			[...tree.keys()],
			["a/b", "a/c/d", "a/value.json", "ab"],
		);
	});

	await t.test("forgets directories of removed nodes", (t: TestContext) => {
		const tree = new IndexExportTree([
			["a/b/c", file],
			["a/d", file],
		]);

		tree.delete("a/b/c");
		tree.set("a/b", file);
		// still a directory of `a/d`
		t.assert.throws(() => tree.set("a", file), IndexExportTreeConflictError);

		tree.clear();
		tree.set("a", file);
		t.assert.deepStrictEqual([...tree.keys()], ["a"]);
	});
});

test("index export tree merge", async (t: TestContext) => {
	const node = (label: string) => ({
		content: parseIndexJsonTree("value.json", JSON.stringify(label)),
	});
	const flatten = (tree: IndexExportTree) =>
		Object.fromEntries(
			[...tree].map(([path, node]) => [path, node.content.toValue()]),
		);

	const device = shard("devices", "45d6565b-b3ee-412d-8e43-f74e34222d50");
	const base = new IndexExportTree([
		["traits/devices/v1-name/definition.jsonc", node("base")],
		[`${device}/v1-name.json`, node("base")],
		[`${device}/v1-brand.json`, node("base")],
		[`${device}/v1-categories.json`, node("base")],
		[`${device}/v1-overview/en.json`, node("base")],
		[`${device}/v1-overview/de.json`, node("base")],
		["entities/categories/lighting/v1-name/en.json", node("base")],
	]);
	const other = new IndexExportTree([
		["traits/devices/v1-name/translations/en.json", node("other")],
		["traits/devices/v1-brand/definition.jsonc", node("other")],
		[`${device}/v1-name.jsonc`, node("other")],
		// encoding changed from value to multilingual value
		[`${device}/v1-brand/en.json`, node("other")],
		[`${device}/v1-overview/en.json`, node("other")],
		// trait not carried by the device yet
		[`${device}/v1-connectivity.json`, node("other")],
		["entities/categories/bulb/v1-name/en.json", node("other")],
		["entities/categories/lighting/v1-name/de.json", node("other")],
	]);

	await t.test("replace-traits", (t: TestContext) => {
		t.assert.deepStrictEqual(flatten(base.merge(other, "replace-traits")), {
			// definition dropped along with the rest of the trait
			"traits/devices/v1-name/translations/en.json": "other",
			"traits/devices/v1-brand/definition.jsonc": "other",
			[`${device}/v1-name.jsonc`]: "other",
			[`${device}/v1-brand/en.json`]: "other",
			// not held by `other`
			[`${device}/v1-categories.json`]: "base",
			// `de.json` dropped, despite `other` not holding it
			[`${device}/v1-overview/en.json`]: "other",
			[`${device}/v1-connectivity.json`]: "other",
			"entities/categories/lighting/v1-name/de.json": "other",
			"entities/categories/bulb/v1-name/en.json": "other",
		});

		// file displaced by directory
		t.assert.deepStrictEqual(
			flatten(
				new IndexExportTree([["a/b", node("base")]]).merge(
					new IndexExportTree([["a/b/value.json", node("other")]]),
					"replace-traits",
				),
			),
			{ "a/b/value.json": "other" },
		);

		// traits of `this` not held by `other` retained
		t.assert.deepStrictEqual(
			flatten(
				new IndexExportTree([
					[`${device}/v1-name.json`, node("base")],
					[`${device}/v1-brand.json`, node("base")],
				]).merge(
					new IndexExportTree([[`${device}/v1-name.json`, node("other")]]),
					"replace-traits",
				),
			),
			{
				[`${device}/v1-brand.json`]: "base",
				[`${device}/v1-name.json`]: "other",
			},
		);
	});

	await t.test("add-entities", (t: TestContext) => {
		t.assert.deepStrictEqual(flatten(base.merge(other, "add-entities")), {
			...flatten(base),
			"traits/devices/v1-brand/definition.jsonc": "other",
			"entities/categories/bulb/v1-name/en.json": "other",
		});
	});

	await t.test("add-traits", (t: TestContext) => {
		t.assert.deepStrictEqual(flatten(base.merge(other, "add-traits")), {
			...flatten(base),
			"traits/devices/v1-brand/definition.jsonc": "other",
			// traits the device carries already are left as is, e.g. `v1-name` despite differing extension
			[`${device}/v1-connectivity.json`]: "other",
			"entities/categories/bulb/v1-name/en.json": "other",
		});
	});

	await t.test("leaves both trees as is", (t: TestContext) => {
		const before = [flatten(base), flatten(other)];
		t.assert.notStrictEqual(base.merge(other, "replace-traits"), base);
		t.assert.notStrictEqual(base.merge(other, "add-entities"), base);
		t.assert.notStrictEqual(base.merge(other, "add-traits"), base);
		t.assert.deepStrictEqual([flatten(base), flatten(other)], before);
	});
});

test("index export tree write", async (t: TestContext) => {
	const directory = await mkdtemp(join(tmpdir(), "index-export-tree-write-"));
	t.after(() => rm(directory, { recursive: true, force: true }));

	const content = (text: string) => ({
		content: parseIndexJsonTree("value.jsonc", text),
	});

	const tree = new IndexExportTree([
		// retained as is, comments included
		["a/b/value.jsonc", content('{"value": 1 /* comment */}\n')],
		["c/d.json", content('{"link": "entity:brand:a"}\n')],
	]);
	await tree.write(directory);

	t.assert.strictEqual(
		await readFile(join(directory, "a/b/value.jsonc"), "utf-8"),
		'{"value": 1 /* comment */}\n',
	);
	t.assert.strictEqual(
		await readFile(join(directory, "c/d.json"), "utf-8"),
		'{"link": "entity:brand:a"}\n',
	);

	// writing again replaces files in place
	await new IndexExportTree([
		["a/b/value.jsonc", content('{"value": 2}\n')],
	]).write(directory);
	t.assert.strictEqual(
		await readFile(join(directory, "a/b/value.jsonc"), "utf-8"),
		'{"value": 2}\n',
	);
});
