import { Inject, Injectable } from "@nestjs/common";
import { Schema } from "effect";
import { isLeft } from "effect/Either";

import haCategories from "../../../data/ha-categories.json" with {
	type: "json",
};
import matterDeviceTypes from "../../../data/matter-device-types.json" with {
	type: "json",
};
import { counted } from "../../../service/database/index.ts";
import { getHistoryLatest } from "../../../service/database/query/index/history-get.ts";
import {
	getQueryBrands,
	getQueryBrandsPaged,
	getQueryCategories,
	getQueryCategoriesPaged,
	getQueryDevices,
	getQueryDevicesPaged,
	getQueryDistributionSorted,
	getQueryEntityTraitCurrent,
	getQueryEntityTraits,
	getQueryLinkCycle,
	getQueryReferences,
	getQueryTraitDefinitionAt,
	getQueryTraitDefinitions,
	getQueryTraitDefinitionsPaged,
	getQueryTraitOptions,
	getQueryTraitOptionsPaged,
	getQueryTraitTranslations,
	getQueryTraitTranslationsAuthored,
	getQueryTraitValuesLatest,
	getQueryVendors,
	getQueryVendorTitles,
	getQueryVersion,
} from "../../../service/database/query/index/query-get.ts";
import { floor } from "../../../type/codec/integer.ts";
import { isNone, isSome, type Maybe } from "../../../type/maybe.ts";
import { DatabaseIndex } from "../../database/database.module.ts";
import {
	type Encoding,
	TraitDefinitionResource,
	TraitValueSource,
} from "../index.service.ts";
import { EntityKind } from "../locate.ts";

import type {
	DatabaseTransaction,
	IDatabase,
} from "../../../service/database/index.ts";
import type { IndexQueryTraitFilter, IndexQueryTraitType } from "./filter.ts";

export type IndexQueryTranslation = {
	label: string;
	description: string;
	hint: string | undefined;
	placeholder: string | undefined;
	options: Readonly<Record<string, { title: string }>> | undefined;
};

export type IndexQueryDefinition = {
	kind: EntityKind;
	trait: string;
	type: IndexQueryTraitType;
	encoding: Encoding;
	/** values / links held in order */
	multiple: boolean;
	resource: Maybe<typeof TraitDefinitionResource.Type>;
	unit: string | undefined;
	pattern: Readonly<Record<string, unknown>> | undefined;
	revision: string;
	translations: ReadonlyMap<string, IndexQueryTranslation>;
};

/** kind → trait → definition, ordered by trait */
export type IndexQueryDefinitions = ReadonlyMap<
	EntityKind,
	ReadonlyMap<string, IndexQueryDefinition>
>;

/** a single value of a trait, along with the commit that last set it */
export type IndexQueryValue = {
	value: unknown;
	source: TraitValueSource;
	revision: string;
};

/** values of a trait keyed by language, `null` unless translated */
export type IndexQueryValues = ReadonlyMap<Maybe<string>, IndexQueryValue>;

/** kind → id → trait → values of served entities */
export type IndexQueryEntities = ReadonlyMap<
	EntityKind,
	ReadonlyMap<string, ReadonlyMap<string, IndexQueryValues>>
>;

export type IndexQueryTitle = { title: string; description?: string };

/** option of a picker, or what a value picks, titled per language */
/** id of a static option, or of a resource outside the index, as stored, e.g. integers of `csa-vendor` */
export type IndexQueryId = string | number;

/** `value` as stored when an integer, otherwise as text */
export const indexQueryId = (value: unknown): IndexQueryId =>
	typeof value === "number" ? value : String(value);

export type IndexQueryRef = {
	value: IndexQueryId;
	translations: ReadonlyMap<string, IndexQueryTitle>;
};

/** option of a picker, brands and devices counted by derived devices, categories by devices linking them directly, others not counted */
export type IndexQueryOption = IndexQueryRef & { count: Maybe<number> };

/** entities along with what they link to, and titles of the external resources they pick, resource → id → title */
export type IndexQueryPage = {
	entities: IndexQueryEntities;
	titles: ReadonlyMap<string, ReadonlyMap<string, IndexQueryTitle>>;
};

/** values / links of traits holding multiple resolved within, those of `trait` alone when given */
export type IndexQueryWindow = {
	trait: Maybe<string>;
	offset: number;
	limit: number;
};

/** values / links of traits holding multiple served at once */
export const INDEX_QUERY_VALUES_SIZE = floor(20);

