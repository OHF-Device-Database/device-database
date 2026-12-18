import { Schema } from "effect";

import categorizedIntegrations from "../../../../data/categorized-integrations.json" with {
	type: "json",
};
import haCategories from "../../../../data/ha-categories.json" with {
	type: "json",
};
import { isSome } from "../../../../type/maybe.ts";

import type { IndexExportTraitValueLookup } from "../lookup.ts";

/** identifier of a device database category */
export const IndexExportCategoryId = Schema.String.pipe(
	Schema.brand("IndexExportCategoryId"),
);
export type IndexExportCategoryId = typeof IndexExportCategoryId.Type;

/** identifier of a home assistant category, e.g. `climate.thermostats_heating` */
export const IndexExportCategoryHaId = Schema.String.pipe(
	Schema.brand("IndexExportCategoryHaId"),
);
export type IndexExportCategoryHaId = typeof IndexExportCategoryHaId.Type;

/** ha category → its parent, top-level ha categories have none */
const HA_CATEGORY_PARENTS: ReadonlyMap<
	IndexExportCategoryHaId,
	IndexExportCategoryHaId | undefined
> = new Map(
	Object.entries(haCategories as Record<string, { parent?: string }>).map(
		([id, { parent }]) => [
			id as IndexExportCategoryHaId,
			parent as IndexExportCategoryHaId | undefined,
		],
	),
);

/** integration → how its devices are categorized */
const INTEGRATION_CATEGORIZATION: ReadonlyMap<
	string,
	| { kind: "excluded" }
	| { kind: "curated"; categories: readonly IndexExportCategoryId[] }
	| { kind: "ha"; haCategories: readonly IndexExportCategoryHaId[] }
> = new Map(
	Object.entries(categorizedIntegrations).map(([integration, manifest]) => [
		integration,
		manifest.categorizationExcluded
			? { kind: "excluded" }
			: "category" in manifest && !manifest.category.inferred
				? {
						kind: "curated",
						categories: manifest.category.classified as IndexExportCategoryId[],
					}
				: {
						kind: "ha",
						haCategories:
							manifest.ha_categories_filtered as IndexExportCategoryHaId[],
					},
	]),
);

/** categories devices belong to by their integration, limited to those present in a lookup */
export class IndexExportCorrelateCategory {
	/**
	 * @param haCategories ha category → category id, see {@link IndexExportCorrelateCategory.resolveHaCategories}
	 */
	constructor(
		private readonly lookup: IndexExportTraitValueLookup,
		private readonly haCategories: ReadonlyMap<
			IndexExportCategoryHaId,
			IndexExportCategoryId
		>,
	) {}

	/** ha categories as correlated by `v1-category-ha` of categories present in the lookup */
	static fromLookup(
		lookup: IndexExportTraitValueLookup,
	): IndexExportCorrelateCategory {
		return new IndexExportCorrelateCategory(
			lookup,
			IndexExportCorrelateCategory.resolveHaCategories(
				new Map(
					[...lookup.identifiers("category")].flatMap((id) => {
						const correlated = lookup.value(
							"category",
							id,
							"v1-category-ha",
							IndexExportCategoryHaId,
						);
						return isSome(correlated)
							? [[id as IndexExportCategoryId, correlated.value] as const]
							: [];
					}),
				),
			),
		);
	}

	/**
	 * ha category → category, inverse of categories' `v1-category-ha`
	 *
	 * ha categories correlating with none or several categories resolve through their parent, e.g. `climate.thermostats_heating` → `climate` (`climate-control`)
	 *
	 * @param correlated category id → ha category
	 */
	static resolveHaCategories(
		correlated: ReadonlyMap<IndexExportCategoryId, IndexExportCategoryHaId>,
	): ReadonlyMap<IndexExportCategoryHaId, IndexExportCategoryId> {
		const inverse = new Map<IndexExportCategoryHaId, IndexExportCategoryId[]>();
		for (const [category, haCategory] of correlated) {
			const bucket = inverse.get(haCategory);
			if (typeof bucket === "undefined") {
				inverse.set(haCategory, [category]);
			} else {
				bucket.push(category);
			}
		}

		const resolved = new Map<IndexExportCategoryHaId, IndexExportCategoryId>();
		for (const haCategory of HA_CATEGORY_PARENTS.keys()) {
			for (
				let at: IndexExportCategoryHaId | undefined = haCategory;
				typeof at !== "undefined";
				at = HA_CATEGORY_PARENTS.get(at)
			) {
				const found = inverse.get(at) ?? [];
				if (found.length === 1) {
					resolved.set(haCategory, found[0]);
					break;
				}
			}
		}

		return resolved;
	}

	/** categories of an integration's devices present in the lookup, in order: curated categories of the integration, otherwise those its ha categories resolve to */
	categorize(integration: string): IndexExportCategoryId[] {
		const categorization = INTEGRATION_CATEGORIZATION.get(integration);
		let identifiers: readonly IndexExportCategoryId[] = [];
		switch (categorization?.kind) {
			case "curated":
				identifiers = categorization.categories;
				break;
			case "ha":
				identifiers = categorization.haCategories.flatMap((haCategory) => {
					const id = this.haCategories.get(haCategory);
					return typeof id === "undefined" ? [] : [id];
				});
				break;
			// deliberately left uncategorized
			case "excluded":
			case undefined:
				break;
		}

		return [...new Set(identifiers)].filter((id) =>
			isSome(this.lookup.root("category", id)),
		);
	}
}
