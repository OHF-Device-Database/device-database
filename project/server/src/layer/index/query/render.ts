import { floor, type Integer } from "../../../type/codec/integer.ts";
import { isNone, isSome, type Maybe } from "../../../type/maybe.ts";
import { type EntityKind, type LinkResource, linkUri } from "../locate.ts";
import {
	INDEX_QUERY_VALUES_SIZE,
	type IndexQueryId,
	indexQueryId,
} from "./query.service.ts";

import type { components } from "../../../schema.ts";
import type { LaxOptionalProperty } from "../../schema.ts";
import type {
	IndexQueryDefinition,
	IndexQueryDefinitions,
	IndexQueryOption,
	IndexQueryPage,
	IndexQueryRef,
	IndexQueryValue,
	IndexQueryValues,
} from "./query.service.ts";

/** api schemas, optional properties accepting `undefined` */
type S = {
	[Name in keyof components["schemas"]]: LaxOptionalProperty<
		components["schemas"][Name]
	>;
};

type Window = { page: Integer; size: Integer };

const PLURAL = {
	brand: "brands",
	category: "categories",
	device: "devices",
} as const satisfies Record<EntityKind, string>;

/** values of traits holding multiple served at once, as within instances */
const FIRST: Window = { page: floor(0), size: INDEX_QUERY_VALUES_SIZE };

/** values a trait holds, a single one as the only one */
const all = (value: unknown): unknown[] =>
	Array.isArray(value) ? value : [value];

/** maps definitions and entities onto api responses, urls relative to `origin`, values / links of traits holding multiple paged by `window` */
export class IndexQueryRender {
	constructor(
		private readonly origin: string,
		private readonly definitions: IndexQueryDefinitions,
		private readonly page: IndexQueryPage = {
			entities: new Map(),
			titles: new Map(),
		},
		private readonly window: Window = FIRST,
	) {}

	private definitionOf(
		kind: EntityKind,
		trait: string,
	): Maybe<IndexQueryDefinition> {
		return this.definitions.get(kind)?.get(trait) ?? null;
	}

	private traitsOf(
		kind: EntityKind,
		id: string,
	): Maybe<ReadonlyMap<string, IndexQueryValues>> {
		return this.page.entities.get(kind)?.get(id) ?? null;
	}

	/** what an entity is titled by, its `v1-name`, untranslated names counting as `en` */
	private entityRef(kind: EntityKind, id: string): IndexQueryRef {
		return {
			value: id,
			translations: new Map(
				[...(this.traitsOf(kind, id)?.get("v1-name") ?? [])].flatMap(
					([language, { value }]) =>
						typeof value === "string"
							? [[language ?? "en", { title: value }] as const]
							: [],
				),
			),
		};
	}

	private externalRef(resource: string, id: IndexQueryId): IndexQueryRef {
		const title = this.page.titles.get(resource)?.get(String(id));
		return {
			value: id,
			translations: new Map(
				typeof title === "undefined" ? [] : [["en", title]],
			),
		};
	}

	/** what a trait is titled by, its labels */
	private traitRef(definition: IndexQueryDefinition): IndexQueryRef {
		return {
			value: definition.trait,
			translations: new Map(
				[...definition.translations].map(
					([language, { label, description }]) => [
						language,
						description === ""
							? { title: label }
							: { title: label, description },
					],
				),
			),
		};
	}

	/** static option of a picker, titled by translations of its trait */
	private optionRef(
		definition: IndexQueryDefinition,
		id: IndexQueryId,
	): IndexQueryRef {
		return {
			value: id,
			translations: new Map(
				[...definition.translations].flatMap(([language, { options }]) => {
					const title = options?.[String(id)]?.title;
					const subtitle = options?.[String(id)]?.subtitle;
					return typeof title === "undefined"
						? []
						: [
								[
									language,
									typeof subtitle === "undefined"
										? { title }
										: { title, description: subtitle },
								] as const,
							];
				}),
			),
		};
	}

	/** what a value of a picker picks, titled as its options are */
	private pickedRef(
		definition: IndexQueryDefinition,
		id: IndexQueryId,
	): IndexQueryRef {
		const { resource } = definition;
		switch (resource?.type) {
			case "none":
				return this.optionRef(definition, id);
			case "internal": {
				const [scheme, kind] = resource.id.split("-") as [string, EntityKind];
				const linked =
					scheme === "trait" ? this.definitionOf(kind, String(id)) : null;
				return scheme === "trait"
					? isSome(linked)
						? this.traitRef(linked)
						: { value: id, translations: new Map() }
					: this.entityRef(kind, String(id));
			}
			case "external":
				return this.externalRef(resource.id, id);
			default:
				return { value: id, translations: new Map() };
		}
	}

