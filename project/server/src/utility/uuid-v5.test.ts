import { type TestContext, test } from "node:test";

import { uuidV5 } from "./uuid-v5.ts";

test("uuid v5", (t: TestContext) => {
	// dns namespace
	t.assert.strictEqual(
		uuidV5(
			Buffer.from("6ba7b8109dad11d180b400c04fd430c8", "hex"),
			"www.example.com",
		),
		"2ed6657d-e927-568b-95e1-2665a8aea6a2",
	);

	// url namespace, name encoded as utf-8
	t.assert.strictEqual(
		uuidV5(
			Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex"),
			"https://example.com/ü",
		),
		"a17f7a1d-6bb5-51a9-9d32-f9d2fdeec8b6",
	);
});
