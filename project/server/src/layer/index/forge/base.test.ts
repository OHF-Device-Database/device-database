import { type TestContext, test } from "node:test";

import { changes, memoize } from "./base.ts";

import type { IndexForge } from "./base.ts";

test("index forge", async (t: TestContext) => {
	await t.test("memoizes blobs", async (t: TestContext) => {
		const calls: string[] = [];
		const forge: IndexForge = {
			head: async () => "h",
			async *ancestry() {},
			tree: async (hash) => {
				calls.push(`tree ${hash}`);
				return [];
			},
			diff: async (from, to) => {
				calls.push(`diff ${from} ${to}`);
				return [];
			},
			blob: async (hash) => {
				calls.push(`blob ${hash}`);
				return Buffer.from(hash);
			},
		};
		const memoized = memoize(forge);

		const [a, b] = await Promise.all([memoized.blob("x"), memoized.blob("x")]);
		await memoized.blob("y");
		await memoized.tree("t");
		await memoized.tree("t");
		await memoized.diff("t", "u");

		t.assert.strictEqual(a, b);
		t.assert.strictEqual(await memoized.head(), "h");
		t.assert.deepStrictEqual(calls, [
			"blob x",
			"blob y",
			"tree t",
			"tree t",
			"diff t u",
		]);
	});

	await t.test("diffs listings", (t: TestContext) => {
		t.assert.deepStrictEqual(
			changes(
				[
					{ path: "kept", mode: "100644", hash: "1" },
					{ path: "modified", mode: "100644", hash: "2" },
					{ path: "linked", mode: "100644", hash: "3" },
					{ path: "removed", mode: "100644", hash: "4" },
				],
				[
					{ path: "kept", mode: "100644", hash: "1" },
					{ path: "modified", mode: "100644", hash: "5" },
					{ path: "linked", mode: "120000", hash: "3" },
					{ path: "added", mode: "100644", hash: "6" },
				],
			),
			[
				{
					path: "modified",
					before: { mode: "100644", hash: "2" },
					after: { mode: "100644", hash: "5" },
				},
				{
					path: "linked",
					before: { mode: "100644", hash: "3" },
					after: { mode: "120000", hash: "3" },
				},
				{
					path: "added",
					before: null,
					after: { mode: "100644", hash: "6" },
				},
				{
					path: "removed",
					before: { mode: "100644", hash: "4" },
					after: null,
				},
			],
		);
	});
});
