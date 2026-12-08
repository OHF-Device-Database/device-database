import { Inject, Injectable } from "@nestjs/common";
import { Schema } from "effect";
import { isLeft } from "effect/Either";

import haCategories from "../../../data/ha-categories.json" with {
	type: "json",
};
import matterDeviceTypes from "../../../data/matter-device-types.json" with {
	type: "json",
};
import { counted } from "../../../service/database";
import {
	getQueryBrands,
	getQueryBrandsPaged,
	getQueryCategories,
	getQueryCategoriesPaged,
	getQueryDevices,
	getQueryDevicesPaged,
	getQueryDimensions,
	getQueryEntityTraits,
	getQueryTraitDefinitions,
	getQueryTraitDefinitionsPaged,
	getQueryTraitOptions,
	getQueryTraitOptionsPaged,
	getQueryTraitTranslations,
	getQueryVendorTitles,
} from "../../../service/database/query/index/query-get";
import { floor } from "../../../type/codec/integer";
import { isNone, isSome, type Maybe } from "../../../type/maybe";
import { unroll } from "../../../utility/iterable";
import { DatabaseIndex } from "../../database/database.module";
import {
	type Encoding,
	TraitDefinitionResource,
	TraitValueSource,
} from "../index.service";
import { EntityKind } from "../locate";

import type { IDatabase } from "../../../service/database";
import type { IndexQueryTraitFilter, IndexQueryTraitType } from "./filter";

