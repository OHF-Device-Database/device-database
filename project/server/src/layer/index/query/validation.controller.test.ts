import { type TestContext, test } from "node:test";

import {
	BadRequestException,
	UnsupportedMediaTypeException,
} from "@nestjs/common";

import { logger } from "../../../logger.ts";
import {
	insertHeadTraitDefinition,
	insertHeadTraitTranslation,
} from "../../../service/database/query/index/head-insert.ts";
import { testDatabase } from "../../../service/database/utility.ts";
import { invoke } from "../../test.ts";
import { HEAD_ENTITY_INSERTS } from "../index.service.ts";
import { ServiceIndexQuery } from "./query.service.ts";
import { ControllerIndexQueryValidation } from "./validation.controller.ts";
import { ServiceIndexQueryValidation } from "./validation.service.ts";

import type { IDatabase } from "../../../service/database/index.ts";

logger.silent = true;

const brands = {
	acme: "aaaa0000-0000-4000-8000-000000000000",
} as const;
const devices = {
	bulb: "cccc0000-0000-4000-8000-000000000000",
	copy: "dddd0000-0000-4000-8000-000000000000",
	added: "eeee0000-0000-4000-8000-000000000000",
} as const;
const community = { kind: "community" } as const;

const picker = (resource: Record<string, unknown>, multiple = false) =>
	JSON.stringify({ type: "picker", resource, pattern: { multiple } });

/** `[history hash, kind, trait, change]`, `value` being jsonc as authored */
const definitions: [string, string, string, Record<string, unknown>][] = [
	[
		"a",
		"device",
		"v1-width-mm",
		{
			kind: "added",
			value: '{"type": "number", "pattern": {"bounds": {"max": 100}}}',
		},
	],
	[
		"b",
		"device",
		"v1-width-mm",
		{
			kind: "modified",
			// comments retained as authored
			value:
				'{"type": "number", "pattern": {"bounds": {"max": 200}}} // widened',
		},
	],
	["a", "device", "v1-name", { kind: "added", value: '{"type": "text"}' }],
	[
		"a",
		"device",
		"v1-overview",
		{ kind: "added", value: '{"type": "text", "translated": true}' },
	],
	[
		"a",
		"device",
		"v1-brand",
		{ kind: "added", value: picker({ type: "internal", id: "entity-brand" }) },
	],
	[
		"a",
		"device",
		"v1-duplicate-of",
		{ kind: "added", value: picker({ type: "internal", id: "entity-device" }) },
	],
	[
		"a",
		"category",
		"v1-parent",
		{
			kind: "added",
			value: picker({ type: "internal", id: "entity-category" }),
		},
	],
	[
		"a",
		"brand",
		"v1-csa-vendor-ids",
		{
			kind: "added",
			value: picker({ type: "external", id: "csa-vendor" }, true),
		},
	],
	// not a trait type
	["a", "device", "v1-photos", { kind: "added", value: '{"type": "photos"}' }],
];

/** `[kind, id, trait, value, language]` set by commit `a`, links held as ids */
const entities: [string, string, string, unknown, string | null][] = [
	["brand", brands.acme, "v1-csa-vendor-ids", [4447], null],
	["device", devices.bulb, "v1-name", "Bulb", null],
	["device", devices.bulb, "v1-width-mm", 60, null],
	["device", devices.bulb, "v1-brand", brands.acme, null],
	["device", devices.bulb, "v1-overview", "Bright", "en"],
	["device", devices.copy, "v1-duplicate-of", devices.bulb, null],
	// bulb → lighting → home
	["category", "bulb", "v1-parent", "lighting", null],
	["category", "lighting", "v1-parent", "home", null],
];

/** `[kind, trait, language, value]` set by commit `a` */
const translations: [string, string, string, Record<string, unknown>][] = [
	["device", "v1-width-mm", "en", { label: "Width", description: "In mm." }],
	["device", "v1-width-mm", "de", { label: "Breite", description: "In mm." }],
	[
		"device",
		"v1-overview",
		"en",
		{ label: "Overview", description: "In brief." },
	],
];