/** search over entities, see `GetQueryEntities` */
export type IndexQuerySearch = {
	/** each to be contained in names */
	terms: readonly string[];
	filters: readonly IndexQueryTraitFilter[];
};

/** value distribution of a trait, see `GetQueryDistribution`, options most counted first */
export type IndexQueryDistribution =
	| { kind: "options"; options: { value: IndexQueryId; count: number }[] }
	| { kind: "bounds"; min: number; max: number; count: number }
	| { kind: "presence"; count: number };

const TraitType = Schema.Literal("number", "range", "text", "toggle", "picker");
const isTraitType = Schema.is(TraitType);
const isEntityKind = Schema.is(EntityKind);
const isResource = Schema.is(TraitDefinitionResource);

const TranslationOptions = Schema.Record({
	key: Schema.String,
	value: Schema.Struct({ title: Schema.String }),
});

const Pattern = Schema.Record({ key: Schema.String, value: Schema.Unknown });

type FileEntry = { id: string; name: string; description?: string };

/**
 * resources outside the index shipped as data files rather than stored in it, resource → entries
 *
 * sorted once, by name as `GetQueryTraitOptionsPaged` would, then by id, `rank` being their position therein
 */
const FILES: ReadonlyMap<
	string,
	{
		sorted: readonly FileEntry[];
		byId: ReadonlyMap<string, FileEntry & { rank: number }>;
	}
> = new Map(
	Object.entries<
		Readonly<Record<string, { name: string; description?: string }>>
	>({
		"category-ha": haCategories,
		"matter-device-type": matterDeviceTypes,
	}).map(([resource, entries]) => {
		const sorted = Object.entries(entries)
			.map(([id, entry]) => ({ id, ...entry }))
			.toSorted(
				(a, b) =>
					a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
					a.id.localeCompare(b.id),
			);
		return [
			resource,
			{
				sorted,
				byId: new Map(
					sorted.map((entry, rank) => [entry.id, { ...entry, rank }]),
				),
			},
		];
	}),
);

const json = (text: Maybe<string>): unknown => {
	if (isNone(text)) {
		return undefined;
	}

	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};

const decoded = <A, I>(schema: Schema.Schema<A, I>, text: Maybe<string>) => {
	const result = Schema.decodeUnknownEither(schema)(json(text));
	return isLeft(result) ? undefined : result.right;
};

const titled = (title: string, description: Maybe<string>): IndexQueryTitle =>
	isNone(description) ? { title } : { title, description };

/** lower-cased whitespace separated tokens of a search term */
export const indexQueryTerms = (term: string | undefined): string[] =>
	term?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];

/** reads sharing it see the same snapshot, even when head tables are rebuilt in between */
type Transaction = DatabaseTransaction<"index", "r">;

@Injectable()
export class ServiceIndexQuery {
	constructor(@Inject(DatabaseIndex) private readonly db: IDatabase<"index">) {}

	/** all definitions including their translations unless paged by `window` */
	private static readonly _definitions =
		(t: Transaction) =>
		async ({
			kind,
			trait,
			window,
		}: {
			kind?: EntityKind | undefined;
			trait?: string | undefined;
			window?: { offset: number; limit: number };
		}): Promise<IndexQueryDefinitions> => {
			const parameters = { kind: kind ?? null, trait: trait ?? null };

			const translations = new Map<
				string,
				Map<string, IndexQueryTranslation>
			>();
			for await (const row of t.run(
				getQueryTraitTranslations.bind.named(parameters),
			)) {
				const key = JSON.stringify([row.entity_kind, row.trait]);
				const translation: IndexQueryTranslation = {
					label: row.label,
					description: row.description,
					hint: row.hint ?? undefined,
					placeholder: row.placeholder ?? undefined,
					options: decoded(TranslationOptions, row.options),
				};
				const bucket = translations.get(key);
				if (typeof bucket === "undefined") {
					translations.set(key, new Map([[row.language, translation]]));
				} else {
					bucket.set(row.language, translation);
				}
			}

			const definitions = new Map<
				EntityKind,
				Map<string, IndexQueryDefinition>
			>();
			for await (const row of typeof window === "undefined"
				? t.run(getQueryTraitDefinitions.bind.named(parameters))
				: t.run(
						getQueryTraitDefinitionsPaged.bind.named({
							...parameters,
							...window,
						}),
					)) {
				const resource = isSome(row.resource_type)
					? { type: row.resource_type, id: row.resource_id ?? undefined }
					: null;
				if (
					!isEntityKind(row.entity_kind) ||
					!isTraitType(row.type) ||
					(isSome(resource) && !isResource(resource))
				) {
					continue;
				}

				const definition: IndexQueryDefinition = {
					kind: row.entity_kind,
					trait: row.trait,
					type: row.type,
					encoding: row.encoding as Encoding,
					multiple: row.multiple === 1,
					resource: isSome(resource) && isResource(resource) ? resource : null,
					unit: row.unit ?? undefined,
					pattern: decoded(Pattern, row.pattern),
					revision: row.history_hash,
					translations:
						translations.get(JSON.stringify([row.entity_kind, row.trait])) ??
						new Map(),
				};
				const bucket = definitions.get(row.entity_kind);
				if (typeof bucket === "undefined") {
					definitions.set(row.entity_kind, new Map([[row.trait, definition]]));
				} else {
					bucket.set(row.trait, definition);
				}
			}

			return definitions;
		};

