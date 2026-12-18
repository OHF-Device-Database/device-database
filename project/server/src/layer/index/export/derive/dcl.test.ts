import { type TestContext, test } from "node:test";

import { logger } from "../../../../logger.ts";
import { parseIndexJsonTree } from "../../json.ts";
import { shard } from "../../locate.ts";
import {
	type IndexExportCorrelateDclModel,
	ServiceIndexExportCorrelateDcl,
} from "../correlate/dcl.service.ts";
import { IndexExportTraitValueLookup } from "../lookup.ts";
import { IndexExportTree } from "../tree.ts";
import { IndexExportDeviceAccessor } from "./accessor.ts";
import { IndexExportDeriveDcl } from "./dcl.ts";
import { IndexExportDeriveDevice } from "./device.ts";

import type { IndexExportableDevice } from "./base.ts";

logger.silent = true;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const inferred = (value: unknown) =>
	json({ value, source: { kind: "inferred" } });
const inferredAll = (values: unknown[]) =>
	json({ values, source: { kind: "inferred" } });
const csa = (value: unknown) =>
	json({ value, source: { kind: "database", value: "csa" } });
const csaAll = (values: unknown[]) =>
	json({ values, source: { kind: "database", value: "csa" } });

const flatten = (entries: IndexExportTree) =>
	Object.fromEntries(
		[...entries].map(([path, node]) => [path, node.content.toString()]),
	);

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

const dcl = ServiceIndexExportCorrelateDcl.index(
	[
		{
			vid: 1,
			name: "Acme",
			company_legal_name: null,
			company_preferred_name: null,
			landing_page_url: "https://acme.example",
		},
		{
			vid: 2,
			name: "Globex",
			company_legal_name: "Globex Inc.",
			company_preferred_name: null,
			// not a `http(s)` url
			landing_page_url: "globex.example",
		},
		// shares acme's name
		{
			vid: 3,
			name: "ACME",
			company_legal_name: null,
			company_preferred_name: null,
			landing_page_url: null,
		},
	],
	[
		model({
			vid: 1,
			pid: 1,
			product_name: "Acme Bulb X1",
			commissioning_custom_flow: 2,
			cd_certificate_id: "CSA1",
			transport: "thread,bluetooth",
			user_manual_url: "https://acme.example/x1.pdf",
			support_url: "acme.example/support",
		}),
		model({
			vid: 1,
			pid: 2,
			product_name: "Bulb X1",
			product_label: "Test",
			cd_certificate_id: "CSA9",
			transport: "wi-fi",
		}),
		model({ vid: 3, pid: 1, product_name: "Bulb X1" }),
		model({
			vid: 2,
			pid: 7,
			product_name: "Plug X1",
			cd_certificate_id: "CSA3",
			transport: "wi-fi",
		}),
		model({
			vid: 2,
			pid: 8,
			product_name: "PLUG-X1",
			cd_certificate_id: "CSA4",
			transport: "wi-fi",
		}),
	],
);

const device = (
	overrides: Partial<IndexExportableDevice>,
): IndexExportDeviceAccessor =>
	new IndexExportDeviceAccessor({
		id: "bbbb0000-0000-4000-8000-000000000000",
		integration: "unknown",
		manufacturer: "Acme",
		model: null,
		model_id: null,
		derived_device_id_canonical: null,
		...overrides,
	});

const acme = IndexExportDeriveDevice.brand("Acme");
const globex = IndexExportDeriveDevice.brand("Globex");

const empty = new IndexExportTraitValueLookup(new IndexExportTree());

test("index export derive dcl traits", async (t: TestContext) => {
	const bulb = device({ integration: "zha", model: "Bulb", model_id: "X1" });
	const root = shard("devices", bulb.id);

	await t.test("curated vendor ids", async (t: TestContext) => {
		const curated = new IndexExportTraitValueLookup(
			new IndexExportTree([
				[
					`${shard("brands", acme)}/v1-csa-vendor-ids.json`,
					{
						content: parseIndexJsonTree(
							"value.json",
							'{"values": [1], "source": {"kind": "community"}}',
						),
					},
				],
				// aliases inherit them
				[
					`${shard("brands", IndexExportDeriveDevice.brand("Acme Corp"))}/v1-alias-of.json`,
					{
						content: parseIndexJsonTree(
							"value.json",
							JSON.stringify({
								link: `entity:brand:${acme}`,
								source: { kind: "community" },
							}),
						),
					},
				],
			]),
		);
		const expected = {
			// integration and ledger merged, the weaker claim of both
			[`${root}/v1-connectivity.json`]: inferredAll([
				"zigbee",
				"matter-over-thread",
				"bluetooth-le",
			]),
			// test products left out
			[`${root}/v1-matter-certificate-id.json`]: csa("CSA1"),
			[`${root}/v1-setup-requires-vendor-app.json`]: csa(true),
			// malformed support url left out
			[`${root}/v1-user-manual-url.json`]: csa("https://acme.example/x1.pdf"),
		};

		const curatedDerive = new IndexExportDeriveDcl(curated, dcl);

		// vendor identifiers not emitted, as they are present already, the landing page of their vendor is
		t.assert.deepStrictEqual(flatten(curatedDerive.traits(bulb)), {
			...expected,
			[`${shard("brands", acme)}/v1-landing-page-url.json`]: csa(
				"https://acme.example",
			),
		});
		t.assert.deepStrictEqual(
			flatten(
				curatedDerive.traits(
					device({
						integration: "zha",
						manufacturer: "Acme Corp",
						model: "Bulb",
						model_id: "X1",
					}),
				),
			),
			{
				...expected,
				[`${shard("brands", IndexExportDeriveDevice.brand("Acme Corp"))}/v1-landing-page-url.json`]:
					csa("https://acme.example"),
			},
		);
	});

	await t.test("inferred vendor ids", (t: TestContext) => {
		const derive = new IndexExportDeriveDcl(empty, dcl);

		// matched by name, models of vendors sharing it disagree on everything
		t.assert.deepStrictEqual(flatten(derive.traits(bulb)), {
			[`${shard("brands", acme)}/v1-csa-vendor-ids.json`]: inferredAll([1, 3]),
			// attributed through inferred vendor ids
			[`${shard("brands", acme)}/v1-landing-page-url.json`]: inferred(
				"https://acme.example",
			),
		});

		const plug = device({
			integration: "lifx",
			manufacturer: "Globex",
			model: "Plug X1",
			model_id: "x1",
		});
		const expected = {
			// malformed landing page left out
			[`${shard("brands", globex)}/v1-csa-vendor-ids.json`]: inferredAll([2]),
			// solely the ledger's, certificates of both models disagree
			[`${root}/v1-connectivity.json`]: csaAll(["matter-over-wifi"]),
		};
		t.assert.deepStrictEqual(flatten(derive.traits(plug)), expected);

		// emitted along with every device of the brand, resolved once
		t.assert.deepStrictEqual(flatten(derive.traits(plug)), expected);
	});

	await t.test("unmatched", (t: TestContext) => {
		// neither a vendor nor a model, integration connectivity is left to the device's own traits
		t.assert.deepStrictEqual(
			flatten(
				new IndexExportDeriveDcl(empty, dcl).traits(
					device({
						integration: "zwave_js",
						manufacturer: "Initech",
						model_id: "G2",
					}),
				),
			),
			{},
		);
	});
});
