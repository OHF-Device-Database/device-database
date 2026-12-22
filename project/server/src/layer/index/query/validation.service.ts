import { Inject, Injectable } from "@nestjs/common";
import { ParseResult, Schema } from "effect";
import { isLeft } from "effect/Either";
import { stringify } from "safe-stable-stringify";

import { isNone, isSome, type Maybe } from "../../../type/maybe.ts";
import { parseIndexJson } from "../json.ts";
import { type EntityKind, isLanguage } from "../locate.ts";
import { ServiceIndexQuery } from "./query.service.ts";

export type IndexValidationIssueCode =
	| "malformed"
	| "type"
	| "language"
	| "source"
	| "bounds"
	| "step"
	| "order"
	| "length"
	| "multiline"
	| "regex"
	| "option"
	| "duplicate"
	| "link"
	| "reference"
	| "definition"
	| "self"
	| "cycle"
	| "translation"
	| "layout";

export type IndexValidationIssue = {
	/** json pointer into the request body */
	path: string;
	code: IndexValidationIssueCode;
	message: string;
};

/** rfc 6901 json pointer of `segments` below `base` */
export const indexValidationPointer = (
	base: string,
	...segments: readonly PropertyKey[]
): string =>
	`${base}${segments.map((segment) => `/${String(segment).replaceAll("~", "~0").replaceAll("/", "~1")}`).join("")}`;

// mirrors `export/seed/schemas/trait-definition.json`, excess properties being rejected when decoding

// json lacks `undefined` → keys are absent or of the schema, which keeps issues of unions to the schema
const optional = <S extends Schema.Schema.AnyNoContext>(schema: S) =>
	Schema.optionalWith(schema, { exact: true });

const Meta = { $schema: optional(Schema.String) };

const Unit = Schema.String.pipe(Schema.minLength(1));

const Bounds = Schema.Struct({
	min: optional(Schema.Number),
	max: optional(Schema.Number),
});

const Regex = Schema.String.pipe(
	Schema.filter((source) => {
		try {
			new RegExp(source);
			return true;
		} catch (e) {
			return `not a regular expression: ${(e as Error).message}`;
		}
	}),
);

const OPTION_ID = /^[a-z0-9]+([-_.][a-z0-9]+)*$/u;

const DefinitionToggle = Schema.Struct({
	...Meta,
	type: Schema.Literal("toggle"),
});

const DefinitionNumber = Schema.Struct({
	...Meta,
	type: Schema.Literal("number"),
	unit: optional(Unit),
	pattern: optional(
		Schema.Struct({
			step: optional(Schema.Number.pipe(Schema.greaterThan(0))),
			bounds: optional(Bounds),
		}),
	),
});

const DefinitionRange = Schema.Struct({
	...Meta,
	type: Schema.Literal("range"),
	unit: optional(Unit),
	pattern: optional(Schema.Struct({ bounds: optional(Bounds) })),
});

const DefinitionText = Schema.Struct({
	...Meta,
	type: Schema.Literal("text"),
	translated: optional(Schema.Boolean),
	pattern: optional(
		Schema.Struct({
			multiline: optional(Schema.Boolean),
			regex: optional(Regex),
			kind: optional(Schema.Literal("whole")),
			length: optional(
				Schema.Struct({
					min: optional(
						Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0)),
					),
					max: optional(
						Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(1)),
					),
				}),
			),
		}).pipe(
			Schema.filter((pattern) =>
				typeof pattern.kind !== "undefined" &&
				typeof pattern.regex === "undefined"
					? { path: ["kind"], message: "requires `regex`" }
					: undefined,
			),
		),
	),
});