export type IndexQueryTranslation = {
	label: string;
	placeholder: string | undefined;
	description: string;
	options:
		| Readonly<
				Record<
					string,
					{ title?: string | undefined; subtitle?: string | undefined }
				>
		  >
		| undefined;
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
export type IndexQueryRef = {
	value: string;
	translations: ReadonlyMap<string, IndexQueryTitle>;
};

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

/** value distribution of a trait, see `GetQueryDimensions`, options most counted first */
export type IndexQueryDimension =
	| { kind: "options"; options: { value: string; count: number }[] }
	| { kind: "bounds"; min: number; max: number; count: number }
	| { kind: "presence"; count: number };

const TraitType = Schema.Literal("number", "range", "text", "toggle", "picker");
const isTraitType = Schema.is(TraitType);
const isEntityKind = Schema.is(EntityKind);
const isResource = Schema.is(TraitDefinitionResource);

const TranslationOptions = Schema.Record({
	key: Schema.String,
	value: Schema.Struct({
		title: Schema.optional(Schema.String),
		subtitle: Schema.optional(Schema.String),
	}),
});

const Pattern = Schema.Record({ key: Schema.String, value: Schema.Unknown });

/** resources outside the index shipped as data files rather than stored in it, resource → id → `{ name, description }` */
const FILES: Readonly<
	Record<
		string,
		Readonly<Record<string, { name: string; description?: string }>>
	>
> = {
	"category-ha": haCategories,
	"matter-device-type": matterDeviceTypes,
};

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

@Injectable()
export class ServiceIndexQuery {
	constructor(@Inject(DatabaseIndex) private readonly db: IDatabase<"index">) {}

	/** definitions of a kind and trait, any when absent */
	async definitions({
		kind,
		trait,
	}: {
		kind?: EntityKind | undefined;
		trait?: string | undefined;
	} = {}): Promise<IndexQueryDefinitions> {
		return await this.load({ kind, trait });
	}

	/** page of definitions of a kind (any when absent), ordered by kind and trait */
	async definitionsPage(
		kind: EntityKind | undefined,
		window: { offset: number; limit: number },
	): Promise<{ items: IndexQueryDefinition[]; total: number }> {
		// independent reads, served by separate workers
		const [definitions, count] = await Promise.all([
			this.load({ kind, window }),
			this.db.run(
				counted(getQueryTraitDefinitions).bind.named({
					kind: kind ?? null,
					trait: null,
				}),
			),
		]);
		return {
			items: [...definitions.values()].flatMap((byTrait) => [
				...byTrait.values(),
			]),
			total: count?.count ?? 0,
		};
	}

	/** all definitions unless paged by `window` */
	private async load({
		kind,
		trait,
		window,
	}: {
		kind?: EntityKind | undefined;
		trait?: string | undefined;
		window?: { offset: number; limit: number };
	}): Promise<IndexQueryDefinitions> {
		const parameters = { kind: kind ?? null, trait: trait ?? null };

		const translations = new Map<string, Map<string, IndexQueryTranslation>>();
		for await (const row of this.db.run(
			getQueryTraitTranslations.bind.named(parameters),
		)) {
			const key = JSON.stringify([row.entity_kind, row.trait]);
			const translation: IndexQueryTranslation = {
				label: row.label,
				placeholder: row.placeholder ?? undefined,
				description: row.description,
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
			? this.db.run(getQueryTraitDefinitions.bind.named(parameters))
			: this.db.run(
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
	}

	/** page of identifiers of served entities matching `query`, brands and devices by their count in derived first, then by name */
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

		// independent reads, served by separate workers
		const [items, count] = await (() => {
			switch (kind) {
				case "device":
					return Promise.all([
						unroll(this.db.run(getQueryDevicesPaged.bind.named(window))),
						this.db.run(counted(getQueryDevices).bind.named(parameters)),
					]);
				case "brand":
					return Promise.all([
						unroll(this.db.run(getQueryBrandsPaged.bind.named(window))),
						this.db.run(counted(getQueryBrands).bind.named(parameters)),
					]);
				case "category":
					return Promise.all([
						unroll(
							this.db.run(
								getQueryCategoriesPaged.bind.named({
									...window,
									parent: parent ?? null,
								}),
							),
						),
						this.db.run(
							counted(getQueryCategories).bind.named({
								...parameters,
								parent: parent ?? null,
							}),
						),
					]);
			}
		})();

		return { items: items.map(({ id }) => id), total: count?.count ?? 0 };
	}

	/** per-trait value distribution of served entities matching `query`, traits none of them carry are left out */
	async dimensions(
		kind: EntityKind,
		{ terms, filters }: IndexQuerySearch,
	): Promise<Map<string, IndexQueryDimension>> {
		const dimensions = new Map<string, IndexQueryDimension>();
		for await (const row of this.db.run(
			getQueryDimensions.bind.named({
				kind,
				terms: JSON.stringify(terms),
				filters: JSON.stringify(filters),
				// of any parent
				parent: null,
			}),
		)) {
			switch (row.kind) {
				case "options": {
					const option = { value: row.option ?? "", count: row.count };
					const present = dimensions.get(row.trait);
					if (present?.kind === "options") {
						present.options.push(option);
					} else {
						dimensions.set(row.trait, { kind: "options", options: [option] });
					}
					break;
				}
				case "bounds":
					if (isSome(row.min) && isSome(row.max)) {
						dimensions.set(row.trait, {
							kind: "bounds",
							min: row.min,
							max: row.max,
							count: row.count,
						});
					}
					break;
				case "presence":
					dimensions.set(row.trait, { kind: "presence", count: row.count });
					break;
			}
		}

		return dimensions;
	}

	/** page of options of a picker, its static options or the resources it picks from */
	async options(
		definition: IndexQueryDefinition,
		{
			terms,
			offset,
			limit,
		}: { terms: readonly string[]; offset: number; limit: number },
	): Promise<{ items: IndexQueryRef[]; total: number }> {
		const file =
			definition.resource?.type === "external"
				? FILES[definition.resource.id]
				: undefined;
		// listed as `GetQueryTraitOptionsPaged` would, by name
		if (typeof file !== "undefined") {
			const matched = Object.entries(file)
				.filter(([value, { name }]) => {
					const haystack = `${value}\n${name}`.toLowerCase();
					return terms.every((term) => haystack.includes(term));
				})
				.toSorted(
					([a, { name: x }], [b, { name: y }]) =>
						x.toLowerCase().localeCompare(y.toLowerCase()) ||
						a.localeCompare(b),
				);
			return {
				items: matched
					.slice(offset, offset + limit)
					.map(([value, { name, description }]) => ({
						value,
						translations: new Map([["en", titled(name, description ?? null)]]),
					})),
				total: matched.length,
			};
		}

		const parameters = {
			kind: definition.kind,
			trait: definition.trait,
			terms: JSON.stringify(terms),
		};

		// independent reads, served by separate workers
		const [rows, count] = await Promise.all([
			unroll(
				this.db.run(
					getQueryTraitOptionsPaged.bind.named({
						...parameters,
						offset,
						limit,
					}),
				),
			),
			this.db.run(counted(getQueryTraitOptions).bind.named(parameters)),
		]);

		const items = new Map<string, Map<string, IndexQueryTitle>>();
		for (const row of rows) {
			let translations = items.get(row.value);
			if (typeof translations === "undefined") {
				translations = new Map();
				items.set(row.value, translations);
			}
			if (isSome(row.language) && isSome(row.title)) {
				translations.set(row.language, titled(row.title, row.description));
			}
		}

		return {
			items: [...items].map(([value, translations]) => ({
				value,
				translations,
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
		const entities = new Map<
			EntityKind,
			Map<string, Map<string, Map<Maybe<string>, IndexQueryValue>>>
		>();
		// resource → ids picked
		const picked = new Map<string, Set<string>>();
		const requested = new Set(identifiers);

		for await (const row of this.db.run(
			getQueryEntityTraits.bind.named({
				kind,
				identifiers: JSON.stringify(identifiers),
				trait: window.trait,
				offset: window.offset,
				limit: window.limit,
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
			// embedded entities refer to external resources by id, those requested are titled within the window
			if (
				resource?.type === "external" &&
				row.entity_kind === kind &&
				requested.has(row.id) &&
				(isNone(window.trait) || window.trait === row.trait)
			) {
				const ids = (
					Array.isArray(value)
						? value.slice(window.offset, window.offset + window.limit)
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
			titles.set(resource, await this.titles(resource, identifiers));
		}

		return { entities, titles };
	}

	/** titles of resources outside the index, id → title, untitled ones left out */
	async titles(
		resource: string,
		identifiers: Iterable<string>,
	): Promise<ReadonlyMap<string, IndexQueryTitle>> {
		const file = FILES[resource];
		const titles = new Map<string, IndexQueryTitle>();
		if (typeof file !== "undefined") {
			for (const id of identifiers) {
				const known = file[id];
				if (typeof known !== "undefined") {
					titles.set(id, titled(known.name, known.description ?? null));
				}
			}
		} else if (resource === "csa-vendor") {
			for await (const row of this.db.run(
				getQueryVendorTitles.bind.named({
					vids: JSON.stringify([...identifiers]),
				}),
			)) {
				titles.set(row.value, { title: row.title });
			}
		}

		return titles;
	}
}
