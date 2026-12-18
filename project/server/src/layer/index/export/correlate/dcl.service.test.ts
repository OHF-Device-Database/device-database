import { type TestContext, test } from "node:test";

import { logger } from "../../../../logger.ts";
import {
	type IndexExportCorrelateDclModel,
	type IndexExportCorrelateDclVid,
	ServiceIndexExportCorrelateDcl,
} from "./dcl.service.ts";

logger.silent = true;

const model = (
	overrides: Partial<IndexExportCorrelateDclModel> & {
		vid: number;
		pid: number;
	},
): IndexExportCorrelateDclModel => ({
	product_name: null,
	product_label: null,
	part_number: null,
	commissioning_custom_flow: 0,
	cd_certificate_id: null,
	transport: null,
	user_manual_url: null,
	support_url: null,
	product_url: null,
	...overrides,
});

test("index export dcl", async (t: TestContext) => {
	await t.test("condenses vendors", (t: TestContext) => {
		for (const [name, expected] of [
			["Lumi United Technology Co., Ltd.", "lumiunited"],
			["Signify Netherlands B.V.", "signifynetherlands"],
			["Reolink Technology Pte. Ltd.", "reolink"],
			["Third Reality", "thirdreality"],
			["ThirdReality, Inc.", "thirdreality"],
			["BSH Hausgeräte GmbH", "bshhausgerate"],
			// a suffix alone stays
			["Group", "group"],
		] as const) {
			t.assert.strictEqual(
				ServiceIndexExportCorrelateDcl.condenseVendor(name),
				expected,
				name,
			);
		}
	});

	const dcl = ServiceIndexExportCorrelateDcl.index(
		[
			{
				vid: 1,
				name: "Acme",
				company_legal_name: "Acme Inc.",
				company_preferred_name: null,
				landing_page_url: "https://acme.example",
			},
			{
				vid: 2,
				name: "Acme",
				company_legal_name: null,
				company_preferred_name: null,
				landing_page_url: "https://acme.example/eu",
			},
		],
		[
			model({ vid: 1, pid: 1, product_name: "Acme Bulb X1", part_number: "1" }),
			model({ vid: 1, pid: 2, product_name: "Plug" }),
			model({
				vid: 1,
				pid: 3,
				product_name: "Test Bulb",
				product_label: "XB2",
			}),
			model({ vid: 2, pid: 1, product_name: "Smart Switch" }),
		],
	);

	await t.test("infers vendors by name", (t: TestContext) => {
		t.assert.deepStrictEqual(dcl.inferVendors("ACME, Inc"), [1, 2]);
		t.assert.deepStrictEqual(dcl.inferVendors("Globex"), []);
	});

	await t.test("landing page vendors agree on", (t: TestContext) => {
		const vids = (...vids: number[]) => vids as IndexExportCorrelateDclVid[];
		t.assert.strictEqual(dcl.landingPage(vids(1)), "https://acme.example");
		// of those stating one
		t.assert.strictEqual(dcl.landingPage(vids(1, 3)), "https://acme.example");
		t.assert.strictEqual(dcl.landingPage(vids(1, 2)), null);
		t.assert.strictEqual(dcl.landingPage(vids()), null);
	});

	await t.test("matches models by name", (t: TestContext) => {
		const match = (...names: string[]) =>
			dcl
				.matchModels([1, 2] as IndexExportCorrelateDclVid[], {
					manufacturer: "Acme",
					names,
				})
				.map(({ vid, pid }) => `${vid}/${pid}`);

		// vendor names are dropped
		t.assert.deepStrictEqual(match("Bulb X1"), ["1/1"]);
		t.assert.deepStrictEqual(match("Acme Bulb-X1"), ["1/1"]);
		t.assert.deepStrictEqual(match("smart switch"), ["2/1"]);
		// any of them
		t.assert.deepStrictEqual(match("Bulb", "X1", "Bulb X1"), ["1/1"]);
		// short, or wordy without digits
		t.assert.deepStrictEqual(match("1"), []);
		t.assert.deepStrictEqual(match("Plug"), []);
		// test products
		t.assert.deepStrictEqual(match("XB2"), []);
		// other vendors
		t.assert.deepStrictEqual(
			dcl.matchModels([3] as IndexExportCorrelateDclVid[], {
				manufacturer: "Acme",
				names: ["Bulb X1"],
			}),
			[],
		);
	});

	await t.test("derives traits models agree on", (t: TestContext) => {
		const a = model({
			vid: 1,
			pid: 1,
			commissioning_custom_flow: 2,
			cd_certificate_id: "CSA1",
			transport: "wi-fi,bluetooth,wi-fi",
		});
		t.assert.deepStrictEqual(ServiceIndexExportCorrelateDcl.commonTraits([a]), {
			"v1-matter-certificate-id": "CSA1",
			"v1-connectivity": ["matter-over-wifi", "bluetooth-le"],
			"v1-setup-requires-vendor-app": true,
		});

		t.assert.deepStrictEqual(
			ServiceIndexExportCorrelateDcl.commonTraits([
				a,
				model({
					vid: 1,
					pid: 2,
					cd_certificate_id: "CSA2",
					transport: "bluetooth,wi-fi",
				}),
			]),
			{ "v1-connectivity": ["matter-over-wifi", "bluetooth-le"] },
		);

		t.assert.deepStrictEqual(
			ServiceIndexExportCorrelateDcl.commonTraits([
				model({ vid: 1, pid: 1, transport: "" }),
			]),
			{},
		);
		t.assert.deepStrictEqual(
			ServiceIndexExportCorrelateDcl.commonTraits([]),
			{},
		);
	});

	await t.test("derives urls", (t: TestContext) => {
		// as accepted by `Url`
		for (const [url, valid] of [
			["https://example.com", true],
			["N/A", false],
		] as const) {
			t.assert.deepStrictEqual(
				ServiceIndexExportCorrelateDcl.commonTraits([
					model({ vid: 1, pid: 1, support_url: url }),
				]),
				valid ? { "v1-support-url": url } : {},
				url,
			);
		}

		t.assert.deepStrictEqual(
			ServiceIndexExportCorrelateDcl.commonTraits([
				model({
					vid: 1,
					pid: 1,
					user_manual_url: "https://example.com/manual",
					product_url: "https://example.com/eu",
				}),
				model({
					vid: 1,
					pid: 2,
					user_manual_url: "https://example.com/manual",
					product_url: "https://example.com/us",
				}),
			]),
			{ "v1-user-manual-url": "https://example.com/manual" },
		);
	});
});
