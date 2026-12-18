import { randomUUID } from "node:crypto";
import { hrtime } from "node:process";

import {
	Inject,
	Injectable,
	type OnApplicationBootstrap,
} from "@nestjs/common";
import { Schema } from "effect";
import { isLeft } from "effect/Either";

import { logger as parentLogger } from "../../logger.ts";
import * as headDelete from "../../service/database/query/index/head-delete.ts";
import {
	insertHeadBrand,
	insertHeadBrandNumber,
	insertHeadBrandPicker,
	insertHeadBrandRange,
	insertHeadBrandText,
	insertHeadBrandToggle,
	insertHeadCategory,
	insertHeadCategoryNumber,
	insertHeadCategoryPicker,
	insertHeadCategoryRange,
	insertHeadCategoryText,
	insertHeadCategoryToggle,
	insertHeadDevice,
	insertHeadDeviceNumber,
	insertHeadDevicePicker,
	insertHeadDeviceRange,
	insertHeadDeviceText,
	insertHeadDeviceToggle,
	insertHeadText,
	insertHeadTraitDefinition,
	insertHeadTraitTranslation,
} from "../../service/database/query/index/head-insert.ts";
import { deleteHistorySucceeding } from "../../service/database/query/index/history-delete.ts";
import {
	getHistory,
	getHistoryLatest,
	getHistoryTraits,
} from "../../service/database/query/index/history-get.ts";
import {
	insertHistory,
	insertHistoryChangeEntity,
	insertHistoryChangeTraitDefinition,
	insertHistoryChangeTraitTranslation,
} from "../../service/database/query/index/history-insert.ts";
import { isNone, isSome, type Maybe } from "../../type/maybe.ts";
import { exclusively } from "../../utility/exclusively.ts";
import { formatNs } from "../../utility/format.ts";
import { DatabaseIndex } from "../database/database.module.ts";
import { IndexForge, memoize } from "./forge/base.ts";
import { parseIndexJson } from "./json.ts";
import {
	type EntityKind,
	isLanguage,
	LinkResource,
	linkId,
	linkUriOf,
	locate,
	traitOf,
} from "./locate.ts";

import type {
	IDatabase,
	IDatabaseSwappable,
} from "../../service/database/index.ts";
import type { IndexForgeCommit, IndexForgeEntry } from "./forge/base.ts";

const logger = parentLogger.child({ label: "index" });

/** seconds since `start`, as logged */
const since = (start: bigint): string => formatNs(hrtime.bigint() - start);

/**
 * rebuild head tables of entities from history, in order, after definitions
 *
 * values are laid out by the type of their definition, entities are those left with a value, searched text of the text values
 *
 * to be run within a transaction, typed tables reference entities deferred
 */
export const HEAD_ENTITY_INSERTS = [
	insertHeadBrandText,
	insertHeadBrandToggle,
	insertHeadBrandNumber,
	insertHeadBrandRange,
	insertHeadBrandPicker,
	insertHeadBrand,
	insertHeadCategoryText,
	insertHeadCategoryToggle,
	insertHeadCategoryNumber,
	insertHeadCategoryRange,
	insertHeadCategoryPicker,
	insertHeadCategory,
	insertHeadDeviceText,
	insertHeadDeviceToggle,
	insertHeadDeviceNumber,
	insertHeadDeviceRange,
	insertHeadDevicePicker,
	insertHeadDevice,
	insertHeadText,
] as const;

/** where a trait value came from, carried by value files alongside the value */
export const TraitValueSource = Schema.Union(
	Schema.Struct({ kind: Schema.Literal("database"), value: Schema.String }),
	Schema.Struct({ kind: Schema.Literal("ha-telemetry") }),
	Schema.Struct({ kind: Schema.Literal("inferred") }),
	Schema.Struct({
		kind: Schema.Literal("community"),
		url: Schema.optional(Schema.String),
	}),
);
export type TraitValueSource = typeof TraitValueSource.Type;

/** contents of a trait value file */
const TraitValue = Schema.Struct({
	value: Schema.Unknown,
	source: TraitValueSource,
});

/** contents of a trait value file of `pattern.multiple` */
const TraitValues = Schema.Struct({
	values: Schema.NonEmptyArray(Schema.Unknown),
	source: TraitValueSource,
});

const MODE_SYMLINK = "120000";

type Entry = { mode: string; hash: string };

/** files of `<entity>/<trait>`, i.e. `<trait>.json` and below `<trait>/`, `.jsonc` ones included so they're reported as malformed */
type Group = {
	kind: EntityKind;
	id: string;
	trait: string;
	/** path of the trait, value and link files append `.json` */
	path: string;
	entries: Map<string, Entry>;
};