	/** titles of resources outside the index, id → title, untitled ones left out */
	private static readonly _titles =
		(t: Transaction) =>
		async (
			resource: string,
			identifiers: Iterable<string>,
		): Promise<ReadonlyMap<string, IndexQueryTitle>> => {
			const file = FILES.get(resource);
			const titles = new Map<string, IndexQueryTitle>();
			if (typeof file !== "undefined") {
				for (const id of identifiers) {
					const known = file.byId.get(id);
					if (typeof known !== "undefined") {
						titles.set(id, titled(known.name, known.description ?? null));
					}
				}
			} else if (resource === "csa-vendor") {
				for await (const row of t.run(
					getQueryVendorTitles.bind.named({
						vids: JSON.stringify([...identifiers]),
					}),
				)) {
					titles.set(row.value, { title: row.title });
				}
			}

			return titles;
		};

	/** latest commit of history, ledger height of dcl tables and time devices were derived at, absent until applied / synced / derived */
	async version(): Promise<{
		history: Maybe<string>;
		dcl: Maybe<number>;
		derived: Maybe<number>;
	}> {
		const row = await this.db.run(getQueryVersion.bind.named({}));
		return {
			history: row?.history ?? null,
			dcl: row?.dcl ?? null,
			derived: row?.derived ?? null,
		};
	}

	/** definitions of a kind and trait, any when absent */
	async definitions({
		kind,
		trait,
	}: {
		kind?: EntityKind | undefined;
		trait?: string | undefined;
	} = {}): Promise<IndexQueryDefinitions> {
		return await this.db.begin("r", (t) =>
			ServiceIndexQuery._definitions(t)({ kind, trait }),
		);
	}

	/** page of definitions of a kind, ordered by trait */
	async definitionsPage(
		kind: EntityKind,
		window: { offset: number; limit: number },
	): Promise<{ items: IndexQueryDefinition[]; total: number }> {
		const [definitions, count] = await this.db.begin("r", async (t) => [
			await ServiceIndexQuery._definitions(t)({ kind, window }),
			await t.run(
				counted(getQueryTraitDefinitions).bind.named({
					kind,
					trait: null,
				}),
			),
		]);
		return {
			items: [...(definitions.get(kind)?.values() ?? [])],
			total: count?.count ?? 0,
		};
	}

	/** page of identifiers of served entities matching `query`, devices by their count in derived first, brands by the count of devices linking them, then by name */
	async entities(
		kind: EntityKind,
		{
			terms,
			filters,
			parent,
			offset,
			limit,
		}: IndexQuerySearch & {
			/** direct children of a category, top-level categories when empty */
			parent?: string | undefined;
			offset: number;
			limit: number;
		},
	): Promise<{ items: string[]; total: number }> {
		const parameters = {
			terms: JSON.stringify(terms),
			filters: JSON.stringify(filters),
		};
		const window = { ...parameters, offset, limit };

		// page and total of the same snapshot
		const [items, count] = await this.db.begin("r", async (t) => {
			switch (kind) {
				case "device":
					return [
						await Array.fromAsync(
							t.run(getQueryDevicesPaged.bind.named(window)),
						),
						await t.run(counted(getQueryDevices).bind.named(parameters)),
					] as const;
				case "brand":
					return [
						await Array.fromAsync(
							t.run(getQueryBrandsPaged.bind.named(window)),
						),
						await t.run(counted(getQueryBrands).bind.named(parameters)),
					] as const;
				case "category":
					return [
						await Array.fromAsync(
							t.run(
								getQueryCategoriesPaged.bind.named({
									...window,
									parent: parent ?? null,
								}),
							),
						),
						await t.run(
							counted(getQueryCategories).bind.named({
								...parameters,
								parent: parent ?? null,
							}),
						),
					] as const;
			}
		});

		return { items: items.map(({ id }) => id), total: count?.count ?? 0 };
	}