const DefinitionPicker = Schema.Struct({
	...Meta,
	type: Schema.Literal("picker"),
	resource: Schema.Union(
		Schema.Struct({ type: Schema.Literal("none") }),
		Schema.Struct({
			type: Schema.Literal("internal"),
			id: Schema.Literal(
				"entity-brand",
				"entity-device",
				"entity-category",
				"trait-device",
			),
		}),
		Schema.Struct({
			type: Schema.Literal("external"),
			id: Schema.Literal("csa-vendor", "category-ha", "matter-device-type"),
		}),
	),
	options: optional(
		Schema.NonEmptyArray(
			Schema.Struct({ id: Schema.String.pipe(Schema.pattern(OPTION_ID)) }),
		),
	),
	pattern: optional(Schema.Struct({ multiple: optional(Schema.Boolean) })),
}).pipe(
	Schema.filter((definition) => {
		if (
			definition.resource.type === "none" &&
			typeof definition.options === "undefined"
		) {
			return {
				path: ["options"],
				message: "is missing, static options are required by resource `none`",
			};
		}
		if (
			definition.resource.type !== "none" &&
			typeof definition.options !== "undefined"
		) {
			return {
				path: ["options"],
				message: "is unexpected, only resource `none` lists static options",
			};
		}

		const seen = new Set<string>();
		for (const [idx, { id }] of (definition.options ?? []).entries()) {
			if (seen.has(id)) {
				return { path: ["options", idx, "id"], message: `repeats <${id}>` };
			}
			seen.add(id);
		}

		return undefined;
	}),
);

const Definition = Schema.Union(
	DefinitionToggle,
	DefinitionNumber,
	DefinitionRange,
	DefinitionText,
	DefinitionPicker,
);
export type IndexValidationDefinition = typeof Definition.Type;

/** `definition` decoded strictly, issues pointing below `base` otherwise */
export const indexValidationDefinition = (
	definition: unknown,
	base: string,
):
	| { definition: IndexValidationDefinition }
	| { issues: IndexValidationIssue[] } => {
	const decoded = Schema.decodeUnknownEither(Definition, {
		errors: "all",
		onExcessProperty: "error",
	})(definition);
	if (isLeft(decoded)) {
		return {
			issues: ParseResult.ArrayFormatter.formatErrorSync(decoded.left).map(
				({ path, message }) => ({
					path: indexValidationPointer(base, ...path),
					code: "definition",
					message,
				}),
			),
		};
	}

	return { definition: decoded.right };
};