const group = (entries: IndexForgeEntry[]): Map<string, Group> => {
	const groups = new Map<string, Group>();

	for (const item of entries) {
		const located = locate(item.path);
		const trait = isNone(located) ? null : traitOf(located.rest);
		if (isNone(located) || isNone(trait)) {
			continue;
		}

		const key = JSON.stringify([located.kind, located.id, trait]);

		let g = groups.get(key);
		if (typeof g === "undefined") {
			g = {
				kind: located.kind,
				id: located.id,
				trait,
				path: `${located.root}/${trait}`,
				entries: new Map(),
			};
			groups.set(key, g);
		}

		g.entries.set(item.path, { mode: item.mode, hash: item.hash });
	}

	return groups;
};

/**
 * what a picker picks from, determining how its values are encoded
 *
 * - `none`: static `options`
 * - `internal`: entities or traits living in the tree, linked by values
 * - `external`: resources outside the tree, picked by id like static options
 */
export const TraitDefinitionResource = Schema.Union(
	Schema.Struct({ type: Schema.Literal("none") }),
	Schema.Struct({ type: Schema.Literal("internal"), id: LinkResource }),
	Schema.Struct({ type: Schema.Literal("external"), id: Schema.String }),
);

/** solely what determines the {@link Encoding} of a trait, remaining fields are persisted as is */
export const TraitDefinition = Schema.Struct({
	type: Schema.String,
	resource: Schema.optional(TraitDefinitionResource),
	translated: Schema.optional(Schema.Boolean),
	pattern: Schema.optional(
		Schema.Struct({ multiple: Schema.optional(Schema.Boolean) }),
	),
});

/**
 * how values of a trait `<trait>` of an entity are encoded
 *
 * - `value`: `<trait>.json`
 * - `multilingual-value`: `<trait>/<language>.json`
 * - `link`: `<trait>.json`, holding a `link` in place of a `value`
 *
 * values and links of `pattern.multiple` are held in order as `values` and `links` respectively
 */
export type Encoding = "value" | "multilingual-value" | "link";

export const encoding = (definition: unknown): Maybe<Encoding> => {
	const decoded = Schema.decodeUnknownEither(TraitDefinition)(definition);
	if (isLeft(decoded)) {
		return null;
	}

	const { type, resource, translated } = decoded.right;
	if (type === "picker" && resource?.type === "internal") {
		return "link";
	}

	return translated === true ? "multilingual-value" : "value";
};

/** what links of a definition resolve relative to, `null` unless picking from an `internal` resource, and whether values / links are held as `values` / `links` */
const shape = (
	definition: unknown,
): { resource: Maybe<LinkResource>; multiple: boolean } => {
	const decoded = Schema.decodeUnknownEither(TraitDefinition)(definition);
	if (isLeft(decoded)) {
		return { resource: null, multiple: false };
	}

	const { resource, pattern } = decoded.right;
	return {
		resource: resource?.type === "internal" ? resource.id : null,
		multiple: pattern?.multiple === true,
	};
};

/** `path` is `null` when both `.json` and `.jsonc` are present, or when of the extension not allowed (`.json` definitions, `.jsonc` translations) */
type DefinitionFile = {
	kind: EntityKind;
	trait: string;
	path: Maybe<string>;
	hash: string;
};
type TranslationFile = DefinitionFile & { language: string };

/** file as of a commit, malformed files retain their last well-formed contents */
type Tracked<F, V> = F & {
	/** `null` while no well-formed contents have been encountered */
	valid: Maybe<V>;
};

/** `value` is the definition as authored, retaining comments */
type Definition = Tracked<
	DefinitionFile,
	{
		value: string;
		encoding: Encoding;
		resource: Maybe<LinkResource>;
		multiple: boolean;
	}
>;
type Translation = Tracked<TranslationFile, { value: unknown }>;

const ENTITY_DIRECTORIES: Record<string, EntityKind> = {
	brands: "brand",
	devices: "device",
	categories: "category",
};

/** ambiguous when both `.json` and `.jsonc` are present, hashes are joined so changes to either are noticed */
const register = <F extends { path: Maybe<string>; hash: string }>(
	files: Map<string, F>,
	key: string,
	file: F,
) => {
	const existing = files.get(key);
	files.set(
		key,
		typeof existing === "undefined"
			? file
			: {
					...file,
					path: null,
					hash: [existing.hash, file.hash].toSorted().join(" "),
				},
	);
};