const populate = (db: IDatabase<"index">) => {
	db.raw.exec(
		"insert into history (hash, sequence, created_at) values ('a', 0, 0), ('b', 1, 0)",
	);
	for (const [idx, [hash, kind, trait, change]] of definitions.entries()) {
		db.raw.exec(
			"insert into history_change_trait_definition (id, history_hash, entity_kind, trait, change) values (@id, @hash, @kind, @trait, @change)",
			{ id: String(idx), hash, kind, trait, change: JSON.stringify(change) },
		);
	}
	for (const [idx, [kind, id, trait, value, language]] of entities.entries()) {
		db.raw.exec(
			"insert into history_change_entity (id, history_hash, entity_kind, entity_id, trait, language, change, source) values (@idx, 'a', @kind, @id, @trait, @language, json_object('kind', 'added', 'value', json(@value)), @source)",
			{
				idx: String(idx),
				kind,
				id,
				trait,
				language,
				value: JSON.stringify(value),
				source: JSON.stringify(community),
			},
		);
	}
	for (const [idx, [kind, trait, language, value]] of translations.entries()) {
		db.raw.exec(
			"insert into history_change_trait_translation (id, history_hash, entity_kind, trait, language, change) values (@id, 'a', @kind, @trait, @language, json_object('kind', 'added', 'value', json(@value)))",
			{ id: String(idx), kind, trait, language, value: JSON.stringify(value) },
		);
	}
	db.raw.exec(
		"insert into external_dcl_vendor (vid, name, company_legal_name, company_preferred_name) values (4447, null, null, null)",
	);
	// head of the changes above, within a transaction as entities are referenced deferred
	db.raw.exec("begin");
	for (const { query } of [
		insertHeadTraitDefinition,
		insertHeadTraitTranslation,
		...HEAD_ENTITY_INSERTS,
	]) {
		db.raw.exec(query);
	}
	db.raw.exec("commit");
};

let controller: ControllerIndexQueryValidation;

type Response = {
	code: number;
	body: {
		valid: boolean;
		issues: { path: string; code: string; message: string }[];
		current: { content: unknown; revision: string } | null;
		change: string | null;
	};
	headers?: Record<string, string>;
};

const query = (
	handler: "device" | "brand" | "category",
	id: string,
	trait: string,
	body: Record<string, unknown>,
) =>
	invoke(controller, handler, {
		params: { id, trait },
		query: {},
		headers: { "content-type": "application/json" },
		body,
	}) as Promise<Response>;

/** `[path, code]` of issues */
const issues = (response: Response) =>
	response.body.issues.map(({ path, code }) => [path, code]);

