import { type TestContext, test } from "node:test";

import { exclusively } from "./exclusively.ts";

test("exclusively", async (t: TestContext) => {
	await t.test("serializes runs per key", async (t: TestContext) => {
		const key = {};
		const other = {};
		const events: string[] = [];

		const { promise: held, resolve: release } = Promise.withResolvers<void>();
		const first = exclusively(key, async () => {
			events.push("first start");
			await held;
			events.push("first end");
			return 1;
		});
		const second = exclusively(key, async () => {
			events.push("second");
			return 2;
		});
		// unrelated keys don't wait
		await exclusively(other, async () => {
			events.push("other");
		});

		release();
		t.assert.deepStrictEqual(await Promise.all([first, second]), [1, 2]);
		t.assert.deepStrictEqual(events, [
			"first start",
			"other",
			"first end",
			"second",
		]);
	});

	await t.test("continues past failures", async (t: TestContext) => {
		const key = {};

		const failed = exclusively(key, async () => {
			throw new Error("failed");
		});
		const succeeding = exclusively(key, async () => "succeeded");

		await t.assert.rejects(failed, /failed/);
		t.assert.strictEqual(await succeeding, "succeeded");
	});
});