/** `traits/<entity>/<trait>/definition.jsonc` files, keyed by `[kind, trait]`, `.json` ones registered as malformed */
const definitions = (
	entries: IndexForgeEntry[],
): Map<string, DefinitionFile> => {
	const files = new Map<string, DefinitionFile>();

	for (const item of entries) {
		const segments = item.path.split("/");
		const kind = ENTITY_DIRECTORIES[segments[1]];
		if (
			segments.length !== 4 ||
			segments[0] !== "traits" ||
			!/^definition\.jsonc?$/.test(segments[3]) ||
			typeof kind === "undefined" ||
			item.mode === MODE_SYMLINK
		) {
			continue;
		}

		register(files, JSON.stringify([kind, segments[2]]), {
			kind,
			trait: segments[2],
			// definitions are commented
			path: item.path.endsWith(".jsonc") ? item.path : null,
			hash: item.hash,
		});
	}

	return files;
};

/** `traits/<entity>/<trait>/translations/<code>.json` files, keyed by `[kind, trait, language]`, `.jsonc` ones registered as malformed */
const translations = (
	entries: IndexForgeEntry[],
): Map<string, TranslationFile> => {
	const files = new Map<string, TranslationFile>();

	for (const item of entries) {
		const segments = item.path.split("/");
		const kind = ENTITY_DIRECTORIES[segments[1]];
		const language = /^(.*)\.jsonc?$/.exec(segments[4] ?? "")?.[1];
		if (
			segments.length !== 5 ||
			segments[0] !== "traits" ||
			segments[3] !== "translations" ||
			typeof language === "undefined" ||
			!isLanguage(language) ||
			typeof kind === "undefined" ||
			item.mode === MODE_SYMLINK
		) {
			continue;
		}

		register(files, JSON.stringify([kind, segments[2], language]), {
			kind,
			trait: segments[2],
			language,
			// comments are exclusive to definitions
			path: item.path.endsWith(".jsonc") ? null : item.path,
			hash: item.hash,
		});
	}

	return files;
};

type Diff =
	| { kind: "removed" }
	| { kind: "added" | "modified"; value: unknown };

/** diffs files by blob, `parse` yields `null` for malformed contents */
const track = async <F extends { hash: string }, V extends { value: unknown }>(
	before: Map<string, Tracked<F, V>>,
	after: Map<string, F>,
	parse: (file: F) => Promise<Maybe<V>>,
): Promise<{
	tracked: Map<string, Tracked<F, V>>;
	diffs: { file: F; diff: Diff }[];
}> => {
	const tracked = new Map<string, Tracked<F, V>>();
	const diffs: { file: F; diff: Diff }[] = [];

	for (const [key, file] of after) {
		const previous = before.get(key);
		if (previous?.hash === file.hash) {
			tracked.set(key, previous);
			continue;
		}

		const valid = await parse(file);
		const retained = previous?.valid ?? null;
		tracked.set(key, { ...file, valid: valid ?? retained });
		if (isSome(valid)) {
			diffs.push({
				file,
				diff: {
					kind: isNone(retained) ? "added" : "modified",
					value: valid.value,
				},
			});
		}
	}

	for (const [key, previous] of before) {
		if (!after.has(key) && isSome(previous.valid)) {
			diffs.push({ file: previous, diff: { kind: "removed" } });
		}
	}

	return { tracked, diffs };
};

/** single value of a trait, translated traits carry one per language */
type Unit = Group & {
	language: string | null;
	encoding: Encoding;
	resource: Maybe<LinkResource>;
	multiple: boolean;
};

/** splits groups into units according to their trait's encoding, traits lacking a definition are omitted */
const expand = (
	groups: Map<string, Group>,
	known: Map<string, Definition>,
): { units: Map<string, Unit>; missing: Set<string> } => {
	const units = new Map<string, Unit>();
	const missing = new Set<string>();

	for (const g of groups.values()) {
		const valid = known.get(JSON.stringify([g.kind, g.trait]))?.valid ?? null;
		if (isNone(valid)) {
			missing.add(`${g.kind}/${g.trait}`);
			continue;
		}

		const { encoding, resource, multiple } = valid;
		if (encoding !== "multilingual-value") {
			units.set(JSON.stringify([g.kind, g.id, g.trait, null]), {
				...g,
				language: null,
				encoding,
				resource,
				multiple,
			});
			continue;
		}

		for (const [path, entry] of g.entries) {
			const [language, extension] =
				/^([^/]+?)(\.jsonc?)$/
					.exec(
						path.startsWith(`${g.path}/`) ? path.slice(g.path.length + 1) : "",
					)
					?.slice(1) ?? [];
			if (
				typeof language === "undefined" ||
				typeof extension === "undefined" ||
				!isLanguage(language)
			) {
				continue;
			}

			// `.jsonc` included, both extensions end up in the same unit, either way rendering it malformed
			const key = JSON.stringify([g.kind, g.id, g.trait, language]);
			const unit = units.get(key);
			if (typeof unit === "undefined") {
				units.set(key, {
					...g,
					entries: new Map([[path, entry]]),
					language,
					encoding,
					resource,
					multiple,
				});
			} else {
				unit.entries.set(path, entry);
			}
		}
	}

	return { units, missing };
};

