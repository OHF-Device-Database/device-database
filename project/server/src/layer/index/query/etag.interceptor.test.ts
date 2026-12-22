import { type TestContext, test } from "node:test";

import { InternalServerErrorException } from "@nestjs/common";
import { firstValueFrom, of } from "rxjs";

import { executionContext } from "../../test.ts";
import {
	InterceptorIndexQueryEtag,
	InterceptorIndexQueryValidationEtag,
} from "./etag.interceptor.ts";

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

test("index query validation etag", async (t: TestContext) => {
	let version = { history: HISTORY, dcl: 42, derived: 1765713600000 };
	const interceptor = new InterceptorIndexQueryValidationEtag({
		version: async () => version,
	} as unknown as ServiceIndexQuery);

	const etag = (body: unknown) =>
		tagged(interceptor, {
			headers: {},
			body,
			rawBody: Buffer.from(JSON.stringify(body)),
		});

	await t.test("differs by body", async (t: TestContext) => {
		const body = { content: { value: 1 } };
		t.assert.strictEqual(await etag(body), await etag(body));
		t.assert.notStrictEqual(
			await etag(body),
			await etag({ content: { value: 2 } }),
		);
	});

	await t.test(
		"follows history and dcl, not derived devices",
		async (t: TestContext) => {
			const body = { content: { value: 1 } };
			const before = await etag(body);

			version = { ...version, derived: 1765713600001 };
			t.assert.strictEqual(await etag(body), before);

			version = { ...version, dcl: 43 };
			t.assert.notStrictEqual(await etag(body), before);
		},
	);

	await t.test(
		"errors out when the raw body isn't retained",
		async (t: TestContext) => {
			await t.assert.rejects(
				interceptor.intercept(
					executionContext(() => {}, { headers: {}, body: { content: {} } }),
					{ handle: () => of({ code: 200, headers: {} }) },
				),
				(error: unknown) => error instanceof InternalServerErrorException,
			);
		},
	);
});