	/** what a value of a picker picks, referred to when picking from the index, otherwise by id */
	picked(
		definition: IndexQueryDefinition,
		id: IndexQueryId,
	): S["IndexReference"] | S["IndexIdentifier"] {
		// values aren't counted
		return this.option(definition, {
			...this.pickedRef(definition, id),
			count: null,
		});
	}

	traitUrl(kind: EntityKind, trait: string): URL {
		return new URL(`/api/unstable/index/traits/${kind}/${trait}`, this.origin);
	}

	optionsUrl(kind: EntityKind, trait: string): URL {
		return new URL(
			`/api/unstable/index/traits/${kind}/${trait}/options`,
			this.origin,
		);
	}

	entityUrl(kind: EntityKind, id: string): URL {
		return new URL(
			`/api/unstable/index/entities/${PLURAL[kind]}/${id}`,
			this.origin,
		);
	}

	entityTraitUrl(kind: EntityKind, id: string, trait: string): URL {
		return new URL(
			`/api/unstable/index/entities/${PLURAL[kind]}/${id}/traits/${trait}/value`,
			this.origin,
		);
	}

	/** values / links of a trait of `at` holding multiple within `window`, along with their total and the page following */
	private windowed(
		{ kind, id }: { kind: EntityKind; id: string },
		trait: string,
		value: unknown,
		{ page, size }: Window,
	): { slice: unknown[]; total: number; next: string | undefined } {
		const values = all(value);
		const offset = page * size;

		let next: string | undefined;
		if (offset + size < values.length) {
			const url = this.entityTraitUrl(kind, id, trait);
			url.searchParams.set("page", String(page + 1));
			url.searchParams.set("size", String(size));
			next = url.toString();
		}

		return {
			slice: values.slice(offset, offset + size),
			total: values.length,
			next,
		};
	}

	/** titles keyed by language, `en` falling back to any other, or the value itself */
	private static label({
		value,
		translations,
	}: IndexQueryRef): S["IndexLabel"] {
		const en = translations.get("en") ??
			[...translations.values()][0] ?? { title: String(value) };
		return { ...Object.fromEntries(translations), en };
	}

	/** static option, or resource outside the index, by id */
	identifier(ref: IndexQueryRef): S["IndexIdentifier"] {
		return { value: ref.value, label: IndexQueryRender.label(ref) };
	}

	/** entity or trait of an internal `resource` */
	reference(resource: LinkResource, ref: IndexQueryRef): S["IndexReference"] {
		const [scheme, kind] = resource.split("-") as [string, EntityKind];
		const id = String(ref.value);
		return {
			kind: resource,
			id,
			uri: linkUri(resource, id),
			url: (scheme === "trait"
				? this.traitUrl(kind, id)
				: this.entityUrl(kind, id)
			).toString(),
			label: IndexQueryRender.label(ref),
		};
	}

	/** option of a picker, referred to when picking from the index, otherwise by id, along with its count when counted */
	option(
		definition: IndexQueryDefinition,
		option: IndexQueryOption,
	): S["IndexTraitOption"] {
		const ref =
			definition.resource?.type === "internal"
				? this.reference(definition.resource.id, option)
				: this.identifier(option);
		return isNone(option.count) ? ref : { ...ref, count: option.count };
	}

	definition(
		definition: IndexQueryDefinition,
		options?: S["IndexTraitDefinition"]["options"],
	): S["IndexTraitDefinition"] {
		const translations = Object.fromEntries(
			[...definition.translations].map(([language, translation]) => [
				language,
				{
					label: translation.label,
					placeholder: translation.placeholder,
					description: translation.description,
					options: translation.options,
				},
			]),
		);
		return {
			id: definition.trait,
			url: this.traitUrl(definition.kind, definition.trait).toString(),
			entity: definition.kind,
			type: definition.type,
			unit: definition.unit,
			pattern: definition.pattern,
			options,
			translations: {
				...translations,
				// untranslated traits labeled by id
				en: translations.en ?? {
					label: definition.trait,
					description: "",
				},
			},
			revision: definition.revision,
		};
	}

	private snippet(kind: EntityKind, id: string): S["SnippetRef"] {
		return { id, url: this.entityUrl(kind, id).toString() };
	}

