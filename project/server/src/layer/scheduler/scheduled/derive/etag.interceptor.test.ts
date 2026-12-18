import { type TestContext, test } from "node:test";

import { firstValueFrom, of } from "rxjs";

import { executionContext } from "../../../test.ts";
import {
	deriveDeviceEtag,
	InterceptorSchedulerScheduledDeriveDeviceEtag,
} from "./etag.interceptor.ts";

import type { ServiceSchedulerScheduledDeriveDeviceIndexed } from "./device-indexed.service.ts";

const HISTORY = "5d41402abc4b2a76b9719d911017c592ae0f3a6c";
const ETAG = `W/"1765713600000.${HISTORY}.dev"`;

test("derived device etag", async (t: TestContext) => {
	await t.test("is readable", (t: TestContext) => {
		t.assert.strictEqual(
			deriveDeviceEtag({
				derived: 1765713600000,
				history: HISTORY,
				build: "dev",
			}),
			ETAG,
		);
		t.assert.strictEqual(
			deriveDeviceEtag({ derived: null, history: null, build: "dev" }),
			'W/"none.none.dev"',
		);
	});

	const interceptor = new InterceptorSchedulerScheduledDeriveDeviceEtag({
		version: async () => ({ derived: 1765713600000, history: HISTORY }),
	} as unknown as ServiceSchedulerScheduledDeriveDeviceIndexed);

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
