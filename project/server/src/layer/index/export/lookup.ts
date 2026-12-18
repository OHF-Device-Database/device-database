import { Schema } from "effect";
import { isLeft } from "effect/Either";

import { logger as parentLogger } from "../../../logger.ts";
import { isNone, isSome, type Maybe } from "../../../type/maybe.ts";
import { TraitValueSource } from "../index.service.ts";
import {
	type EntityKind,
	isLanguage,
	type LinkScheme,
	type LinkUri,
	linkId,
	linkUriOf,
	locate,
	traitOf,
} from "../locate.ts";

import type { IndexExportNode, ReadonlyIndexExportTree } from "./tree.ts";

const logger = parentLogger.child({ label: "index-export-lookup" });

/** value of a trait as laid out in a value file, or of a link as laid out in a link file */
export type IndexExportTraitValue<A> = { value: A; source: TraitValueSource };

const traitValue = <A, I>(schema: Schema.Schema<A, I>) =>
	Schema.Struct({ value: schema, source: TraitValueSource });

/**
 * values of traits contained in a tree, encodings are told apart by the nodes present for a trait and their contents, not by trait definition
 *
 * - `value`: `<trait>.json` holding a `value`, or `values` in order
 * - `multilingual-value`: `<trait>/<language>.json`
 * - `link`: `<trait>.json` holding a `link`, or `links` in order
 */
export class IndexExportTraitValueLookup {
	/** kind → id → entity directory */
	private readonly roots = new Map<EntityKind, Map<string, string>>();
	/** kind → id → trait → remainder of the path following the trait's name (`.json` for a value file, `/en.json` below its directory) → node */
	private readonly traits = new Map<
		EntityKind,
		Map<string, Map<string, Map<string, IndexExportNode>>>
	>();

	constructor(tree: ReadonlyIndexExportTree) {
		for (const [path, node] of tree) {
			const located = locate(path);
			const trait = isSome(located) ? traitOf(located.rest) : null;
			if (isNone(located) || isNone(trait)) {
				continue;
			}

			let roots = this.roots.get(located.kind);
			if (typeof roots === "undefined") {
				roots = new Map();
				this.roots.set(located.kind, roots);
			}
			roots.set(located.id, located.root);

			let byId = this.traits.get(located.kind);
			if (typeof byId === "undefined") {
				byId = new Map();
				this.traits.set(located.kind, byId);
			}
			let byTrait = byId.get(located.id);
			if (typeof byTrait === "undefined") {
				byTrait = new Map();
				byId.set(located.id, byTrait);
			}
			let nodes = byTrait.get(trait);
			if (typeof nodes === "undefined") {
				nodes = new Map();
				byTrait.set(trait, nodes);
			}
			nodes.set(located.rest.join("/").slice(trait.length), node);
		}
	}

	private nodes(
		kind: EntityKind,
		id: string,
		trait: string,
	): ReadonlyMap<string, IndexExportNode> {
		return this.traits.get(kind)?.get(id)?.get(trait) ?? new Map();
	}

	/** decoded contents of a value or link file, `null` when malformed (logged) */
	private decode<A, I>(
		kind: EntityKind,
		id: string,
		trait: string,
		node: IndexExportNode,
		schema: Schema.Schema<A, I>,
	): Maybe<A> {
		const decoded = Schema.decodeUnknownEither(schema)(node.content.toValue());
		if (isLeft(decoded)) {
			logger.warn(`malformed value of trait <${trait}> of ${kind} <${id}>`, {
				kind,
				id,
				trait,
			});
			return null;
		}

		return decoded.right;
	}

	/** identifiers of entities carrying at least one node */
	identifiers(kind: EntityKind): Iterable<string> {
		return this.roots.get(kind)?.keys() ?? [];
	}

	/** directory of an entity, `null` when absent */
	root(kind: EntityKind, id: string): Maybe<string> {
		return this.roots.get(kind)?.get(id) ?? null;
	}

	/** lookup scoped to a single entity, present or not */
	entity<K extends EntityKind>(
		kind: K,
		id: string,
	): IndexExportTraitValueLookupEntity<K> {
		return new IndexExportTraitValueLookupEntity(this, kind, id);
	}

	/** `value` encoding, `null` when absent or malformed */
	value<A, I>(
		kind: EntityKind,
		id: string,
		trait: string,
		schema: Schema.Schema<A, I>,
	): Maybe<IndexExportTraitValue<A>> {
		const node = this.nodes(kind, id, trait).get(".json");
		return typeof node === "undefined"
			? null
			: this.decode(kind, id, trait, node, traitValue(schema));
	}

	/** `value` encoding of `pattern.multiple` traits, values in order, `null` when absent or malformed */
	values<A, I>(
		kind: EntityKind,
		id: string,
		trait: string,
		schema: Schema.Schema<A, I>,
	): Maybe<IndexExportTraitValue<A[]>> {
		const node = this.nodes(kind, id, trait).get(".json");
		const decoded =
			typeof node === "undefined"
				? null
				: this.decode(
						kind,
						id,
						trait,
						node,
						Schema.Struct({
							values: Schema.NonEmptyArray(schema),
							source: TraitValueSource,
						}),
					);
		return isSome(decoded)
			? { value: [...decoded.values], source: decoded.source }
			: null;
	}