type Materialized = { value: unknown; source: TraitValueSource };

/** `null` when malformed */
type Reader = (
	unit: Unit,
	forge: Pick<IndexForge, "blob">,
) => Promise<Maybe<Materialized>>;

/** file `<base>.json` decoded, `null` when absent, malformed, or accompanied by `<base>.jsonc` (comments being exclusive to definitions) */
const jsonFile = async <A, I>(
	unit: Unit,
	base: string,
	forge: Pick<IndexForge, "blob">,
	schema: Schema.Schema<A, I>,
): Promise<Maybe<A>> => {
	const path = `${base}.json`;
	const file = unit.entries.get(path);
	if (
		typeof file === "undefined" ||
		unit.entries.has(`${base}.jsonc`) ||
		file.mode === MODE_SYMLINK
	) {
		return null;
	}

	let parsed: unknown;
	try {
		parsed = parseIndexJson(
			path,
			(await forge.blob(file.hash)).toString("utf-8"),
		);
	} catch {
		return null;
	}

	const decoded = Schema.decodeUnknownEither(schema)(parsed);
	return isLeft(decoded) ? null : decoded.right;
};

/** value file `<base>.json`, carrying its own source, holding `values` in place of a `value` when `multiple` */
const valueFile =
	(base: (unit: Unit) => string): Reader =>
	async (unit, forge) => {
		if (unit.multiple) {
			const decoded = await jsonFile(unit, base(unit), forge, TraitValues);
			return isSome(decoded)
				? { value: decoded.values, source: decoded.source }
				: null;
		}

		const decoded = await jsonFile(unit, base(unit), forge, TraitValue);
		return isSome(decoded) && typeof decoded.value !== "undefined"
			? decoded
			: null;
	};

/** link file `<trait>.json`, ids of the entities or traits linked (a single one unless `multiple`) along with their source, `null` when not of the trait's resource */
const linkFile: Reader = async (unit, forge) => {
	if (isNone(unit.resource)) {
		return null;
	}

	const uri = linkUriOf(unit.resource);
	if (unit.multiple) {
		const decoded = await jsonFile(
			unit,
			unit.path,
			forge,
			Schema.Struct({
				links: Schema.NonEmptyArray(uri),
				source: TraitValueSource,
			}),
		);
		return isSome(decoded)
			? { value: decoded.links.map(linkId), source: decoded.source }
			: null;
	}

	const decoded = await jsonFile(
		unit,
		unit.path,
		forge,
		Schema.Struct({ link: uri, source: TraitValueSource }),
	);
	return isSome(decoded)
		? { value: linkId(decoded.link), source: decoded.source }
		: null;
};

const readers: Record<Encoding, Reader> = {
	value: valueFile((unit) => unit.path),
	"multilingual-value": valueFile((unit) => `${unit.path}/${unit.language}`),
	link: linkFile,
};

type Change = {
	kind: EntityKind;
	id: string;
	trait: string;
	language: string | null;
	change: Diff;
	source: TraitValueSource;
};

type TraitChange = {
	kind: EntityKind;
	trait: string;
	/** `null` for `definition.jsonc`, `<code>` for `translations/<code>.json` */
	language: string | null;
	change: Diff;
};

/** what's indexed as of a commit, carried over to its successor */
export type IndexState = {
	definitions: Map<string, Definition>;
	translations: Map<string, Translation>;
	units: Map<string, Unit>;
};

/** trait file contents recorded in history, `language` is `null` for definitions */
export type Stored = {
	kind: string;
	trait: string;
	language: string | null;
	value: unknown;
};

/**
 * state as of a commit, from its tree and the trait files recorded in history as of it
 *
 * trait files lacking a well-formed record are tracked by blob alone
 */