	/** what a link of an internal `resource` refers to, `null` when absent */
	private linked(
		resource: LinkResource,
		id: string,
	): Maybe<S["IndexReference"]> {
		const [scheme, kind] = resource.split("-") as [string, EntityKind];
		if (scheme === "trait") {
			const definition = this.definitionOf(kind, id);
			return isNone(definition)
				? null
				: this.reference(resource, this.traitRef(definition));
		}
		return isNone(this.traitsOf(kind, id))
			? null
			: this.reference(resource, this.entityRef(kind, id));
	}

	/**
	 * value of a trait of an instance `at`, links referred to rather than instanced, links to absent ones left out, `null` when linking nothing present
	 *
	 * the first page of values / links of traits holding multiple, further pages served as at the top level
	 */
	private nested(
		definition: IndexQueryDefinition,
		{ value, source, revision }: IndexQueryValue,
		at: { kind: EntityKind; id: string },
	): Maybe<S["IndexTraitValueNested"]> {
		const { resource, multiple } = definition;
		if (resource?.type === "internal") {
			const reference = (id: unknown) => this.linked(resource.id, String(id));
			if (!multiple) {
				const linked = reference(value);
				return isNone(linked)
					? null
					: { type: "reference", value: linked, source, revision };
			}

			const { slice, total, next } = this.windowed(
				at,
				definition.trait,
				value,
				FIRST,
			);
			const items = slice.flatMap((id) => reference(id) ?? []);
			if (items.length === 0) {
				return null;
			}

			return {
				type: "array",
				value: { kind: "references", items, total, next },
				source,
				revision,
			};
		}

		return this.scalarOrIdentifiers(definition, value, at, FIRST, {
			source,
			revision,
		});
	}

	/** values of traits other than links, those of pickers by id along with their label */
	private scalarOrIdentifiers(
		definition: IndexQueryDefinition,
		value: unknown,
		at: { kind: EntityKind; id: string },
		window: Window,
		{ source, revision }: Pick<IndexQueryValue, "source" | "revision">,
	):
		| S["IndexTraitValueScalar"]
		| (S["IndexTraitValueBase"] & {
				type: "array";
				value: S["IndexTraitValuesIdentifiers"];
		  }) {
		const { resource, multiple } = definition;
		const identifier = (id: unknown) =>
			this.identifier(this.pickedRef(definition, indexQueryId(id)));

		if (!multiple) {
			return {
				type: "scalar",
				value: isNone(resource)
					? (value as S["IndexValueScalar"])
					: identifier(value),
				source,
				revision,
			};
		}

		const { slice, total, next } = this.windowed(
			at,
			definition.trait,
			value,
			window,
		);
		return {
			type: "array",
			value: { kind: "identifiers", items: slice.map(identifier), total, next },
			source,
			revision,
		};
	}

	private nestedTraits(
		kind: EntityKind,
		id: string,
	): Record<string, S["IndexTraitNested"]> {
		const traits: Record<string, S["IndexTraitNested"]> = {};
		for (const [trait, values] of this.traitsOf(kind, id) ?? []) {
			const definition = this.definitionOf(kind, trait);
			if (isNone(definition)) {
				continue;
			}

			if (definition.encoding === "multilingual-value") {
				traits[trait] = {
					translations: Object.fromEntries(
						[...values].flatMap(([language, value]) => {
							const nested = isNone(language)
								? null
								: this.nested(definition, value, { kind, id });
							return isNone(nested) ? [] : [[language, nested]];
						}),
					),
				};
				continue;
			}

			const single = values.get(null);
			const nested =
				typeof single === "undefined"
					? null
					: this.nested(definition, single, { kind, id });
			if (isSome(nested)) {
				traits[trait] = nested;
			}
		}

		return traits;
	}

	/** entity as linked to, its reference along with its traits, `null` when absent, or a device lacking a name or brand */
	private instance(
		kind: EntityKind,
		id: string,
	): Maybe<S["IndexEntityInstance"]> {
		if (isNone(this.traitsOf(kind, id))) {
			return null;
		}

		const traits = this.nestedTraits(kind, id);
		switch (kind) {
			case "brand":
				return {
					...this.reference("entity-brand", this.entityRef(kind, id)),
					kind: "entity-brand",
					traits,
				};
			case "category":
				return {
					...this.reference("entity-category", this.entityRef(kind, id)),
					kind: "entity-category",
					traits,
				};
			case "device": {
				const name = traits["v1-name"];
				const brand = traits["v1-brand"];
				if (
					typeof name === "undefined" ||
					"translations" in name ||
					typeof brand === "undefined" ||
					"translations" in brand
				) {
					return null;
				}
				return {
					...this.reference("entity-device", this.entityRef(kind, id)),
					kind: "entity-device",
					traits: { ...traits, "v1-name": name, "v1-brand": brand },
				};
			}
		}
	}

