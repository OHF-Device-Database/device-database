import { type TestContext, test } from "node:test";

import { corporateDesignator } from "./corporate-designator.ts";

test("corporate designator", (t: TestContext) => {
	for (const [name, expected] of [
		["Lumi United Technology Co., Ltd.", "Lumi United"],
		["Signify Netherlands B.V.", "Signify Netherlands"],
		["Reolink Technology Pte. Ltd.", "Reolink"],
		["ThirdReality, Inc.", "ThirdReality"],
		["Danfoss A/S", "Danfoss"],
		["Bticino S.p.A.", "Bticino"],
		["Acme s.r.o", "Acme"],
		["Acme GmbH & Co. KG", "Acme"],
		["Acme Corp + Co", "Acme"],
		["Company", "Company"],
		["Ikea of Sweden", "Ikea of Sweden"],
		["Sasquatch", "Sasquatch"],
	] as const) {
		t.assert.strictEqual(name.replace(corporateDesignator, ""), expected, name);
	}
});
