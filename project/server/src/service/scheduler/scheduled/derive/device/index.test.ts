import { type TestContext, test } from "node:test";

import { testDatabase } from "../../../../database/utility.ts";
import { SchedulerScheduledDeriveDevice } from "./index.ts";

test("scheduled derive device", async (t: TestContext) => {
	await t.test(
		"records when it derived, along with what it derived",
		async (t: TestContext) => {
			await using db = await testDatabase("derived", {
				derived: true,
				staging: true,
			});
			const derivation = () => [
				...db.raw.query(
					"select derived_at from derived_device_derivation",
					{ returnArray: true },
					{},
				),
			];

			t.assert.deepStrictEqual(derivation(), []);

			t.mock.timers.enable({ apis: ["Date"], now: 1765713600000 });
			await new SchedulerScheduledDeriveDevice(db).run();
			t.assert.deepStrictEqual(derivation(), [[1765713600000]]);

			// a single row, replaced
			t.mock.timers.tick(1000);
			await new SchedulerScheduledDeriveDevice(db).run();
			t.assert.deepStrictEqual(derivation(), [[1765713601000]]);
		},
	);
});
