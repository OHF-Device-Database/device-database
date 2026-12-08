import { floor, type Integer } from "../../../type/codec/integer";
import { isNone, isSome, type Maybe } from "../../../type/maybe";
import { type EntityKind, type LinkResource, linkUri } from "../locate";
import { INDEX_QUERY_VALUES_SIZE } from "./query.service";

import type { components } from "../../../schema";
import type { LaxOptionalProperty } from "../../schema";
import type {
	IndexQueryDefinition,
	IndexQueryDefinitions,
	IndexQueryPage,
	IndexQueryRef,
	IndexQueryValue,
	IndexQueryValues,
} from "./query.service";

/** api schemas, optional properties accepting `undefined` */
type S = {
	[Name in keyof components["schemas"]]: LaxOptionalProperty<
		components["schemas"][Name]
	>;
};

const PLURAL = {
	brand: "brands",
	category: "categories",
	device: "devices",
} as const satisfies Record<EntityKind, string>;

/** ids a picker value or link value holds */
const ids = (value: unknown): string[] =>
	(Array.isArray(value) ? value : [value]).map(String);

/** maps definitions and entities onto api responses, urls relative to `origin`, values / links of traits holding multiple paged by `window` */
export class IndexQueryRender {
	constructor(
		private readonly origin: string,
		private readonly definitions: IndexQueryDefinitions,
		private readonly page: IndexQueryPage = {
			entities: new Map(),
			titles: new Map(),
		},
		private readonly window: { page: Integer; size: Integer } = {
			page: floor(0),
			size: INDEX_QUERY_VALUES_SIZE,
		},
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

	private externalRef(resource: string, id: string): IndexQueryRef {
		const title = this.page.titles.get(resource)?.get(id);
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

	/** what a value of a picker picks, titled as its options are */
	picked(definition: IndexQueryDefinition, id: string): S["IndexResourceRef"] {
		const { resource } = definition;
		let ref: IndexQueryRef = { value: id, translations: new Map() };
		switch (resource?.type) {
			case "none":
				ref = {
					value: id,
					translations: new Map(
						[...definition.translations].flatMap(([language, { options }]) => {
							const title = options?.[id]?.title;
							const subtitle = options?.[id]?.subtitle;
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
				break;
			case "internal": {
				const [scheme, kind] = resource.id.split("-") as [string, EntityKind];
				const linked = scheme === "trait" ? this.definitionOf(kind, id) : null;
				ref =
					scheme === "trait"
						? isSome(linked)
							? this.traitRef(linked)
							: ref
						: this.entityRef(kind, id);
				break;
			}
			case "external":
				ref = this.externalRef(resource.id, id);
				break;
		}

		return this.option(definition, ref);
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

	/** values / links of a trait holding multiple within the window, along with their total and the page following */
	private windowed(
		{ kind, id }: { kind: EntityKind; id: string },
		trait: string,
		value: unknown,
	): { slice: unknown[]; total: number; next: string | undefined } {
		const all = Array.isArray(value) ? value : [value];
		const { page, size } = this.window;
		const offset = page * size;

		let next: string | undefined;
		if (offset + size < all.length) {
			const url = this.entityTraitUrl(kind, id, trait);
			url.searchParams.set("page", String(page + 1));
			url.searchParams.set("size", String(size));
			next = url.toString();
		}

		return { slice: all.slice(offset, offset + size), total: all.length, next };
	}

	/** titles keyed by language, `en` falling back to any other, or the value itself */
	private static translations({
		value,
		translations,
	}: IndexQueryRef): S["IndexResourceRefTranslations"] {
		const en = translations.get("en") ??
			[...translations.values()][0] ?? { title: value };
		return { ...Object.fromEntries(translations), en };
	}

	/** static option, or resource outside the index, by id */
	ref(ref: IndexQueryRef): S["IndexResourceRefValue"] {
		return {
			value: ref.value,
			translations: IndexQueryRender.translations(ref),
		};
	}

	/** entity or trait of an internal `resource`, by uri */
	link(resource: LinkResource, ref: IndexQueryRef): S["IndexResourceRefLink"] {
		return {
			link: linkUri(resource, ref.value),
			translations: IndexQueryRender.translations(ref),
		};
	}

	/** option of a picker, linked when picking from an internal resource */
	option(
		definition: IndexQueryDefinition,
		ref: IndexQueryRef,
	): S["IndexResourceRef"] {
		return definition.resource?.type === "internal"
			? this.link(definition.resource.id, ref)
			: this.ref(ref);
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

	/** what a link of an internal `resource` refers to, titled, `null` when absent */
	private linkedRef(resource: LinkResource, id: string): Maybe<IndexQueryRef> {
		const [scheme, kind] = resource.split("-") as [string, EntityKind];
		if (scheme === "trait") {
			const definition = this.definitionOf(kind, id);
			return isNone(definition) ? null : this.traitRef(definition);
		}
		return isNone(this.traitsOf(kind, id)) ? null : this.entityRef(kind, id);
	}

	/** value as embedded, links by uri along with titles, those of traits holding multiple by `links`, links to absent ones left out, external resources by id, `null` when linking nothing present */
	private plain(
		definition: IndexQueryDefinition,
		{ value, source, revision }: IndexQueryValue,
	): Maybe<S["IndexTraitValueEmbedded"]> {
		const { resource, multiple } = definition;
		if (resource?.type === "internal") {
			const links = ids(value).flatMap((id) => {
				const ref = this.linkedRef(resource.id, id);
				return isNone(ref) ? [] : [this.link(resource.id, ref)];
			});
			const [first] = links;
			if (typeof first === "undefined") {
				return null;
			}

			return multiple
				? { links, source, revision }
				: { ...first, source, revision };
		}

		return {
			value: (resource?.type === "external"
				? multiple
					? ids(value)
					: String(value)
				: value) as S["IndexValuePlain"],
			source,
			revision,
		};
	}

	private embeddedTraits(
		kind: EntityKind,
		id: string,
	): Record<string, S["IndexTraitEmbedded"]> {
		const traits: Record<string, S["IndexTraitEmbedded"]> = {};
		for (const [trait, values] of this.traitsOf(kind, id) ?? []) {
			const definition = this.definitionOf(kind, trait);
			if (isNone(definition)) {
				continue;
			}

			if (definition.encoding === "multilingual-value") {
				traits[trait] = {
					translations: Object.fromEntries(
						[...values].flatMap(([language, value]) => {
							const embedded = isNone(language)
								? null
								: this.plain(definition, value);
							return isNone(embedded) ? [] : [[language, embedded]];
						}),
					),
				};
				continue;
			}

			const single = values.get(null);
			const embedded =
				typeof single === "undefined" ? null : this.plain(definition, single);
			if (isSome(embedded)) {
				traits[trait] = embedded;
			}
		}

		return traits;
	}

	/** entity as linked to, `null` when absent, or a device lacking a name or brand */
	private embedded(
		kind: EntityKind,
		id: string,
	): Maybe<S["IndexEntityEmbedded"]> {
		if (isNone(this.traitsOf(kind, id))) {
			return null;
		}

		const snippet = this.snippet(kind, id);
		const traits = this.embeddedTraits(kind, id);
		switch (kind) {
			case "brand":
				return { ...snippet, kind: "entity-brand", traits };
			case "category":
				return { ...snippet, kind: "entity-category", traits };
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
					...snippet,
					kind: "entity-device",
					traits: { ...traits, "v1-name": name, "v1-brand": brand },
				};
			}
		}
	}

	/** trait as linked to, `null` when undefined */
	private linkedTrait(
		resource: LinkResource,
		kind: EntityKind,
		trait: string,
	): Maybe<S["IndexTraitDefinitionEmbedded"]> {
		if (isNone(this.definitionOf(kind, trait))) {
			return null;
		}

		return {
			id: trait,
			url: this.traitUrl(kind, trait).toString(),
			kind: resource as S["IndexTraitDefinitionEmbedded"]["kind"],
		};
	}

	/** value of a trait of `at`, links to entities embedded, links to traits referred to, links to absent ones left out, values / links of traits holding multiple within the window */
	private value(
		definition: IndexQueryDefinition,
		{ value, source, revision }: IndexQueryValue,
		at: { kind: EntityKind; id: string },
	): Maybe<S["IndexTraitValue"]> {
		const { resource, multiple } = definition;
		switch (resource?.type) {
			case "external": {
				if (!multiple) {
					return {
						type: "external",
						value: this.ref(this.externalRef(resource.id, String(value))),
						source,
						revision,
					};
				}

				const { slice, total, next } = this.windowed(
					at,
					definition.trait,
					value,
				);
				return {
					type: "external",
					value: {
						items: slice.map((id) =>
							this.ref(this.externalRef(resource.id, String(id))),
						),
						total,
						next,
					},
					source,
					revision,
				};
			}
			case "internal": {
				const [scheme, kind] = resource.id.split("-") as [string, EntityKind];
				const trait = (id: unknown) =>
					this.linkedTrait(resource.id, kind, String(id));
				const entity = (id: unknown) => this.embedded(kind, String(id));
				if (!multiple) {
					const linked = scheme === "trait" ? trait(value) : entity(value);
					return isNone(linked)
						? null
						: { type: "internal", value: linked, source, revision };
				}

				const { slice, total, next } = this.windowed(
					at,
					definition.trait,
					value,
				);
				const linked =
					scheme === "trait"
						? { items: slice.flatMap((id) => trait(id) ?? []), total, next }
						: { items: slice.flatMap((id) => entity(id) ?? []), total, next };
				// left out when it links to nothing present, unless paged past its start
				if (linked.items.length === 0 && this.window.page === 0) {
					return null;
				}

				return { type: "internal", value: linked, source, revision };
			}
			default: {
				if (!multiple) {
					return {
						type: "plain",
						value: value as S["IndexValuePlain"],
						source,
						revision,
					};
				}

				const { slice, total, next } = this.windowed(
					at,
					definition.trait,
					value,
				);
				return {
					type: "plain",
					value: { items: slice.map(String), total, next },
					source,
					revision,
				};
			}
		}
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
