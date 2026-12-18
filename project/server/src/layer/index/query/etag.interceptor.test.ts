import { type TestContext, test } from "node:test";

import { firstValueFrom, of } from "rxjs";

import { executionContext } from "../../test.ts";
import { InterceptorIndexQueryEtag } from "./etag.interceptor.ts";

import type { InterceptorEtag } from "../../etag.interceptor.ts";
import type { RequestStub } from "../../test.ts";
import type { ServiceIndexQuery } from "./query.service.ts";

const HISTORY = "5d41402abc4b2a76b9719d911017c592ae0f3a6c";

/** tag of a successful response to `request` */
const tagged = async (
	interceptor: InterceptorEtag,
	request: RequestStub = { headers: {} },
) =>
	(
		(await firstValueFrom(
			await interceptor.intercept(
				executionContext(() => {}, request),
				{
					handle: () => of({ code: 200, headers: {} }),
				},
			),
		)) as { headers: { etag: string } }
	).headers.etag;

test("index query etag", async (t: TestContext) => {
	let version = { history: HISTORY, dcl: 42, derived: 1765713600000 };
	const interceptor = new InterceptorIndexQueryEtag({
		version: async () => version,
	} as unknown as ServiceIndexQuery);
	const ETAG = await tagged(interceptor);

	await t.test(
		"follows history, dcl and derived devices",
		async (t: TestContext) => {
			const current = version;
			for (const changed of [
				{ history: "other" },
				{ dcl: 43 },
				{ derived: 1765713600001 },
			]) {
				version = { ...current, ...changed };
				t.assert.notStrictEqual(
					await tagged(interceptor),
					ETAG,
					JSON.stringify(changed),
				);
			}
			version = current;
			t.assert.strictEqual(await tagged(interceptor), ETAG);
		},
	);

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