export const restore = (
	entries: IndexForgeEntry[],
	stored: Stored[],
): IndexState => {
	const values = new Map(
		stored.map(({ kind, trait, language, value }) => [
			JSON.stringify([kind, trait, language]),
			value,
		]),
	);

	const known = new Map<string, Definition>();
	for (const [key, file] of definitions(entries)) {
		const value = values.get(JSON.stringify([file.kind, file.trait, null]));
		let parsed: unknown;
		if (typeof value === "string") {
			try {
				parsed = parseIndexJson("definition.jsonc", value);
			} catch {}
		}
		const l = encoding(parsed);
		known.set(key, {
			...file,
			valid:
				isNone(l) || typeof value !== "string"
					? null
					: { value, encoding: l, ...shape(parsed) },
		});
	}

	const translated = new Map<string, Translation>();
	for (const [key, file] of translations(entries)) {
		const value = values.get(key);
		translated.set(key, {
			...file,
			valid: typeof value === "undefined" ? null : { value },
		});
	}

	return {
		definitions: known,
		translations: translated,
		units: expand(group(entries), known).units,
	};
};

/**
 * diffs a commit against the state as of its parent
 *
 * `missing` holds `<kind>/<trait>` of values skipped for lacking a definition
 */
export const advance = async (
	state: IndexState,
	commit: Pick<IndexForgeCommit, "hash">,
	entries: IndexForgeEntry[],
	forge: Pick<IndexForge, "blob">,
): Promise<{
	state: IndexState;
	traits: TraitChange[];
	changes: Change[];
	missing: Set<string>;
}> => {
	// `undefined` when malformed or ambiguous
	const json = async (file: {
		path: Maybe<string>;
		hash: string;
	}): Promise<{ text: string; value: unknown } | undefined> => {
		if (isNone(file.path)) {
			return undefined;
		}

		try {
			const text = (await forge.blob(file.hash)).toString("utf-8");
			return { text, value: parseIndexJson(file.path, text) };
		} catch {
			return undefined;
		}
	};

	const defined = await track(
		state.definitions,
		definitions(entries),
		async (file) => {
			const parsed = await json(file);
			const l = typeof parsed === "undefined" ? null : encoding(parsed.value);
			if (isNone(l) || typeof parsed === "undefined") {
				logger.warn(`malformed trait definition <${file.kind}/${file.trait}>`, {
					commit: commit.hash,
					kind: file.kind,
					trait: file.trait,
				});
				return null;
			}

			return {
				value: parsed.text,
				encoding: l,
				...shape(parsed.value),
			};
		},
	);

	const translated = await track(
		state.translations,
		translations(entries),
		async (file) => {
			const parsed = await json(file);
			if (typeof parsed === "undefined") {
				logger.warn(
					`malformed trait translation <${file.kind}/${file.trait}/${file.language}>`,
					{
						commit: commit.hash,
						kind: file.kind,
						trait: file.trait,
						language: file.language,
					},
				);
				return null;
			}

			return { value: parsed.value };
		},
	);

	const traits: TraitChange[] = [
		...defined.diffs.map(({ file, diff }) => ({
			kind: file.kind,
			trait: file.trait,
			language: null,
			change: diff,
		})),
		...translated.diffs.map(({ file, diff }) => ({
			kind: file.kind,
			trait: file.trait,
			language: file.language,
			change: diff,
		})),
	];

	const { units, missing } = expand(group(entries), defined.tracked);

	// changes of vanished traits aren't sourced from trait files
	const community: TraitValueSource = { kind: "community" };

	const changes: Change[] = [];
	// collected upfront so that reads are logged against their count, diffing against an empty baseline reading every value
	const changed = [...new Set([...state.units.keys(), ...units.keys()])].filter(
		(key) => {
			const before = state.units.get(key);
			const after = units.get(key);
			return !(
				typeof before !== "undefined" &&
				typeof after !== "undefined" &&
				before.encoding === after.encoding &&
				before.multiple === after.multiple &&
				before.entries.size === after.entries.size &&
				[...after.entries].every(([path, entry]) => {
					const other = before.entries.get(path);
					return other?.mode === entry.mode && other.hash === entry.hash;
				})
			);
		},
	);
	const reads = changed.filter((key) => units.has(key)).length;
	let read = 0;

	for (const key of changed) {
		const before = state.units.get(key);
		const after = units.get(key);

		if (typeof after === "undefined") {
			// biome-ignore lint/style/noNonNullAssertion: either side is present
			const { kind, id, trait, language } = before!;
			changes.push({
				kind,
				id,
				trait,
				language,
				change: { kind: "removed" },
				source: community,
			});
			continue;
		}

		const materialized = await readers[after.encoding](after, forge);

		read += 1;
		logger.debug(`read value <${read}/${reads}> of commit <${commit.hash}>`, {
			commit: commit.hash,
			position: read,
			count: reads,
		});

		if (isNone(materialized)) {
			logger.warn(`malformed trait value <${after.path}>`, {
				commit: commit.hash,
				path: after.path,
				language: after.language,
				encoding: after.encoding,
			});
			continue;
		}

		changes.push({
			kind: after.kind,
			id: after.id,
			trait: after.trait,
			language: after.language,
			change: {
				kind: typeof before === "undefined" ? "added" : "modified",
				value: materialized.value,
			},
			source: materialized.source,
		});
	}

	return {
		state: {
			definitions: defined.tracked,
			translations: translated.tracked,
			units,
		},
		traits,
		changes,
		missing,
	};
};