	/** trait as linked to, its reference, `null` when undefined */
	private traitInstance(
		resource: LinkResource,
		kind: EntityKind,
		trait: string,
	): Maybe<S["IndexTraitInstance"]> {
		const definition = this.definitionOf(kind, trait);
		return isNone(definition)
			? null
			: (this.reference(
					resource,
					this.traitRef(definition),
				) as S["IndexTraitInstance"]);
	}

	/** value of a trait of `at`, links to entities / traits as instances, links to absent ones left out, values / links of traits holding multiple within the window */
	private value(
		definition: IndexQueryDefinition,
		{ value, source, revision }: IndexQueryValue,
		at: { kind: EntityKind; id: string },
	): Maybe<S["IndexTraitValue"]> {
		const { resource, multiple } = definition;
		if (resource?.type !== "internal") {
			return this.scalarOrIdentifiers(definition, value, at, this.window, {
				source,
				revision,
			});
		}

		const [scheme, kind] = resource.id.split("-") as [string, EntityKind];
		const instance = (id: unknown): Maybe<S["IndexInstance"]> =>
			scheme === "trait"
				? this.traitInstance(resource.id, kind, String(id))
				: this.instance(kind, String(id));
		if (!multiple) {
			const linked = instance(value);
			return isNone(linked)
				? null
				: { type: "instance", value: linked, source, revision };
		}

		const { slice, total, next } = this.windowed(
			at,
			definition.trait,
			value,
			this.window,
		);
		const items = slice.flatMap((id) => instance(id) ?? []);
		// left out when it links to nothing present, unless paged past its start
		if (items.length === 0 && this.window.page === 0) {
			return null;
		}

		return {
			type: "array",
			value: { kind: "instances", items, total, next },
			source,
			revision,
		};
	}

	private trait(
		definition: IndexQueryDefinition,
		values: IndexQueryValues,
		at: { kind: EntityKind; id: string },
	): Maybe<S["IndexTrait"]> {
		if (definition.encoding !== "multilingual-value") {
			const single = values.get(null);
			return typeof single === "undefined"
				? null
				: this.value(definition, single, at);
		}

		const translations: Record<string, S["IndexTraitValue"]> = {};
		for (const [language, value] of values) {
			const rendered = isNone(language)
				? null
				: this.value(definition, value, at);
			if (isSome(rendered) && isSome(language)) {
				translations[language] = rendered;
			}
		}
		return { translations };
	}

	private traits(
		kind: EntityKind,
		id: string,
	): Record<string, S["IndexTrait"]> {
		const traits: Record<string, S["IndexTrait"]> = {};
		for (const [trait, values] of this.traitsOf(kind, id) ?? []) {
			const definition = this.definitionOf(kind, trait);
			const rendered = isNone(definition)
				? null
				: this.trait(definition, values, { kind, id });
			if (isSome(rendered)) {
				traits[trait] = rendered;
			}
		}

		return traits;
	}

	/** trait of a served entity, `null` when absent, or the trait isn't set */
	entityTrait(
		kind: EntityKind,
		id: string,
		trait: string,
	): Maybe<S["IndexTrait"]> {
		const values = this.traitsOf(kind, id)?.get(trait);
		const definition = this.definitionOf(kind, trait);
		return typeof values === "undefined" || isNone(definition)
			? null
			: this.trait(definition, values, { kind, id });
	}

	/** `null` when absent, or lacking a name or brand */
	device(id: string): Maybe<S["IndexEntityDevice"]> {
		if (isNone(this.traitsOf("device", id))) {
			return null;
		}

		const traits = this.traits("device", id);
		const name = traits["v1-name"];
		const brand = traits["v1-brand"];
		if (
			typeof name === "undefined" ||
			"translations" in name ||
			typeof brand === "undefined" ||
			"translations" in brand
		) {
			return null;
		}

		return {
			...this.snippet("device", id),
			kind: "entity-device",
			traits: { ...traits, "v1-name": name, "v1-brand": brand },
		};
	}

	brand(id: string): Maybe<S["IndexEntityBrand"]> {
		return isSome(this.traitsOf("brand", id))
			? {
					...this.snippet("brand", id),
					kind: "entity-brand",
					traits: this.traits("brand", id),
				}
			: null;
	}

	category(id: string): Maybe<S["IndexEntityCategory"]> {
		return isSome(this.traitsOf("category", id))
			? {
					...this.snippet("category", id),
					kind: "entity-category",
					traits: this.traits("category", id),
				}
			: null;
	}
}