	/**
	 * per-trait value distribution of served entities matching `query`, traits none of them carry are left out
	 *
	 * options most counted first, then as listed by `options`
	 */
	async distribution(
		definitions: IndexQueryDefinitions,
		kind: EntityKind,
		{ terms, filters }: IndexQuerySearch,
	): Promise<Map<string, IndexQueryDistribution>> {
		const distributions = new Map<string, IndexQueryDistribution>();
		for await (const row of this.db.run(
			getQueryDistributionSorted.bind.named({
				kind,
				terms: JSON.stringify(terms),
				filters: JSON.stringify(filters),
				// of any parent
				parent: null,
			}),
		)) {
			switch (row.kind) {
				case "options": {
					const option = {
						value: indexQueryId(row.option ?? ""),
						count: row.count,
					};
					const present = distributions.get(row.trait);
					if (present?.kind === "options") {
						present.options.push(option);
					} else {
						distributions.set(row.trait, {
							kind: "options",
							options: [option],
						});
					}
					break;
				}
				case "bounds":
					if (isSome(row.min) && isSome(row.max)) {
						distributions.set(row.trait, {
							kind: "bounds",
							min: row.min,
							max: row.max,
							count: row.count,
						});
					}
					break;
				case "presence":
					distributions.set(row.trait, { kind: "presence", count: row.count });
					break;
			}
		}

		// options of resources shipped as data files arrive with ties in identifier order, as the database doesn't hold their names
		// re-ordered by the rank computed once at startup, so that ties are listed by name as `options` lists them
		// (ordering within the database would need it to know the file order)
		for (const [trait, distribution] of distributions) {
			const resource = definitions.get(kind)?.get(trait)?.resource;
			const file =
				resource?.type === "external" ? FILES.get(resource.id) : undefined;
			if (distribution.kind !== "options" || typeof file === "undefined") {
				continue;
			}

			const rank = (value: IndexQueryId) =>
				file.byId.get(String(value))?.rank ?? Number.POSITIVE_INFINITY;
			distribution.options.sort(
				(a, b) =>
					b.count - a.count ||
					rank(a.value) - rank(b.value) ||
					String(a.value).localeCompare(String(b.value)),
			);
		}

		return distributions;
	}

	/** page of options of a picker, its static options or the resources it picks from */
	async options(
		definition: IndexQueryDefinition,
		{
			terms,
			offset,
			limit,
		}: { terms: readonly string[]; offset: number; limit: number },
	): Promise<{ items: IndexQueryOption[]; total: number }> {
		const file =
			definition.resource?.type === "external"
				? FILES.get(definition.resource.id)
				: undefined;
		// listed as `GetQueryTraitOptionsPaged` would, by name
		if (typeof file !== "undefined") {
			const matched = file.sorted.filter(({ id, name }) => {
				const haystack = `${id}\n${name}`.toLowerCase();
				return terms.every((term) => haystack.includes(term));
			});
			return {
				items: matched
					.slice(offset, offset + limit)
					.map(({ id, name, description }) => ({
						value: id,
						translations: new Map([["en", titled(name, description ?? null)]]),
						count: null,
					})),
				total: matched.length,
			};
		}

		const parameters = {
			kind: definition.kind,
			trait: definition.trait,
			terms: JSON.stringify(terms),
		};

		// page and total of the same snapshot
		const [rows, count] = await this.db.begin("r", async (t) => [
			await Array.fromAsync(
				t.run(
					getQueryTraitOptionsPaged.bind.named({
						...parameters,
						offset,
						limit,
					}),
				),
			),
			await t.run(counted(getQueryTraitOptions).bind.named(parameters)),
		]);

		const items = new Map<
			IndexQueryId,
			{ translations: Map<string, IndexQueryTitle>; count: Maybe<number> }
		>();
		for (const row of rows) {
			const value = indexQueryId(row.value);
			let item = items.get(value);
			if (typeof item === "undefined") {
				item = { translations: new Map(), count: row.count };
				items.set(value, item);
			}
			if (isSome(row.language) && isSome(row.title)) {
				item.translations.set(row.language, titled(row.title, row.description));
			}
		}

		return {
			items: [...items].map(([value, { translations, count }]) => ({
				value,
				translations,
				count,
			})),
			total: count?.count ?? 0,
		};
	}