test("index query validation", async (t: TestContext) => {
	await using db = await testDatabase(
		"index",
		{ derived: true, index: true },
		undefined,
		false,
	);
	populate(db);
	const service = new ServiceIndexQueryValidation(new ServiceIndexQuery(db));
	controller = new ControllerIndexQueryValidation(service);

	await t.test(
		"tells unchanged content of an entity apart",
		async (t: TestContext) => {
			const response = await query("device", devices.bulb, "v1-width-mm", {
				content: { value: 60, source: community },
			});
			t.assert.strictEqual(response.code, 200);
			t.assert.deepStrictEqual(response.body, {
				valid: true,
				issues: [],
				current: { content: { value: 60, source: community }, revision: "a" },
				change: "unchanged",
			});
			t.assert.strictEqual(
				response.headers?.["accept-query"],
				"application/json",
			);
			t.assert.strictEqual(response.headers?.["cache-control"], "no-cache");
		},
	);

	await t.test("validates modifications", async (t: TestContext) => {
		const response = await query("device", devices.bulb, "v1-width-mm", {
			content: { value: 250, source: community },
		});
		t.assert.strictEqual(response.body.valid, false);
		t.assert.deepStrictEqual(issues(response), [["/content/value", "bounds"]]);
		t.assert.strictEqual(response.body.change, "modified");
	});

	await t.test(
		"compares links and translated values as files hold them",
		async (t: TestContext) => {
			const linked = await query("device", devices.bulb, "v1-brand", {
				content: { link: `entity:brand:${brands.acme}`, source: community },
			});
			t.assert.strictEqual(linked.body.change, "unchanged");

			const translated = await query("device", devices.bulb, "v1-overview", {
				language: "en",
				content: { value: "Bright", source: community },
			});
			t.assert.strictEqual(translated.body.change, "unchanged");

			const other = await query("device", devices.bulb, "v1-overview", {
				language: "de",
				content: { value: "Hell", source: community },
			});
			t.assert.strictEqual(other.body.change, "added");
		},
	);

	await t.test(
		"answers unknown entities and traits with 404",
		async (t: TestContext) => {
			const entity = await query("device", devices.added, "v1-name", {
				content: { value: "Plug", source: community },
			});
			t.assert.strictEqual(entity.code, 404, "entity not in the index");

			const response = await query("device", devices.bulb, "v1-unknown", {
				content: { value: true, source: community },
			});
			t.assert.strictEqual(response.code, 404);

			const kind = await query("brand", brands.acme, "v1-width-mm", {
				content: { value: 1, source: community },
			});
			t.assert.strictEqual(kind.code, 404, "of another kind");
		},
	);

	await t.test("rejects malformed identifiers", (t: TestContext) => {
		for (const [handler, id] of [
			["device", "bulb"],
			["category", "Not Kebab"],
		] as const) {
			t.assert.throws(
				() =>
					query(handler, id, "v1-name", {
						content: { value: "x", source: community },
					}),
				(error: unknown) => error instanceof BadRequestException,
			);
		}
	});

	await t.test(
		"reports stored definitions that are invalid",
		async (t: TestContext) => {
			const response = await query("device", devices.bulb, "v1-photos", {
				content: { value: true, source: community },
			});
			t.assert.strictEqual(response.body.valid, false);
			t.assert.deepStrictEqual(issues(response), [["", "definition"]]);
			t.assert.strictEqual(response.body.current, null);
			t.assert.strictEqual(response.body.change, null);
		},
	);

	await t.test("checks references", async (t: TestContext) => {
		t.assert.deepStrictEqual(
			issues(
				await query("device", devices.bulb, "v1-brand", {
					content: { link: "entity:brand:absent", source: community },
				}),
			),
			[["/content/link", "reference"]],
		);
	});

	await t.test(
		"rejects entities linking themselves",
		async (t: TestContext) => {
			const response = await query("device", devices.copy, "v1-duplicate-of", {
				content: { link: `entity:device:${devices.copy}`, source: community },
			});
			t.assert.deepStrictEqual(issues(response), [["/content/link", "self"]]);
		},
	);

	await t.test("rejects links leading back", async (t: TestContext) => {
		const parent = (id: string, link: string) =>
			query("category", id, "v1-parent", {
				content: { link: `entity:category:${link}`, source: community },
			});

		t.assert.deepStrictEqual(issues(await parent("lighting", "bulb")), [
			["/content/link", "cycle"],
		]);
		t.assert.deepStrictEqual(
			issues(await parent("bulb", "lighting")),
			[],
			"as linked already",
		);
	});

	await t.test(
		"validates against supplied definitions",
		async (t: TestContext) => {
			const widened = await service.validate(
				{
					kind: "device",
					id: devices.bulb,
					trait: "v1-width-mm",
					content: { value: 250, source: community },
				},
				{ type: "number", pattern: { bounds: { max: 300 } } },
			);
			t.assert.deepStrictEqual(widened, {
				valid: true,
				issues: [],
				// as indexed, laid out per the supplied definition
				current: { content: { value: 60, source: community }, revision: "a" },
				change: "modified",
			});

			const added = await service.validate(
				{
					kind: "device",
					id: devices.bulb,
					trait: "v1-local-operation",
					content: { value: true, source: community },
				},
				{ type: "toggle" },
			);
			t.assert.strictEqual(added?.valid, true, "of a trait yet to be added");
			t.assert.strictEqual(added?.change, "added");

			const linked = await service.validate(
				{
					kind: "category",
					id: "lighting",
					trait: "v1-parent",
					content: { link: "entity:category:bulb", source: community },
				},
				{
					type: "picker",
					resource: { type: "internal", id: "entity-category" },
				},
			);
			t.assert.deepStrictEqual(
				linked?.issues.map(({ path, code }) => [path, code]),
				[["/content/link", "cycle"]],
				"entity checks drawing on the index regardless",
			);

			t.assert.strictEqual(
				await service.validate(
					{
						kind: "device",
						id: devices.added,
						trait: "v1-local-operation",
						content: { value: true, source: community },
					},
					{ type: "toggle" },
				),
				null,
				"entity not in the index",
			);
		},
	);

	const trait = (
		entity: string,
		id: string,
		body:
			| {
					definition: Record<string, unknown>;
					translations: Record<string, unknown>;
			  }
			| string,
		contentType = "application/jsonc",
	) =>
		invoke(controller, "trait", {
			params: { entity, trait: id },
			query: {},
			headers: { "content-type": contentType },
			// as the platform holds jsonc, as text
			body: typeof body === "string" ? body : JSON.stringify(body),
		}) as Promise<{
			code: number;
			body: {
				valid: boolean;
				issues: { path: string; code: string; message: string }[];
				current: {
					definition: { content: unknown; revision: string };
					translations: Record<string, { content: unknown; revision: string }>;
				} | null;
				change: {
					definition: string;
					translations: Record<string, string>;
				};
				affected: {
					count: number;
					items: {
						id: string;
						language: string | null;
						issues: { path: string; code: string }[];
					}[];
				} | null;
			};
		}>;

	const width = {
		en: { label: "Width", description: "In mm." },
		de: { label: "Breite", description: "In mm." },
	};

	await t.test("validates traits yet to be added", async (t: TestContext) => {
		const response = await trait("device", "v1-weight-g", {
			definition: { type: "number", unit: "g" },
			translations: { en: { label: "Weight", description: "In grams." } },
		});
		t.assert.strictEqual(response.code, 200);
		t.assert.deepStrictEqual(response.body, {
			valid: true,
			issues: [],
			current: null,
			change: { definition: "added", translations: { en: "added" } },
			affected: null,
		});
	});

	await t.test(
		"tells unchanged traits apart, comments aside",
		async (t: TestContext) => {
			const response = await trait("device", "v1-width-mm", {
				definition: { type: "number", pattern: { bounds: { max: 200 } } },
				translations: width,
			});
			t.assert.deepStrictEqual(response.body.change, {
				definition: "unchanged",
				translations: { de: "unchanged", en: "unchanged" },
			});
			t.assert.strictEqual(response.body.affected, null);
			t.assert.deepStrictEqual(response.body.current?.definition, {
				content: { type: "number", pattern: { bounds: { max: 200 } } },
				revision: "b",
			});
		},
	);

	await t.test(
		"reports values a modified definition renders invalid",
		async (t: TestContext) => {
			const response = await trait("device", "v1-width-mm", {
				definition: { type: "number", pattern: { bounds: { max: 50 } } },
				translations: {
					en: width.en,
					fr: { label: "Largeur", description: "En mm." },
				},
			});
			t.assert.strictEqual(response.body.valid, true, "values affected aside");
			t.assert.deepStrictEqual(response.body.change, {
				definition: "modified",
				translations: { de: "removed", en: "unchanged", fr: "added" },
			});
			t.assert.deepStrictEqual(response.body.affected, {
				count: 1,
				items: [
					{
						id: devices.bulb,
						language: null,
						issues: [
							{
								path: "/content/value",
								code: "bounds",
								message: "not within [-∞, 50]",
							},
						],
					},
				],
			});
		},
	);

	await t.test("reports values to be laid out anew", async (t: TestContext) => {
		const response = await trait("device", "v1-overview", {
			definition: { type: "text" },
			translations: { en: { label: "Overview", description: "In brief." } },
		});
		t.assert.deepStrictEqual(
			response.body.affected?.items.map(({ id, language, issues }) => [
				id,
				language,
				issues.map(({ code }) => code),
			]),
			[[devices.bulb, "en", ["layout"]]],
		);
	});

	await t.test(
		"reports invalid definitions and translations",
		async (t: TestContext) => {
			const response = await trait("device", "v1-width-mm", {
				definition: { type: "number", pattern: { step: 0 } },
				translations: { de: { label: "Breite" } },
			});
			t.assert.strictEqual(response.body.valid, false);
			t.assert.deepStrictEqual(issues(response as unknown as Response), [
				["/definition/pattern/step", "definition"],
				["/translations", "language"],
				["/translations/de/description", "translation"],
			]);
			t.assert.strictEqual(
				response.body.affected,
				null,
				"invalid definitions not checked against values",
			);
		},
	);

	await t.test("rejects malformed trait identifiers", (t: TestContext) => {
		t.assert.throws(
			() =>
				trait("device", "V1 Width", {
					definition: { type: "toggle" },
					translations: { en: { label: "x", description: "x" } },
				}),
			(error: unknown) => error instanceof BadRequestException,
		);
	});

	await t.test("takes jsonc alone", async (t: TestContext) => {
		const commented = await trait(
			"device",
			"v1-weight-g",
			`{
				// as authored
				"definition": { "type": "number", "unit": "g", },
				"translations": { "en": { "label": "Weight", "description": "In grams." } },
			}`,
		);
		t.assert.strictEqual(
			commented.body.valid,
			true,
			"comments, trailing commas",
		);

		const body = {
			definition: { type: "toggle" },
			translations: { en: { label: "x", description: "x" } },
		};
		t.assert.throws(
			() =>
				invoke(controller, "trait", {
					params: { entity: "device", trait: "v1-x" },
					query: {},
					headers: { "content-type": "application/json" },
					body,
				}),
			(error: unknown) => error instanceof UnsupportedMediaTypeException,
			"json",
		);
		t.assert.throws(
			() => trait("device", "v1-x", '{ "definition": '),
			(error: unknown) => error instanceof BadRequestException,
			"malformed",
		);
	});
});
