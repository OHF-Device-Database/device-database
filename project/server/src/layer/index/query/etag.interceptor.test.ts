import { type TestContext, test } from "node:test";

import { firstValueFrom, of } from "rxjs";

import { etagMatches } from "../../etag.interceptor.ts";
import { executionContext } from "../../test.ts";
import {
	InterceptorIndexQueryEtag,
	indexQueryEtag,
} from "./etag.interceptor.ts";

import type { ServiceIndexQuery } from "./query.service.ts";

const HISTORY = "5d41402abc4b2a76b9719d911017c592ae0f3a6c";
const ETAG = `W/"${HISTORY}.42.1765713600000.dev"`;

test("index query etag", async (t: TestContext) => {
	await t.test("is readable", (t: TestContext) => {
		t.assert.strictEqual(
			indexQueryEtag({
				history: HISTORY,
				dcl: 42,
				derived: 1765713600000,
				build: "dev",
			}),
			ETAG,
		);
		t.assert.strictEqual(
			indexQueryEtag({ history: null, dcl: null, derived: null, build: "dev" }),
			'W/"none.none.none.dev"',
		);
	});

	await t.test("matches weakly", (t: TestContext) => {
		t.assert.strictEqual(etagMatches(undefined, ETAG), false);
		t.assert.strictEqual(etagMatches(ETAG, ETAG), true);
		t.assert.strictEqual(
			etagMatches(`"${HISTORY}.42.1765713600000.dev"`, ETAG),
			true,
			"strong",
		);
		t.assert.strictEqual(etagMatches(`W/"other", ${ETAG}`, ETAG), true, "list");
		t.assert.strictEqual(etagMatches("*", ETAG), true);
		t.assert.strictEqual(
			etagMatches(`W/"${HISTORY}.42.1765713600001.dev"`, ETAG),
			false,
			"derived anew",
		);
	});

	const interceptor = new InterceptorIndexQueryEtag({
		version: async () => ({
			history: HISTORY,
			dcl: 42,
			derived: 1765713600000,
		}),
	} as unknown as ServiceIndexQuery);

	const intercepted = async (
		headers: Record<string, string>,
		result: unknown,
	) => {
		let handled = false;
		const observable = await interceptor.intercept(
			executionContext(() => {}, { headers }),
			{
				handle: () => {
					handled = true;
					return of(result);
				},
			},
		);
		return { response: await firstValueFrom(observable), handled };
	};

	await t.test(
		"answers current versions without handling",
		async (t: TestContext) => {
			t.assert.deepStrictEqual(
				await intercepted({ "if-none-match": ETAG }, null),
				{
					response: {
						code: 304,
						headers: {
							etag: ETAG,
							"access-control-allow-origin": "*",
							"cache-control": "no-cache",
						},
					},
					handled: false,
				},
			);
		},
	);

	await t.test("tags successful responses", async (t: TestContext) => {
		t.assert.deepStrictEqual(
			await intercepted(
				{ "if-none-match": 'W/"stale"' },
				{
					code: 200,
					contentType: "application/json",
					body: [],
					headers: { "access-control-allow-origin": "*" },
				},
			),
			{
				response: {
					code: 200,
					contentType: "application/json",
					body: [],
					headers: { "access-control-allow-origin": "*", etag: ETAG },
				},
				handled: true,
			},
		);
	});

	await t.test(
		"leaves unsuccessful responses untagged",
		async (t: TestContext) => {
			const response = {
				code: 404,
				contentType: "text/plain",
				body: "not found",
				headers: { "access-control-allow-origin": "*" },
			};
			t.assert.deepStrictEqual(await intercepted({}, response), {
				response,
				handled: true,
			});
		},
	);
});