	/** served entities of a kind, along with those they link to, and titles of external resources they pick, within `window` */
	async page(
		definitions: IndexQueryDefinitions,
		kind: EntityKind,
		identifiers: readonly string[],
		window: IndexQueryWindow = {
			trait: null,
			offset: 0,
			limit: INDEX_QUERY_VALUES_SIZE,
		},
	): Promise<IndexQueryPage> {
		// entities and titles of what they pick of the same snapshot
		return await this.db.begin("r", async (t) => {
			const entities = new Map<
				EntityKind,
				Map<string, Map<string, Map<Maybe<string>, IndexQueryValue>>>
			>();
			// resource → ids picked
			const picked = new Map<string, Set<string>>();
			const requested = new Set(identifiers);

			for await (const row of t.run(
				getQueryEntityTraits.bind.named({
					kind,
					identifiers: JSON.stringify(identifiers),
					trait: window.trait,
					offset: window.offset,
					limit: window.limit,
					nested_limit: INDEX_QUERY_VALUES_SIZE,
				}),
			)) {
				const source = decoded(TraitValueSource, row.source);
				const value = json(row.value);
				if (
					!isEntityKind(row.entity_kind) ||
					typeof source === "undefined" ||
					typeof value === "undefined"
				) {
					continue;
				}

				let byId = entities.get(row.entity_kind);
				if (typeof byId === "undefined") {
					byId = new Map();
					entities.set(row.entity_kind, byId);
				}
				let byTrait = byId.get(row.id);
				if (typeof byTrait === "undefined") {
					byTrait = new Map();
					byId.set(row.id, byTrait);
				}
				const entry = { value, source, revision: row.history_hash };
				const values = byTrait.get(row.trait);
				if (typeof values === "undefined") {
					byTrait.set(row.trait, new Map([[row.language, entry]]));
				} else {
					values.set(row.language, entry);
				}

				const resource = definitions
					.get(row.entity_kind)
					?.get(row.trait)?.resource;
				// external resources titled within the window of those requested, linked ones within their first page as instances list them
				const isRequested = row.entity_kind === kind && requested.has(row.id);
				const slice = isRequested
					? isNone(window.trait) || window.trait === row.trait
						? { offset: window.offset, limit: window.limit }
						: null
					: { offset: 0, limit: INDEX_QUERY_VALUES_SIZE };
				if (resource?.type === "external" && isSome(slice)) {
					const ids = (
						Array.isArray(value)
							? value.slice(slice.offset, slice.offset + slice.limit)
							: [value]
					).map(String);
					const bucket = picked.get(resource.id);
					if (typeof bucket === "undefined") {
						picked.set(resource.id, new Set(ids));
					} else {
						for (const id of ids) {
							bucket.add(id);
						}
					}
				}
			}

			const titles = new Map<string, ReadonlyMap<string, IndexQueryTitle>>();
			for (const [resource, identifiers] of picked) {
				titles.set(
					resource,
					await ServiceIndexQuery._titles(t)(resource, identifiers),
				);
			}

			return { entities, titles };
		});
	}

	/** titles of resources outside the index, id → title, untitled ones left out */
	async titles(
		resource: string,
		identifiers: Iterable<string>,
	): Promise<ReadonlyMap<string, IndexQueryTitle>> {
		return await this.db.begin("r", (t) =>
			ServiceIndexQuery._titles(t)(resource, identifiers),
		);
	}

	/** definition of a trait as authored, along with the commit that last set it, `null` when not defined */
	async definitionAuthored({
		kind,
		trait,
	}: {
		kind: EntityKind;
		trait: string;
	}): Promise<Maybe<{ value: string; revision: string }>> {
		return await this.db.begin("r", async (t) => {
			const latest = await t.run(getHistoryLatest.bind.anonymous([]));
			if (isNone(latest)) {
				return null;
			}

			const row = await t.run(
				getQueryTraitDefinitionAt.bind.named({
					kind,
					trait,
					sequence: latest.sequence,
				}),
			);
			return isNone(row)
				? null
				: { value: row.value, revision: row.history_hash };
		});
	}