	/** `multilingual-value` encoding, language → value, malformed values are left out */
	translated<A, I>(
		kind: EntityKind,
		id: string,
		trait: string,
		schema: Schema.Schema<A, I>,
	): ReadonlyMap<string, IndexExportTraitValue<A>> {
		const values = new Map<string, IndexExportTraitValue<A>>();
		for (const [path, node] of this.nodes(kind, id, trait)) {
			const language = /^\/(.+)\.json$/.exec(path)?.[1];
			if (typeof language === "undefined" || !isLanguage(language)) {
				continue;
			}

			const decoded = this.decode(kind, id, trait, node, traitValue(schema));
			if (isSome(decoded)) {
				values.set(language, decoded);
			}
		}

		return values;
	}

	/**
	 * `link` encoding, uri of the linked entity or trait, `null` when absent, malformed or not of `resource` (logged)
	 *
	 * @param resource of the trait, uris of others are malformed, see {@link linkUriOf}
	 */
	link<S extends LinkScheme, L extends EntityKind>(
		kind: EntityKind,
		id: string,
		trait: string,
		resource: `${S}-${L}`,
	): Maybe<IndexExportTraitValue<LinkUri<S, L>>> {
		const node = this.nodes(kind, id, trait).get(".json");
		const decoded =
			typeof node === "undefined"
				? null
				: this.decode(
						kind,
						id,
						trait,
						node,
						Schema.Struct({
							link: linkUriOf(resource),
							source: TraitValueSource,
						}),
					);
		return isSome(decoded)
			? { value: decoded.link, source: decoded.source }
			: null;
	}

	/**
	 * `link` encoding of `pattern.multiple` traits, uris of the linked entities or traits in order, `null` when absent, malformed or not of `resource` (logged)
	 *
	 * @param resource of the trait, uris of others are malformed, see {@link linkUriOf}
	 */
	links<S extends LinkScheme, L extends EntityKind>(
		kind: EntityKind,
		id: string,
		trait: string,
		resource: `${S}-${L}`,
	): Maybe<IndexExportTraitValue<LinkUri<S, L>[]>> {
		const node = this.nodes(kind, id, trait).get(".json");
		const decoded =
			typeof node === "undefined"
				? null
				: this.decode(
						kind,
						id,
						trait,
						node,
						Schema.Struct({
							links: Schema.NonEmptyArray(linkUriOf(resource)),
							source: TraitValueSource,
						}),
					);
		return isSome(decoded)
			? { value: [...decoded.links], source: decoded.source }
			: null;
	}
}

/** {@link IndexExportTraitValueLookup} scoped to a single entity, see {@link IndexExportTraitValueLookup.entity} */
export class IndexExportTraitValueLookupEntity<
	K extends EntityKind = EntityKind,
> {
	constructor(
		private readonly lookup: IndexExportTraitValueLookup,
		readonly kind: K,
		readonly id: string,
	) {}

	/** directory of the entity, `null` when absent */
	root(): Maybe<string> {
		return this.lookup.root(this.kind, this.id);
	}

	/** see {@link IndexExportTraitValueLookup.value} */
	value<A, I>(
		trait: string,
		schema: Schema.Schema<A, I>,
	): Maybe<IndexExportTraitValue<A>> {
		return this.lookup.value(this.kind, this.id, trait, schema);
	}

	/** see {@link IndexExportTraitValueLookup.values} */
	values<A, I>(
		trait: string,
		schema: Schema.Schema<A, I>,
	): Maybe<IndexExportTraitValue<A[]>> {
		return this.lookup.values(this.kind, this.id, trait, schema);
	}

	/** see {@link IndexExportTraitValueLookup.translated} */
	translated<A, I>(
		trait: string,
		schema: Schema.Schema<A, I>,
	): ReadonlyMap<string, IndexExportTraitValue<A>> {
		return this.lookup.translated(this.kind, this.id, trait, schema);
	}

	/** see {@link IndexExportTraitValueLookup.link} */
	link<S extends LinkScheme, L extends EntityKind>(
		trait: string,
		resource: `${S}-${L}`,
	): Maybe<IndexExportTraitValue<LinkUri<S, L>>> {
		return this.lookup.link(this.kind, this.id, trait, resource);
	}

	/** see {@link IndexExportTraitValueLookup.links} */
	links<S extends LinkScheme, L extends EntityKind>(
		trait: string,
		resource: `${S}-${L}`,
	): Maybe<IndexExportTraitValue<LinkUri<S, L>[]>> {
		return this.lookup.links(this.kind, this.id, trait, resource);
	}

	/** entity linked by a `link` trait, `null` when the trait is absent, the entity itself may be absent */
	linked<L extends EntityKind>(
		trait: string,
		kind: L,
	): Maybe<IndexExportTraitValueLookupEntity<L>> {
		const linked = this.link(trait, `entity-${kind}`);
		return isSome(linked)
			? this.lookup.entity(kind, linkId(linked.value))
			: null;
	}

	/** entities linked by a `pattern.multiple` `link` trait, in order, none when the trait is absent, the entities themselves may be absent */
	linkedAll<L extends EntityKind>(
		trait: string,
		kind: L,
	): IndexExportTraitValueLookupEntity<L>[] {
		return (this.links(trait, `entity-${kind}`)?.value ?? []).map((uri) =>
			this.lookup.entity(kind, linkId(uri)),
		);
	}
}
