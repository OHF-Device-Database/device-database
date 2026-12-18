import { type TestContext, test } from "node:test";

import { agreed } from "./agreed.ts";

test("agreed", (t: TestContext) => {
	t.assert.strictEqual(agreed([]), undefined);
	t.assert.strictEqual(agreed([1, 1]), 1);
	t.assert.strictEqual(agreed([1, 2]), undefined);
	t.assert.deepStrictEqual(agreed([["a"], ["a"]]), ["a"]);
	t.assert.strictEqual(agreed([["a"], ["b"]]), undefined);
});
