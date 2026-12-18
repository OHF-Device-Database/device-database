import { isNone, type Maybe } from "../../../type/maybe.ts";

/** trait type of a definition, as exposed by the api */
export type IndexQueryTraitType =
	| "number"
	| "range"
	| "text"
	| "toggle"
	| "picker";

/** parsed `IndexTraitFilter` item, `<trait>[=<value>]` / `<trait>[<operator>][=<value>]` */
export type IndexQueryTraitFilter =
	| { trait: string; operator: "exists" }
	| { trait: string; operator: "eq-toggle"; value: boolean }
	| { trait: string; operator: "eq-number"; value: number }
	| { trait: string; operator: "eq-text"; value: string }
	/**
	 * query parameters can't tell apart if picked identifiers held as text from those held as integer (e.g. vendor ids of `v1-csa-vendor-ids`)
	 *
	 * kept as text, cast / comparison to integer done in sqlite (`GetQueryFilters`)
	 */
	| { trait: string; operator: "eq-picker"; value: string }
	| { trait: string; operator: "min" | "max"; value: number }
	| { trait: string; operator: "covers"; min: number; max: number };

const FILTER = /^([a-z0-9-]+)(?:\[(min|max|covers|exists)\])?(?:=(.+))?$/;

const number = (value: string): Maybe<number> => {
	const parsed = Number(value);
	return value.trim() === "" || !Number.isFinite(parsed) ? null : parsed;
};

/**
 * filters as of trait types, `null` when any names an unknown trait, applies an operator not applicable to the trait's type, or carries a malformed value
 *
 * - `=`: toggle `true` / `false`, number, text, picker id
 * - `[min]` / `[max]`: number, range
 * - `[covers]`: range, a point (`2700`) or range (`2700..6500`)
 * - `[exists]`: any, takes no value
 */
export const parseIndexQueryTraitFilters = (
	raw: readonly string[],
	types: ReadonlyMap<string, IndexQueryTraitType>,
): Maybe<IndexQueryTraitFilter[]> => {
	const filters: IndexQueryTraitFilter[] = [];

	for (const item of raw) {
		const [, trait, operator, value] = FILTER.exec(item) ?? [];
		if (typeof trait === "undefined") {
			return null;
		}
		const type = types.get(trait);
		if (typeof type === "undefined") {
			return null;
		}

		switch (operator) {
			case "exists":
				if (typeof value !== "undefined") {
					return null;
				}
				filters.push({ trait, operator });
				break;
			case "min":
			case "max": {
				const bound = typeof value === "undefined" ? null : number(value);
				if (isNone(bound) || (type !== "number" && type !== "range")) {
					return null;
				}
				filters.push({ trait, operator, value: bound });
				break;
			}
			case "covers": {
				const [from, to = from] = value?.split("..") ?? [];
				const min =
					typeof from === "undefined" || type !== "range" ? null : number(from);
				const max = typeof to === "undefined" ? null : number(to);
				if (isNone(min) || isNone(max) || min > max) {
					return null;
				}
				filters.push({ trait, operator, min, max });
				break;
			}
			case undefined: {
				if (typeof value === "undefined") {
					return null;
				}
				switch (type) {
					case "toggle":
						if (value !== "true" && value !== "false") {
							return null;
						}
						filters.push({
							trait,
							operator: "eq-toggle",
							value: value === "true",
						});
						break;
					case "number": {
						const parsed = number(value);
						if (isNone(parsed)) {
							return null;
						}
						filters.push({ trait, operator: "eq-number", value: parsed });
						break;
					}
					case "text":
						filters.push({ trait, operator: "eq-text", value });
						break;
					// as text, see `IndexQueryTraitFilter`
					case "picker":
						filters.push({ trait, operator: "eq-picker", value });
						break;
					// ranges are matched by bounds only
					default:
						return null;
				}
				break;
			}
		}
	}

	return filters;
};
