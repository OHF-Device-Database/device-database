import { type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { interleaved } from "./interleaved";
import { unroll } from "./iterable";

async function* timed<T>(
	values: readonly (readonly [delay: number, value: T])[],
	finished?: () => void,
): AsyncIterable<T> {
	try {
		for (const [delay, value] of values) {
			await sleep(delay);
			yield value;
		}
	} finally {
		finished?.();
	}
}

test("interleaved", async (t: TestContext) => {
	t.assert.deepStrictEqual(await unroll(interleaved([])), [], "none");

	t.assert.deepStrictEqual(
		await unroll(
			interleaved([
				timed([
					[10, "a1"],
					[40, "a2"],
				]),
				timed([[30, 1]]),
				timed([]),
			]),
		),
		["a1", 1, "a2"],
		"as produced",
	);

	{
		let pulled = 0;
		const source = async function* () {
			for (let i = 0; i < 3; i++) {
				pulled++;
				yield i;
			}
		};

		const consumed: number[] = [];
		for await (const value of interleaved([source()])) {
			t.assert.strictEqual(pulled, value + 1, "pulled once consumed");
			consumed.push(value);
		}
		t.assert.deepStrictEqual(consumed, [0, 1, 2]);
	}

	{
		const finished: string[] = [];
		for await (const value of interleaved([
			timed(
				[
					[10, "a1"],
					[10, "a2"],
				],
				() => finished.push("a"),
			),
			timed([[30, "b1"]], () => finished.push("b")),
		])) {
			t.assert.strictEqual(value, "a1");
			break;
		}
		t.assert.deepStrictEqual(finished.toSorted(), ["a", "b"], "released");
	}

	{
		const finished: string[] = [];
		const failing = async function* () {
			yield await sleep(10, "a1");
			throw new Error("failing");
		};

		await t.assert.rejects(
			unroll(
				interleaved([failing(), timed([[30, "b1"]], () => finished.push("b"))]),
			),
			/failing/,
		);
		t.assert.deepStrictEqual(finished, ["b"], "released on failure");
	}
});
