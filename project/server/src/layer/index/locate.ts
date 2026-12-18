import { Schema } from "effect";

import type { Maybe } from "../../type/maybe.ts";

export const EntityKind = Schema.Literal("brand", "device", "category");
export type EntityKind = typeof EntityKind.Type;

export type Located = {
	kind: EntityKind;
	id: string;
	/** path of entity directory */
	root: string;
	/** path segments below entity directory */
	rest: string[];
};

/** maps a repository path onto the entity it belongs to */
export const locate = (path: string): Maybe<Located> => {
	const segments = path.split("/");
	if (segments[0] !== "entities") {
		return null;
	}

	switch (segments[1]) {
		case "brands":
		case "devices": {
			// sharded by leading identifier characters → `<2>/<2>/<uuid>`
			if (segments.length < 5) {
				return null;
			}

			return {
				kind: segments[1] === "brands" ? "brand" : "device",
				id: segments[4],
				root: segments.slice(0, 5).join("/"),
				rest: segments.slice(5),
			};
		}
		case "categories": {
			// flat, hierarchy is modelled through the `v1-parent` trait
			if (segments.length < 3) {
				return null;
			}

			return {
				kind: "category",
				id: segments[2],
				root: segments.slice(0, 3).join("/"),
				rest: segments.slice(3),
			};
		}
	}

	return null;
};

/** directory of a brand or device, sharded by leading identifier characters, inverse of {@link locate} */
export const shard = (kind: "brands" | "devices", id: string) =>
	`entities/${kind}/${id.slice(0, 2)}/${id.slice(2, 4)}/${id}`;

/** directory of a category, inverse of {@link locate} */
export const categoryDirectory = (id: string) => `entities/categories/${id}`;

/**
 * trait a path below an entity belongs to, given the segments below the entity directory ({@link Located.rest})
 *
 * values and links are laid out as `<trait>.json` or below `<trait>/`, `<trait>.jsonc` (malformed) belonging to the trait as well
 */
export const traitOf = (rest: readonly string[]): Maybe<string> => {
	const [first] = rest;
	if (typeof first === "undefined" || first === "" || first.startsWith(".")) {
		return null;
	}

	return rest.length === 1 ? first.replace(/\.jsonc?$/, "") : first;
};

/** whether `tag` is a bcp 47 language tag in its canonical form, e.g. `en`, `de-CH` (not `eng`, `de-ch`) */
export const isLanguage = (tag: string): boolean => {
	try {
		return Intl.getCanonicalLocales(tag)[0] === tag;
	} catch {
		return false;
	}
};

/** what a link refers to: an entity, or a trait (definition) of entities of a kind */
export const LinkScheme = Schema.Literal("entity", "trait");
export type LinkScheme = typeof LinkScheme.Type;

/** picker resource living in the tree, e.g. `entity-brand`, `trait-device` */
export const LinkResource = Schema.TemplateLiteral(LinkScheme, "-", EntityKind);
export type LinkResource = typeof LinkResource.Type;

export const isLinkResource = Schema.is(LinkResource);

/** uri a link refers to the entity or trait of a resource by, e.g. `entity:brand:<id>` of `entity-brand` */
export type LinkUri<
	S extends LinkScheme = LinkScheme,
	K extends EntityKind = EntityKind,
> = `${S}:${K}:${string}`;

/** schema of uris of links to `resource`, identifiers being non-empty */
export const linkUriOf = <S extends LinkScheme, K extends EntityKind>(
	resource: `${S}-${K}`,
): Schema.Schema<LinkUri<S, K>> => {
	// neither schemes nor kinds contain `-`
	const [scheme, kind] = resource.split("-") as [S, K];
	return Schema.TemplateLiteral(
		Schema.Literal(scheme),
		":",
		Schema.Literal(kind),
		":",
		Schema.String,
	).pipe(Schema.filter((uri) => !uri.endsWith(":")));
};

/** uri of the entity or trait `id` of `resource`, inverse of {@link linkId} */
export const linkUri = <S extends LinkScheme, K extends EntityKind>(
	resource: `${S}-${K}`,
	identifier: string,
): LinkUri<S, K> => {
	const [scheme, kind] = resource.split("-") as [S, K];
	return `${scheme}:${kind}:${identifier}`;
};

/** id of the entity or trait a uri refers to, inverse of {@link linkUri} */
export const linkId = (uri: LinkUri): string =>
	uri.split(":").slice(2).join(":");
