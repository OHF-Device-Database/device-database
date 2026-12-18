import { type TestContext, test } from "node:test";

import { firstValueFrom, of } from "rxjs";

import { executionContext } from "../../../test.ts";
import { InterceptorSchedulerScheduledDeriveDeviceEtag } from "./etag.interceptor.ts";

import type { ServiceSchedulerScheduledDeriveDeviceIndexed } from "./device-indexed.service.ts";

const HISTORY = "5d41402abc4b2a76b9719d911017c592ae0f3a6c";

test("derived device etag", async (t: TestContext) => {
	let version = { derived: 1765713600000, history: HISTORY };
	const interceptor = new InterceptorSchedulerScheduledDeriveDeviceEtag({
		version: async () => version,
	} as unknown as ServiceSchedulerScheduledDeriveDeviceIndexed);

	/** tag of a successful response */
	const tagged = async () =>
		(
			(await firstValueFrom(
				await interceptor.intercept(
					executionContext(() => {}, { headers: {} }),
					{ handle: () => of({ code: 200, headers: {} }) },
				),
			)) as { headers: { etag: string } }
		).headers.etag;
	const ETAG = await tagged();

	await t.test("follows derivation and history", async (t: TestContext) => {
		const current = version;
		for (const changed of [{ derived: 1765713600001 }, { history: "other" }]) {
			version = { ...current, ...changed };
			t.assert.notStrictEqual(await tagged(), ETAG, JSON.stringify(changed));
		}
		version = current;
		t.assert.strictEqual(await tagged(), ETAG);
	});

	await t.test(
		"answers current versions without handling",
		async (t: TestContext) => {
			let handled = false;
			const response = await firstValueFrom(
				await interceptor.intercept(
					executionContext(() => {}, { headers: { "if-none-match": ETAG } }),
					{
						handle: () => {
							handled = true;
							return of(null);
						},
					},
				),
			);

			t.assert.deepStrictEqual(response, {
				code: 304,
				headers: {
					etag: ETAG,
					"access-control-allow-origin": "*",
					"cache-control": "no-cache",
				},
			});
			t.assert.strictEqual(handled, false);
		},
	);

	await t.test("tags successful responses", async (t: TestContext) => {
		const response = await firstValueFrom(
			await interceptor.intercept(
				executionContext(() => {}, { headers: {} }),
				{
					handle: () =>
						of({
							code: 200,
							contentType: "application/json",
							body: [],
							headers: { "cache-control": "no-cache" },
						}),
				},
			),
		);

		t.assert.deepStrictEqual(response, {
			code: 200,
			contentType: "application/json",
			body: [],
			headers: { "cache-control": "no-cache", etag: ETAG },
		});
	});
});