/** latest indexed commit, as read by {@link ServiceIndex.latest} */
const IndexLatestSealedSymbol = Symbol("IndexLatestSealedSymbol");

const IndexPulledSealedSymbol = Symbol("IndexPulledSealedSymbol");

type IndexHistory = Maybe<{ hash: string; sequence: number }>;

export type IndexLatest = Readonly<{
	[IndexLatestSealedSymbol]: IndexHistory;
}>;

type IndexPulledInner = Readonly<{
	/** latest indexed commit pulling departed from */
	latest: IndexHistory;
	head: string;
	/** last indexed commit still reachable from head */
	base: IndexHistory;
	/** history past `base` is no longer reachable from head */
	rewritten: boolean;
	/** oldest first */
	commits: {
		hash: string;
		createdAt: number;
		author: string | null;
		traits: TraitChange[];
		changes: Change[];
	}[];
}>;

/** unindexed state of the tracked branch, as fetched by {@link ServiceIndex.pull} */
export type IndexPulled = Readonly<{
	[IndexPulledSealedSymbol]: IndexPulledInner;
}>;

@Injectable()
export class ServiceIndex implements OnApplicationBootstrap {
	/** in-flight {@link request} */
	private syncing: Promise<void> | undefined;
	/** requested while syncing → sync once more */
	private pending = false;
	/** blobs of the tree latest pulled up to, by path, likely the base of the next pull → diffed against rather than listed again */
	private listing: Maybe<{
		tree: string;
		files: ReadonlyMap<string, IndexForgeEntry>;
	}> = null;

	constructor(
		@Inject(DatabaseIndex) private readonly db: IDatabaseSwappable<"index">,
		/** unconfigured → nothing to index */
		@Inject(IndexForge) private readonly forge: Maybe<IndexForge>,
	) {}

	async onApplicationBootstrap(): Promise<void> {
		if (!(await this.available())) {
			logger.warn("index not seeded, unavailable");
			return;
		}

		// commits pushed while down
		void this.request();
	}

	/** walking a repository from scratch takes too many requests, required a seeded index */
	async available(): Promise<boolean> {
		return isSome(await this.db.run(getHistoryLatest.bind.anonymous([])));
	}

	/** schedules {@link sync}, requests arriving while one is in flight collapse into a single follow-up */
	request(): Promise<void> {
		if (typeof this.syncing !== "undefined") {
			if (!this.pending) {
				logger.debug("sync requested while syncing, following up");
			}
			this.pending = true;
			return this.syncing;
		}

		logger.info("sync requested");
		this.syncing = (async () => {
			const start = hrtime.bigint();
			let rounds = 0;
			let failed = 0;
			// whether the index is up to date rests on the last round alone
			let succeeded = false;
			try {
				do {
					this.pending = false;
					rounds += 1;
					try {
						await this.sync();
						succeeded = true;
					} catch (error) {
						failed += 1;
						succeeded = false;
						logger.error("error syncing index", { error });
						console.error(error);
					}
				} while (this.pending);
			} finally {
				this.syncing = undefined;
				const took = hrtime.bigint() - start;
				const over = `<${rounds}> round${rounds === 1 ? "" : "s"}`;
				if (succeeded) {
					logger.info(`synced in ${formatNs(took)}s over ${over}`, {
						took,
						rounds,
						failed,
					});
				} else {
					logger.error(`sync failed after ${formatNs(took)}s over ${over}`, {
						took,
						rounds,
						failed,
					});
				}
			}
		})();

		return this.syncing;
	}

	/**
	 * appends commits on the first-parent chain of the tracked branch to `history`, and rebuilds head from it
	 *
	 * history no longer reachable from the branch (force push) is discarded and walked anew
	 */
	async sync(): Promise<void> {
		while (true) {
			const pulled = await this.pull(await this.latest());
			if (isNone(pulled) || (await this.apply(pulled))) {
				return;
			}
		}
	}