/** what content links / picks, checked for presence apart from its shape */
export type IndexValidationReferences = {
	/** uri → pointers of links to it */
	links: Map<string, string[]>;
	/** resource outside the index → id → pointers of picks of it */
	external: Map<string, Map<string, string[]>>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const quoted = (keys: readonly string[]) =>
	keys.map((key) => `"${key}"`).join(", ");

const SOURCE_KEYS: Readonly<Record<string, readonly string[]>> = {
	database: ["kind", "value"],
	"ha-telemetry": ["kind"],
	inferred: ["kind"],
	community: ["kind", "url"],
};

/** issues of a value's `source`, see `TraitValueSource` */
const sourceIssues = (source: unknown, at: string): IndexValidationIssue[] => {
	const issue = (path: string, message: string): IndexValidationIssue => ({
		path,
		code: "source",
		message,
	});

	if (typeof source === "undefined") {
		return [issue(at, "is missing")];
	}
	if (!isRecord(source)) {
		return [issue(at, "not an object")];
	}

	const keys =
		typeof source.kind === "string" ? SOURCE_KEYS[source.kind] : undefined;
	if (typeof keys === "undefined") {
		return [
			issue(
				indexValidationPointer(at, "kind"),
				`expected one of ${quoted(Object.keys(SOURCE_KEYS))}`,
			),
		];
	}

	const issues = Object.keys(source)
		.filter((key) => !keys.includes(key))
		.map((key) =>
			issue(
				indexValidationPointer(at, key),
				`is unexpected, expected ${quoted(keys)}`,
			),
		);
	if (source.kind === "database" && typeof source.value !== "string") {
		issues.push(
			issue(indexValidationPointer(at, "value"), "is missing or not a string"),
		);
	}
	if (
		source.kind === "community" &&
		typeof source.url !== "undefined" &&
		(typeof source.url !== "string" || !URL.canParse(source.url))
	) {
		issues.push(issue(indexValidationPointer(at, "url"), "not a uri"));
	}
	return issues;
};

type Bounds = { min?: number | undefined; max?: number | undefined };

/** prefix of links to the resource of an internal picker, e.g. `entity:brand:` of `entity-brand` */
const linkPrefix = (resource: string) => `${resource.replace("-", ":")}:`;

/** key a value or link file of `definition` holds its value(s) under, see `README.md` */
const layout = (
	definition: IndexValidationDefinition,
): { key: "value" | "values" | "link" | "links"; multiple: boolean } => {
	const linked =
		definition.type === "picker" && definition.resource.type === "internal";
	const multiple =
		definition.type === "picker" && definition.pattern?.multiple === true;
	return {
		key: linked ? (multiple ? "links" : "link") : multiple ? "values" : "value",
		multiple,
	};
};

const bounded = (value: number, bounds: Bounds | undefined): boolean =>
	(typeof bounds?.min === "undefined" || value >= bounds.min) &&
	(typeof bounds?.max === "undefined" || value <= bounds.max);

const describe = (bounds: Bounds | undefined): string =>
	`[${bounds?.min ?? "-∞"}, ${bounds?.max ?? "∞"}]`;

/** issues of a single value / link, recording what it links / picks */
const itemIssues = (
	definition: IndexValidationDefinition,
	item: unknown,
	at: string,
	references: IndexValidationReferences,
): IndexValidationIssue[] => {
	const issue = (
		code: IndexValidationIssueCode,
		message: string,
		path = at,
	): IndexValidationIssue => ({ path, code, message });

	switch (definition.type) {
		case "toggle": {
			return typeof item === "boolean" ? [] : [issue("type", "not a boolean")];
		}
		case "number": {
			if (typeof item !== "number") {
				return [issue("type", "not a number")];
			}

			const { step, bounds } = definition.pattern ?? {};
			const issues: IndexValidationIssue[] = [];
			if (!bounded(item, bounds)) {
				issues.push(issue("bounds", `not within ${describe(bounds)}`));
			}
			// relative to step, so that fractional steps don't trip over floating point
			if (
				typeof step !== "undefined" &&
				Math.abs(item / step - Math.round(item / step)) > 1e-9
			) {
				issues.push(issue("step", `not a multiple of ${step}`));
			}
			return issues;
		}
		case "range": {
			if (!isRecord(item)) {
				return [issue("type", "not an object of `min` and / or `max`")];
			}

			const issues: IndexValidationIssue[] = Object.keys(item)
				.filter((key) => key !== "min" && key !== "max")
				.map((key) =>
					issue(
						"malformed",
						'is unexpected, expected "min", "max"',
						indexValidationPointer(at, key),
					),
				);
			if (!("min" in item) && !("max" in item)) {
				issues.push(issue("malformed", "neither `min` nor `max` given"));
			}

			const bounds = definition.pattern?.bounds;
			for (const side of ["min", "max"] as const) {
				const value = item[side];
				if (typeof value === "undefined") {
					continue;
				}
				if (typeof value !== "number") {
					issues.push(
						issue("type", "not a number", indexValidationPointer(at, side)),
					);
				} else if (!bounded(value, bounds)) {
					issues.push(
						issue(
							"bounds",
							`not within ${describe(bounds)}`,
							indexValidationPointer(at, side),
						),
					);
				}
			}
			if (
				typeof item.min === "number" &&
				typeof item.max === "number" &&
				item.min > item.max
			) {
				issues.push(issue("order", "`min` exceeds `max`"));
			}
			return issues;
		}
		case "text": {
			if (typeof item !== "string") {
				return [issue("type", "not a string")];
			}

			const { multiline, length, regex, kind } = definition.pattern ?? {};
			const issues: IndexValidationIssue[] = [];
			if (multiline !== true && /[\r\n]/u.test(item)) {
				issues.push(issue("multiline", "spans multiple lines"));
			}
			// code points, as authors count characters
			const count = [...item].length;
			if (
				(typeof length?.min !== "undefined" && count < length.min) ||
				(typeof length?.max !== "undefined" && count > length.max)
			) {
				issues.push(
					issue(
						"length",
						`<${count}> characters, expected [${length?.min ?? 0}, ${length?.max ?? "∞"}]`,
					),
				);
			}
			if (
				typeof regex !== "undefined" &&
				!new RegExp(kind === "whole" ? `^(?:${regex})$` : regex).test(item)
			) {
				issues.push(
					issue(
						"regex",
						`doesn't match ${kind === "whole" ? "as a whole " : ""}<${regex}>`,
					),
				);
			}
			return issues;
		}
		case "picker": {
			const { resource } = definition;
			switch (resource.type) {
				case "none": {
					if (typeof item !== "string") {
						return [issue("type", "not a string")];
					}
					return definition.options?.some(({ id }) => id === item)
						? []
						: [issue("option", `<${item}> isn't an option of the trait`)];
				}
				case "external": {
					if (typeof item !== "string" && typeof item !== "number") {
						return [issue("type", "not a string or number")];
					}

					let byId = references.external.get(resource.id);
					if (typeof byId === "undefined") {
						byId = new Map();
						references.external.set(resource.id, byId);
					}
					const bucket = byId.get(String(item));
					if (typeof bucket === "undefined") {
						byId.set(String(item), [at]);
					} else {
						bucket.push(at);
					}
					return [];
				}
				case "internal": {
					const prefix = linkPrefix(resource.id);
					if (
						typeof item !== "string" ||
						!item.startsWith(prefix) ||
						item.length === prefix.length
					) {
						return [issue("link", `not a link of the form \`${prefix}<id>\``)];
					}

					const bucket = references.links.get(item);
					if (typeof bucket === "undefined") {
						references.links.set(item, [at]);
					} else {
						bucket.push(at);
					}
					return [];
				}
			}
		}
	}
};

/**
 * issues of `content` (contents of a value or link file) against `definition`, and what it links / picks
 *
 * as `README.md` lays out per definition type, references aren't checked for presence
 */
export const indexValidationContent = (
	definition: IndexValidationDefinition,
	{ language, content }: { language?: string | undefined; content: unknown },
): {
	issues: IndexValidationIssue[];
	references: IndexValidationReferences;
} => {
	const issues: IndexValidationIssue[] = [];
	const references: IndexValidationReferences = {
		links: new Map(),
		external: new Map(),
	};

	const translated = definition.type === "text" && definition.translated;
	if (translated && typeof language === "undefined") {
		issues.push({
			path: "/language",
			code: "language",
			message:
				"is missing, values of translated traits are laid out per language",
		});
	} else if (
		translated &&
		typeof language === "string" &&
		!isLanguage(language)
	) {
		issues.push({
			path: "/language",
			code: "language",
			message: `<${language}> isn't a canonical bcp 47 tag`,
		});
	} else if (!translated && typeof language !== "undefined") {
		issues.push({
			path: "/language",
			code: "language",
			message: "is unexpected, the trait isn't translated",
		});
	}

	if (!isRecord(content)) {
		issues.push({
			path: "/content",
			code: "malformed",
			message: "not an object",
		});
		return { issues, references };
	}

	const { key, multiple } = layout(definition);

	for (const other of Object.keys(content)) {
		if (other !== key && other !== "source") {
			issues.push({
				path: indexValidationPointer("/content", other),
				code: "malformed",
				message: `is unexpected, expected "${key}", "source"`,
			});
		}
	}
	issues.push(
		...sourceIssues(
			content.source,
			indexValidationPointer("/content", "source"),
		),
	);

	const at = indexValidationPointer("/content", key);
	const held = content[key];
	if (typeof held === "undefined") {
		issues.push({ path: at, code: "malformed", message: "is missing" });
	} else if (!multiple) {
		issues.push(...itemIssues(definition, held, at, references));
	} else if (!Array.isArray(held) || held.length === 0) {
		issues.push({ path: at, code: "type", message: "not a non-empty array" });
	} else {
		// by type as well, as `1` and `"1"` are stored apart
		const seen = new Set<string>();
		for (const [idx, item] of held.entries()) {
			const pointer = indexValidationPointer(at, idx);
			const identity = JSON.stringify([typeof item, item]);
			if (seen.has(identity)) {
				issues.push({ path: pointer, code: "duplicate", message: "repeated" });
				continue;
			}
			seen.add(identity);
			issues.push(...itemIssues(definition, item, pointer, references));
		}
	}

	return { issues, references };
};

/** issues of references not present, given those that are */
export const indexValidationReferenceIssues = (
	references: IndexValidationReferences,
	present: {
		links: ReadonlySet<string>;
		external: ReadonlyMap<string, ReadonlySet<string>>;
	},
): IndexValidationIssue[] => [
	...[...references.links].flatMap(([uri, pointers]) =>
		present.links.has(uri)
			? []
			: pointers.map((path) => ({
					path,
					code: "reference" as const,
					message: `<${uri}> isn't in the index`,
				})),
	),
	...[...references.external].flatMap(([resource, byId]) =>
		[...byId].flatMap(([id, pointers]) =>
			present.external.get(resource)?.has(id)
				? []
				: pointers.map((path) => ({
						path,
						code: "reference" as const,
						message: `<${id}> isn't a known ${resource}`,
					})),
		),
	),
];

/** contents of a value or link file as indexed, links being held as ids of what they link */
export const indexValidationFile = (
	definition: IndexValidationDefinition,
	{ value, source }: { value: unknown; source: unknown },
): Record<string, unknown> => {
	const { key } = layout(definition);
	if (definition.type !== "picker" || definition.resource.type !== "internal") {
		return { [key]: value, source };
	}

	const prefix = linkPrefix(definition.resource.id);
	const uri = (id: unknown) => `${prefix}${String(id)}`;
	return { [key]: Array.isArray(value) ? value.map(uri) : uri(value), source };
};

/** what committing `content` amounts to, given the file as indexed */
export const indexValidationChange = (
	current: Maybe<Record<string, unknown>>,
	content: unknown,
): "added" | "modified" | "unchanged" => {
	if (isNone(current)) {
		return "added";
	}

	// key order aside
	return stringify(current) === stringify(content) ? "unchanged" : "modified";
};

/**
 * ids linked of the entity's own kind, links of which may lead back to it
 *
 * the entity linking itself is left out, it's reported as such
 */
export const indexValidationEntityTargets = (
	definition: IndexValidationDefinition,
	{ kind, id }: { kind: EntityKind; id: string },
	references: IndexValidationReferences,
): { targets: string[] } => {
	if (
		definition.type !== "picker" ||
		definition.resource.type !== "internal" ||
		definition.resource.id !== `entity-${kind}`
	) {
		return { targets: [] };
	}

	const prefix = linkPrefix(`entity-${kind}`);
	return {
		targets: [...references.links.keys()]
			.map((uri) => uri.slice(prefix.length))
			.filter((target) => target !== id),
	};
};

/**
 * issues of content with regard to the entity it would belong to
 *
 * @param cycles targets (see {@link indexValidationEntityTargets}) whose links through the trait lead back to the entity
 */
export const indexValidationEntityIssues = (
	{ kind, id }: { kind: EntityKind; id: string },
	references: IndexValidationReferences,
	{ cycles }: { cycles: ReadonlySet<string> },
): IndexValidationIssue[] => {
	const prefix = linkPrefix(`entity-${kind}`);
	const issues: IndexValidationIssue[] = [];

	for (const [uri, pointers] of references.links) {
		const target = uri.startsWith(prefix) ? uri.slice(prefix.length) : null;
		if (target === id) {
			issues.push(
				...pointers.map((path) => ({
					path,
					code: "self" as const,
					message: "links the entity itself",
				})),
			);
		} else if (isSome(target) && cycles.has(target)) {
			issues.push(
				...pointers.map((path) => ({
					path,
					code: "cycle" as const,
					message: `<${uri}> leads back to the entity through links of the trait`,
				})),
			);
		}
	}

	return issues;
};

// mirrors `export/seed/schemas/trait-translation.json`, excess properties being rejected when decoding

const Text = Schema.String.pipe(Schema.minLength(1));

const Translation = Schema.Struct({
	label: Text,
	description: Text,
	hint: optional(Text),
	placeholder: optional(Text),
	options: optional(
		Schema.Record({
			key: Schema.String.pipe(Schema.pattern(OPTION_ID)),
			value: Schema.Struct({ title: Text }),
		}),
	),
});

/**
 * issues of the translations of a trait (language → contents of `translations/<language>.json`), along with how they fit `definition` when valid
 *
 * `en` labels every trait, and every static option of a picker
 */
export const indexValidationTranslations = (
	definition: Maybe<IndexValidationDefinition>,
	translations: Readonly<Record<string, unknown>>,
): IndexValidationIssue[] => {
	const issues: IndexValidationIssue[] = [];
	if (typeof translations.en === "undefined") {
		issues.push({
			path: "/translations",
			code: "language",
			message: "`en` is missing, every trait is labelled in english",
		});
	}

	const statics =
		definition?.type === "picker" && definition.resource.type === "none"
			? (definition.options ?? []).map(({ id }) => id)
			: null;

	for (const [language, translation] of Object.entries(translations)) {
		const at = indexValidationPointer("/translations", language);
		if (!isLanguage(language)) {
			issues.push({
				path: at,
				code: "language",
				message: `<${language}> isn't a canonical bcp 47 tag`,
			});
		}

		const decoded = Schema.decodeUnknownEither(Translation, {
			errors: "all",
			onExcessProperty: "error",
		})(translation);
		if (isLeft(decoded)) {
			issues.push(
				...ParseResult.ArrayFormatter.formatErrorSync(decoded.left).map(
					({ path, message }) => ({
						path: indexValidationPointer(at, ...path),
						code: "translation" as const,
						message,
					}),
				),
			);
			continue;
		}
		if (isNone(definition)) {
			continue;
		}

		const { placeholder, options } = decoded.right;
		if (
			typeof placeholder !== "undefined" &&
			definition.type !== "text" &&
			definition.type !== "number"
		) {
			issues.push({
				path: indexValidationPointer(at, "placeholder"),
				code: "translation",
				message:
					"is unexpected, only `text` and `number` traits hold placeholders",
			});
		}
		if (typeof options !== "undefined" && isNone(statics)) {
			issues.push({
				path: indexValidationPointer(at, "options"),
				code: "translation",
				message:
					"is unexpected, only pickers of resource `none` title static options",
			});
		}
		if (isSome(statics)) {
			for (const id of Object.keys(options ?? {})) {
				if (!statics.includes(id)) {
					issues.push({
						path: indexValidationPointer(at, "options", id),
						code: "option",
						message: `<${id}> isn't an option of the definition`,
					});
				}
			}
			if (language === "en") {
				for (const id of statics) {
					if (typeof options?.[id] === "undefined") {
						issues.push({
							path: indexValidationPointer(at, "options", id),
							code: "option",
							message: `<${id}> is missing, every option is titled in english`,
						});
					}
				}
			}
		}
	}

	return issues;
};

/** where and how values of `definition` are laid out, e.g. `<trait>/<language>.json` holding `value` */
const describeLayout = (definition: IndexValidationDefinition): string => {
	const translated = definition.type === "text" && definition.translated;
	return `\`${translated ? "<trait>/<language>.json" : "<trait>.json"}\` holding \`${layout(definition).key}\``;
};

/** how files of values would have to move from `before` to `after`, `null` when laid out alike */
export const indexValidationLayoutChange = (
	before: IndexValidationDefinition,
	after: IndexValidationDefinition,
): Maybe<string> => {
	const [from, to] = [describeLayout(before), describeLayout(after)];
	return from === to ? null : `laid out as ${from}, to be laid out as ${to}`;
};

/** contents of a value or link file of an entity's trait, as it would be committed */
export type IndexValidationInput = {
	kind: EntityKind;
	id: string;
	trait: string;
	/** canonical bcp 47 tag, of translated traits */
	language?: string | undefined;
	content: unknown;
};

/** @typeParam Revision commit that last set the definition validated against, `null` when supplied */
export type IndexValidationResult = {
	valid: boolean;
	issues: IndexValidationIssue[];
	/** file as indexed, `null` when absent or the definition is invalid */
	current: Maybe<{ content: Record<string, unknown>; revision: string }>;
	/** `null` when the definition is invalid */
	change: Maybe<"added" | "modified" | "unchanged">;
};

/** files of a trait as they would be committed, the complete set of them */
export type IndexValidationTraitInput = {
	kind: EntityKind;
	trait: string;
	/** contents of `definition.jsonc`, parsed */
	definition: unknown;
	/** canonical bcp 47 tag → contents of `translations/<language>.json`, parsed */
	translations: Readonly<Record<string, unknown>>;
};

export type IndexValidationTraitChange =
	| "added"
	| "modified"
	| "unchanged"
	| "removed";

/** a file of a trait as indexed, `content` being `null` when malformed */
type IndexValidationTraitFile = {
	content: Maybe<Record<string, unknown>>;
	revision: string;
};

export type IndexValidationTraitResult = {
	valid: boolean;
	issues: IndexValidationIssue[];
	/** `null` when the trait isn't defined yet */
	current: Maybe<{
		definition: IndexValidationTraitFile;
		translations: Record<string, IndexValidationTraitFile>;
	}>;
	change: {
		definition: Exclude<IndexValidationTraitChange, "removed">;
		translations: Record<string, IndexValidationTraitChange>;
	};
	/** `null` unless the definition is modified and both it and the current one are valid */
	affected: Maybe<{
		count: number;
		/** issues pointing into the value or link file */
		items: {
			id: string;
			language: Maybe<string>;
			issues: IndexValidationIssue[];
		}[];
	}>;
};

/** values a definition change renders invalid, listed at most */
const AFFECTED_LISTED = 50;

const record = (value: unknown): Maybe<Record<string, unknown>> =>
	isRecord(value) ? value : null;

/** validates contents of value or link files of entities, against a trait's definition at head or one supplied */
@Injectable()
export class ServiceIndexQueryValidation {
	constructor(
		@Inject(ServiceIndexQuery) private readonly query: ServiceIndexQuery,
	) {}

	/**
	 * against the trait's definition at head, or against `definition` as if it were the trait's, e.g. of a trait yet to be added or changed (see {@link indexValidationDefinition} for decoding one)
	 *
	 * `null` when the entity isn't in the index, or the trait isn't defined (without `definition`)
	 *
	 * values of the trait as indexed are drawn on either way (the file currently held, links leading back)
	 */
	async validate(
		input: IndexValidationInput,
		definition?: IndexValidationDefinition,
	): Promise<Maybe<IndexValidationResult>> {
		if (!(await this.query.entityExists(input))) {
			return null;
		}
		if (typeof definition !== "undefined") {
			return await this.against(input, definition);
		}

		const stored = await this.query.definitionAuthored({
			kind: input.kind,
			trait: input.trait,
		});
		if (isNone(stored)) {
			return null;
		}

		// stored as authored, invalid ones being indexed regardless
		let parsed: unknown;
		try {
			parsed = parseIndexJson("definition.jsonc", stored.value);
		} catch {
			return ServiceIndexQueryValidation.invalid([
				{
					path: "",
					code: "definition",
					message: "stored definition is malformed",
				},
			]);
		}

		const decoded = indexValidationDefinition(parsed, "");
		if ("issues" in decoded) {
			return ServiceIndexQueryValidation.invalid(
				decoded.issues.map(({ path, message }) => ({
					path: "",
					code: "definition",
					message: `stored definition is invalid${path === "" ? "" : ` at <${path}>`}: ${message}`,
				})),
			);
		}

		return await this.against(input, decoded.definition);
	}

	private async against(
		{ kind, id, trait, language, content }: IndexValidationInput,
		definition: IndexValidationDefinition,
	): Promise<IndexValidationResult> {
		const validated = indexValidationContent(definition, { language, content });
		const issues = validated.issues;
		issues.push(
			...indexValidationReferenceIssues(
				validated.references,
				await this.query.references(
					validated.references.links.keys(),
					new Map(
						[...validated.references.external].map(([resource, byId]) => [
							resource,
							byId.keys(),
						]),
					),
				),
			),
		);

		const entity = await this.query.entity({
			kind,
			id,
			trait,
			language: language ?? null,
			...indexValidationEntityTargets(
				definition,
				{ kind, id },
				validated.references,
			),
		});
		issues.push(
			...indexValidationEntityIssues(
				{ kind, id },
				validated.references,
				entity,
			),
		);

		const current = isNone(entity.current)
			? null
			: {
					content: indexValidationFile(definition, entity.current),
					revision: entity.current.revision,
				};
		return {
			valid: issues.length === 0,
			issues,
			current,
			change: indexValidationChange(current?.content ?? null, content),
		};
	}

	/**
	 * files of a trait (its definition and every translation) as they would be committed, the trait being added or changed
	 *
	 * values indexed are checked against a modified definition, those it renders invalid while the current one doesn't being reported as affected
	 */
	async trait({
		kind,
		trait,
		definition: raw,
		translations,
	}: IndexValidationTraitInput): Promise<IndexValidationTraitResult> {
		const decoded = indexValidationDefinition(raw, "/definition");
		const definition = "definition" in decoded ? decoded.definition : null;
		const issues = [
			...("issues" in decoded ? decoded.issues : []),
			...indexValidationTranslations(definition, translations),
		];

		const authored = await this.query.traitAuthored({ kind, trait });
		let before: Maybe<Record<string, unknown>> = null;
		if (isSome(authored.definition)) {
			try {
				before = record(
					parseIndexJson("definition.jsonc", authored.definition.value),
				);
			} catch {
				// malformed, held as `null`
			}
		}

		const change = {
			definition: isNone(authored.definition)
				? ("added" as const)
				: isSome(before) && stringify(before) === stringify(raw)
					? ("unchanged" as const)
					: ("modified" as const),
			translations: Object.fromEntries(
				[
					...new Set([
						...Object.keys(translations),
						...authored.translations.keys(),
					]),
				]
					.toSorted()
					.map((language) => {
						const current = authored.translations.get(language);
						const next = translations[language];
						const change: IndexValidationTraitChange =
							typeof current === "undefined"
								? "added"
								: typeof next === "undefined"
									? "removed"
									: stringify(current.value) === stringify(next)
										? "unchanged"
										: "modified";
						return [language, change];
					}),
			),
		};

		const previous =
			isSome(before) && change.definition === "modified"
				? indexValidationDefinition(before, "")
				: null;
		const affected =
			isSome(definition) && isSome(previous) && "definition" in previous
				? await this.affected({ kind, trait }, previous.definition, definition)
				: null;

		return {
			valid: issues.length === 0,
			issues,
			current: isNone(authored.definition)
				? null
				: {
						definition: {
							content: before,
							revision: authored.definition.revision,
						},
						translations: Object.fromEntries(
							[...authored.translations].map(
								([language, { value, revision }]) => [
									language,
									{ content: record(value), revision },
								],
							),
						),
					},
			change,
			affected,
		};
	}

	/** values indexed `after` renders invalid while `before` doesn't, every one of them when they'd have to be laid out anew */
	private async affected(
		{ kind, trait }: { kind: EntityKind; trait: string },
		before: IndexValidationDefinition,
		after: IndexValidationDefinition,
	): Promise<NonNullable<IndexValidationTraitResult["affected"]>> {
		const moved = indexValidationLayoutChange(before, after);
		const items: NonNullable<IndexValidationTraitResult["affected"]>["items"] =
			[];
		let count = 0;

		for (const value of await this.query.traitValues({ kind, trait })) {
			let issues: IndexValidationIssue[];
			if (isSome(moved)) {
				issues = [{ path: "", code: "layout", message: moved }];
			} else {
				const content = indexValidationFile(before, value);
				const language = value.language ?? undefined;
				issues = indexValidationContent(after, { language, content }).issues;
				// fine, or invalid regardless of the change
				if (
					issues.length === 0 ||
					indexValidationContent(before, { language, content }).issues.length >
						0
				) {
					continue;
				}
			}

			count += 1;
			if (items.length < AFFECTED_LISTED) {
				items.push({ id: value.id, language: value.language, issues });
			}
		}

		return { count, items };
	}

	/** result of a definition content can't be validated against, the file's layout being unknown */
	private static invalid(
		issues: IndexValidationIssue[],
	): IndexValidationResult {
		return { valid: false, issues, current: null, change: null };
	}
}