	/** definition (jsonc) and translations (decoded json) of a trait as authored, along with the commits that last set them, of the same snapshot */
	async traitAuthored({
		kind,
		trait,
	}: {
		kind: EntityKind;
		trait: string;
	}): Promise<{
		definition: Maybe<{ value: string; revision: string }>;
		translations: ReadonlyMap<string, { value: unknown; revision: string }>;
	}> {
		return await this.db.begin("r", async (t) => {
			const latest = await t.run(getHistoryLatest.bind.anonymous([]));
			const definition = isNone(latest)
				? null
				: await t.run(
						getQueryTraitDefinitionAt.bind.named({
							kind,
							trait,
							sequence: latest.sequence,
						}),
					);

			const translations = new Map<
				string,
				{ value: unknown; revision: string }
			>();
			for await (const row of t.run(
				getQueryTraitTranslationsAuthored.bind.named({ kind, trait }),
			)) {
				translations.set(row.language, {
					value: json(row.value),
					revision: row.history_hash,
				});
			}

			return {
				definition: isNone(definition)
					? null
					: { value: definition.value, revision: definition.history_hash },
				translations,
			};
		});
	}

	/** latest values (decoded json) of a trait across entities, per entity and language (`null` unless translated) */
	async traitValues({
		kind,
		trait,
	}: {
		kind: EntityKind;
		trait: string;
	}): Promise<
		{ id: string; language: Maybe<string>; value: unknown; source: unknown }[]
	> {
		const values = [];
		for await (const row of this.db.run(
			getQueryTraitValuesLatest.bind.named({ kind, trait }),
		)) {
			values.push({
				id: row.id,
				language: row.language,
				value: json(row.value),
				source: json(row.source),
			});
		}
		return values;
	}

	/** of links (uris) and ids of resources outside the index (resource → ids), those present */
	async references(
		links: Iterable<string>,
		external: ReadonlyMap<string, Iterable<string>>,
	): Promise<{
		links: ReadonlySet<string>;
		external: ReadonlyMap<string, ReadonlySet<string>>;
	}> {
		return await this.db.begin("r", async (t) => {
			const present = new Set<string>();
			for await (const row of t.run(
				getQueryReferences.bind.named({ uris: JSON.stringify([...links]) }),
			)) {
				present.add(row.uri);
			}

			const known = new Map<string, ReadonlySet<string>>();
			for (const [resource, identifiers] of external) {
				const file = FILES.get(resource);
				if (typeof file !== "undefined") {
					known.set(
						resource,
						new Set([...identifiers].filter((id) => file.byId.has(id))),
					);
				} else if (resource === "csa-vendor") {
					const vendors = new Set<string>();
					for await (const row of t.run(
						getQueryVendors.bind.named({
							vids: JSON.stringify([...identifiers]),
						}),
					)) {
						vendors.add(row.value);
					}
					known.set(resource, vendors);
				}
			}

			return { links: present, external: known };
		});
	}

	/** whether an entity is in the index */
	async entityExists({
		kind,
		id,
	}: {
		kind: EntityKind;
		id: string;
	}): Promise<boolean> {
		const uri = `entity:${kind}:${id}`;
		for await (const row of this.db.run(
			getQueryReferences.bind.named({ uris: JSON.stringify([uri]) }),
		)) {
			if (row.uri === uri) {
				return true;
			}
		}
		return false;
	}

	/**
	 * what entity checks of a validation draw on, of the same snapshot
	 *
	 * @param targets ids of entities of `kind` the entity would link through `trait`
	 */
	async entity({
		kind,
		id,
		trait,
		language,
		targets,
	}: {
		kind: EntityKind;
		id: string;
		trait: string;
		language: Maybe<string>;
		targets: readonly string[];
	}): Promise<{
		/** of the file as indexed, `value` being decoded json */
		current: Maybe<{ value: unknown; source: unknown; revision: string }>;
		/** targets whose links through `trait` lead back to the entity */
		cycles: ReadonlySet<string>;
	}> {
		return await this.db.begin("r", async (t) => {
			const row = await t.run(
				getQueryEntityTraitCurrent.bind.named({ kind, id, trait, language }),
			);

			const cycles = new Set<string>();
			if (targets.length > 0) {
				for await (const { target } of t.run(
					getQueryLinkCycle.bind.named({
						kind,
						id,
						trait,
						targets: JSON.stringify(targets),
					}),
				)) {
					cycles.add(target);
				}
			}

			return {
				current: isNone(row)
					? null
					: {
							value: json(row.value),
							source: json(row.source),
							revision: row.history_hash,
						},
				cycles,
			};
		});
	}
}