	/** latest indexed commit, {@link apply} only proceeds while it remains the latest */
	async latest(): Promise<IndexLatest> {
		return {
			[IndexLatestSealedSymbol]: await this.db.run(
				getHistoryLatest.bind.anonymous([]),
			),
		};
	}

	/** fetches commits of the tracked branch not yet indexed past `latest`, `null` when there's nothing to apply */
	async pull(latest: IndexLatest): Promise<Maybe<IndexPulled>> {
		if (isNone(this.forge)) {
			return null;
		}
		const forge = memoize(this.forge);

		const head = await forge.head();
		logger.debug(`pulling up to head <${head}>`, { head });

		const inner = latest[IndexLatestSealedSymbol];

		// unindexed commits from head down to the first indexed one, newest first
		const chain: IndexForgeCommit[] = [];
		// tree of `base` when walked down to
		let tree: Maybe<string> = null;
		// checked upfront, as walking ancestry may involve requests
		let base: Maybe<{ hash: string; sequence: number }> = await this.db.run(
			getHistory.bind.named({ hash: head }),
		);
		if (isNone(base)) {
			const walking = hrtime.bigint();
			for await (const commit of forge.ancestry(head)) {
				base = await this.db.run(getHistory.bind.named({ hash: commit.hash }));
				if (isSome(base)) {
					logger.debug(
						`walked <${chain.length}> unindexed commits down to <${commit.hash}> in ${since(walking)}s`,
						{ base: commit.hash, count: chain.length },
					);
					tree = commit.tree;
					break;
				}

				chain.push(commit);
				if (chain.length % 100 === 0) {
					logger.debug(
						`walked <${chain.length}> unindexed commits so far, at <${commit.hash}>`,
						{ commit: commit.hash, count: chain.length },
					);
				}
			}

			if (isNone(base)) {
				logger.debug(
					`walked <${chain.length}> commits in ${since(walking)}s, none indexed, diffing from scratch`,
					{ count: chain.length },
				);
			}
		}

		// anything indexed past `base` is no longer reachable from head
		const rewritten = isSome(inner) && inner.hash !== base?.hash;
		if (!rewritten && chain.length === 0) {
			logger.debug(`index up to date at <${head}>`, { head });
			return null;
		}

		if (rewritten) {
			logger.info(`history rewritten, discarding past <${base?.hash ?? "-"}>`, {
				head,
				base: base?.hash,
				latest: inner.hash,
			});
		}

		// definitions and translations as of `base` are read from history rather than fetched
		const stored: Stored[] = [];
		if (isSome(base)) {
			for await (const row of this.db.run(
				getHistoryTraits.bind.named({ sequence: base.sequence }),
			)) {
				// definitions yield jsonc as authored, translations json text
				if (typeof row.value === "string") {
					stored.push({
						kind: row.entity_kind,
						trait: row.trait,
						language: row.language,
						value: isSome(row.language) ? JSON.parse(row.value) : row.value,
					});
				}
			}
		}

		// blobs as of the commit diffed last, by path, starting out at `base`
		// trees are content-addressed → the listing kept is never stale, copied as pulls may be discarded
		let files = new Map<string, IndexForgeEntry>();
		if (isSome(tree)) {
			if (this.listing?.tree === tree) {
				files = new Map(this.listing.files);
				logger.debug(`carried over <${files.size}> blobs of <${base?.hash}>`, {
					base: base?.hash,
					count: files.size,
				});
			} else {
				const listing = hrtime.bigint();
				for (const entry of await forge.tree(tree)) {
					files.set(entry.path, entry);
				}
				logger.debug(
					`listed <${files.size}> blobs of <${base?.hash}> in ${since(listing)}s`,
					{ base: base?.hash, count: files.size },
				);
			}
		}

		let state = restore([...files.values()], stored);

		// undefined traits, warned about once per pull
		const warned = new Set<string>();

		const commits: IndexPulledInner["commits"] = [];

		// tree `files` holds the blobs of, none from scratch
		let previous = tree;
		for (const [idx, commit] of chain.toReversed().entries()) {
			const advancing = hrtime.bigint();
			let changed: number;
			if (isNone(previous)) {
				files = new Map(
					(await forge.tree(commit.tree)).map((entry) => [entry.path, entry]),
				);
				changed = files.size;
			} else {
				const changes = await forge.diff(previous, commit.tree);
				for (const { path, after } of changes) {
					if (isNone(after)) {
						files.delete(path);
					} else {
						files.set(path, { path, ...after });
					}
				}
				changed = changes.length;
			}
			previous = commit.tree;

			const entries = [...files.values()];
			const step = await advance(state, commit, entries, forge);
			logger.debug(
				`diffed commit <${idx + 1}/${chain.length}> <${commit.hash}> (<${changed}> of <${entries.length}> blobs changed, <${step.traits.length}> trait / <${step.changes.length}> value changes) in ${since(advancing)}s`,
				{
					commit: commit.hash,
					position: idx + 1,
					count: chain.length,
					changed,
					blobs: entries.length,
					traits: step.traits.length,
					changes: step.changes.length,
				},
			);

			for (const trait of step.missing) {
				if (!warned.has(trait)) {
					warned.add(trait);
					logger.warn(`values of undefined trait <${trait}> are skipped`, {
						commit: commit.hash,
						trait,
					});
				}
			}

			commits.push({
				hash: commit.hash,
				createdAt: commit.createdAt,
				author: isSome(commit.author) ? JSON.stringify(commit.author) : null,
				traits: step.traits,
				changes: step.changes,
			});

			state = step.state;
		}

		if (isSome(previous)) {
			this.listing = { tree: previous, files };
		}

		return {
			[IndexPulledSealedSymbol]: {
				latest: inner,
				head,
				base,
				rewritten,
				commits,
			},
		};
	}

