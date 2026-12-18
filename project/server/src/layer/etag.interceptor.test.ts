import { type TestContext, test } from "node:test";

import { firstValueFrom, of } from "rxjs";

import { etagMatches, InterceptorEtag } from "./etag.interceptor.ts";
import { executionContext } from "./test.ts";

class InterceptorEtagFixed extends InterceptorEtag {
	constructor(
		private readonly fixed: Readonly<Record<string, string | number | null>>,
	) {
		super();
	}

	protected async etag() {
		return this.fixed;
	}
}

const tagged = async (constituents: Record<string, string | number | null>) =>
	(
		(await firstValueFrom(
			await new InterceptorEtagFixed(constituents).intercept(
				executionContext(() => {}, { headers: {} }),
				{ handle: () => of({ code: 200, headers: {} }) },
			),
		)) as { headers: { etag: string } }
	).headers.etag;

test("etag", async (t: TestContext) => {
	await t.test("orders constituents by key", async (t: TestContext) => {
		t.assert.strictEqual(await tagged({ b: "2", a: 1 }), 'W/"1.2"');
		t.assert.strictEqual(
			await tagged({ b: "2", a: 1 }),
			await tagged({ a: 1, b: "2" }),
		);
	});

	await t.test("tells absent constituents apart", async (t: TestContext) => {
		t.assert.strictEqual(await tagged({ a: null, b: 0 }), 'W/"none.0"');
	});

	await t.test("matches weakly", (t: TestContext) => {
		const etag = 'W/"a.1"';

		t.assert.strictEqual(etagMatches(undefined, etag), false);
		t.assert.strictEqual(etagMatches(etag, etag), true);
		t.assert.strictEqual(etagMatches('"a.1"', etag), true, "strong");
		t.assert.strictEqual(etagMatches(`W/"other", ${etag}`, etag), true, "list");
		t.assert.strictEqual(etagMatches("*", etag), true);
		t.assert.strictEqual(etagMatches('W/"a.2"', etag), false);
	});
});