	/**
	 * writes pulled commits to `history`, and materializes head from it
	 *
	 * `false` when history changed since pulling (e.g. another instance indexed in the meantime), nothing is written then
	 */
	async apply(pulled: IndexPulled): Promise<boolean> {
		const { latest, head, base, rewritten, commits } =
			pulled[IndexPulledSealedSymbol];

		const act = (db: IDatabase<"index">) =>
			db.begin("w", async (t) => {
				const current = await t.run(getHistoryLatest.bind.anonymous([]));
				if (current?.hash !== latest?.hash) {
					return false;
				}

				const writing = hrtime.bigint();

				// head is derived from history in its entirety
				// cleared upfront, as it references history about to be discarded
				for (const query of Object.values(headDelete)) {
					await t.run(query.bind.anonymous([]));
				}

				if (rewritten) {
					await t.run(
						deleteHistorySucceeding.bind.named({
							sequence: base?.sequence ?? 0,
						}),
					);
				}

				let sequence = base?.sequence ?? 0;
				for (const commit of commits) {
					sequence += 1;

					await t.run(
						insertHistory.bind.named({
							hash: commit.hash,
							sequence,
							createdAt: commit.createdAt,
						}),
					);

					for (const trait of commit.traits) {
						const row = {
							id: randomUUID(),
							historyHash: commit.hash,
							entityKind: trait.kind,
							trait: trait.trait,
							change: JSON.stringify(trait.change),
							author: commit.author,
						};
						await t.run(
							isSome(trait.language)
								? insertHistoryChangeTraitTranslation.bind.named({
										...row,
										language: trait.language,
									})
								: insertHistoryChangeTraitDefinition.bind.named(row),
						);
					}

					for (const change of commit.changes) {
						await t.run(
							insertHistoryChangeEntity.bind.named({
								id: randomUUID(),
								historyHash: commit.hash,
								entityKind: change.kind,
								entityId: change.id,
								trait: change.trait,
								language: change.language,
								change: JSON.stringify(change.change),
								author: commit.author,
								source: JSON.stringify(change.source),
							}),
						);
					}
				}
				logger.debug(
					`wrote <${commits.length}> commits to history in ${since(writing)}s, rebuilding head`,
					{ count: commits.length },
				);

				const rebuilding = hrtime.bigint();
				for (const query of [
					insertHeadTraitDefinition,
					insertHeadTraitTranslation,
					...HEAD_ENTITY_INSERTS,
				]) {
					await t.run(query.bind.anonymous([]));
				}
				logger.debug(`rebuilt head in ${since(rebuilding)}s`);

				return true;
			});

		// copying requires the database not to be written to, writes landing between copying and swapping would be lost
		const applied = await exclusively(this.db, async () => {
			// discarded unless swapped in
			await using generation = await this.db.copy();
			await generation.spawn();
			if (!(await act(generation))) {
				return false;
			}
			await this.db.swap(generation);
			return true;
		});

		if (!applied) {
			logger.info(`history changed since pulling <${head}>, skipped`, {
				head,
				latest: latest?.hash,
			});
			return false;
		}

		logger.info(`indexed <${commits.length}> commits up to <${head}>`, {
			head,
			count: commits.length,
			rewritten,
		});
		return true;
	}
}
