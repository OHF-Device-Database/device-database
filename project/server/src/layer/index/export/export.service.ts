import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { Schema } from "effect";
import { isLeft } from "effect/Either";
import type { RootNode } from "jsonc-morph";

import { logger as parentLogger } from "../../../logger.ts";
import {
	getExportDevices,
	getExportHeadBrands,
	getExportHeadCategories,
	getExportHeadDevices,
	getExportHeadTraitDefinitions,
	getExportHeadTraitTranslations,
} from "../../../service/database/query/index/export-get.ts";
import { isNone, isSome } from "../../../type/maybe.ts";
import { interleaved } from "../../../utility/interleaved.ts";
import { DatabaseIndex } from "../../database/database.module.ts";
import {
	encoding,
	TraitDefinition,
	TraitValueSource,
} from "../index.service.ts";
import { parseIndexJsonTree } from "../json.ts";
import {
	categoryDirectory,
	type LinkResource,
	linkUri,
	locate,
	shard,
	traitOf,
} from "../locate.ts";
import { IndexExportCorrelateCategory } from "./correlate/category.ts";
import { ServiceIndexExportCorrelateDcl } from "./correlate/dcl.service.ts";
import { IndexExportDeviceAccessor } from "./derive/accessor.ts";
import { IndexExportDeriveDcl } from "./derive/dcl.ts";
import { IndexExportDeriveDevice } from "./derive/device.ts";
import { IndexExportDeriveIntegration } from "./derive/integration.ts";
import { IndexExportTraitValueLookup } from "./lookup.ts";
import { IndexExportTree, type ReadonlyIndexExportTree } from "./tree.ts";

import type { IDatabase } from "../../../service/database/index.ts";

const logger = parentLogger.child({ label: "index-export" });

export type IndexExportOptions = {
	/** partial data tree of trait definitions and categories, see {@link ServiceIndexExport.fromTree} */
	seed?: ReadonlyIndexExportTree | undefined;
	/** also export entities / traits that are already present in the index */
	reexport?: boolean | undefined;
};

export type IndexExportStats = {
	/** source → count of exported traits of entities, `malformed` for values and links lacking a well-formed one */
	traits: ReadonlyMap<string, number>;
};

const Sourced = Schema.Struct({ source: TraitValueSource });

export class IndexExportTreeMalformedError extends Error {
	constructor(
		public path: string,
		cause: unknown,
	) {
		super(
			`malformed '${path}': ${cause instanceof Error ? cause.message : String(cause)}`,
			{ cause },
		);
		Object.setPrototypeOf(this, IndexExportTreeMalformedError.prototype);
	}
}

const ENTITY_KINDS = new Map([
	["brands", "brand"],
	["categories", "category"],
	["devices", "device"],
]);

@Injectable()
export class ServiceIndexExport {
	constructor(
		@Inject(DatabaseIndex) private readonly db: IDatabase<"index">,
		@Inject(ServiceIndexExportCorrelateDcl)
		private readonly dcl: ServiceIndexExportCorrelateDcl,
	) {}

	static async fromTree(directory: string): Promise<IndexExportTree> {
		const entries = new IndexExportTree();

		const dirents = (
			await readdir(directory, { recursive: true, withFileTypes: true })
		).map((dirent) => {
			const absolute = join(dirent.parentPath, dirent.name);
			return {
				dirent,
				absolute,
				path: relative(directory, absolute).split(sep).join("/"),
			};
		});

		// recursive `readdir` descends into symlinked directories, files below them would escape the tree
		const links = new Set(
			dirents
				.filter(({ dirent }) => dirent.isSymbolicLink())
				.map(({ path }) => path),
		);

		for (const { dirent, absolute, path } of dirents) {
			const segments = path.split("/");
			if (
				(segments[0] !== "traits" && segments[0] !== "entities") ||
				segments.some((_, idx) => links.has(segments.slice(0, idx).join("/")))
			) {
				continue;
			}

			if (
				!dirent.isFile() ||
				(!dirent.name.endsWith(".json") && !dirent.name.endsWith(".jsonc"))
			) {
				continue;
			}

			// definitions are `.jsonc`, everything else `.json`
			if (
				/^traits\/[^/]+\/[^/]+\/definition\.jsonc?$/.test(path) !==
				dirent.name.endsWith(".jsonc")
			) {
				throw new IndexExportTreeMalformedError(
					path,
					new Error("definitions are to be `.jsonc`, other files `.json`"),
				);
			}

			const text = await readFile(absolute, "utf-8");
			let content: RootNode;
			try {
				content = parseIndexJsonTree(path, text);
			} catch (e) {
				throw new IndexExportTreeMalformedError(path, e);
			}

			entries.set(path, { content });
		}

		return entries;
	}

	/** index as of head, values carrying the source of the change that last set them */
	async fromIndex(): Promise<IndexExportTree> {
		const entries = new IndexExportTree();
		const file = (path: string, value: unknown) =>
			entries.set(path, {
				content: parseIndexJsonTree(
					path,
					`${JSON.stringify(value, null, 2)}\n`,
				),
			});

		const directories = new Map(
			// swapped around
			[...ENTITY_KINDS].map(([directory, kind]) => [kind, directory]),
		);
		const trait = (kind: string, trait: string) =>
			`traits/${directories.get(kind) ?? kind}/${trait}`;

		// kind → trait → how values are encoded, malformed definitions don't encode any
		const definitions = new Map<
			string,
			Map<
				string,
				| { encoding: "value" | "multilingual-value"; multiple: boolean }
				| { encoding: "link"; resource: LinkResource; multiple: boolean }
			>
		>();
		for await (const row of this.db.run(
			getExportHeadTraitDefinitions.bind.named({}),
		)) {
			// retained as authored
			const path = `${trait(row.entity_kind, row.trait)}/definition.jsonc`;
			const content = parseIndexJsonTree(path, row.value);
			entries.set(path, { content });

			// erased to json to infer encoding of trait values
			const decoded = Schema.decodeUnknownEither(TraitDefinition)(
				content.toValue(),
			);
			if (isLeft(decoded)) {
				continue;
			}

			const l = encoding(decoded.right);
			const multiple = decoded.right.pattern?.multiple === true;
			let definition;
			switch (l) {
				case null:
					continue;
				case "value":
				case "multilingual-value":
					definition = { encoding: l, multiple };
					break;
				case "link": {
					const { resource } = decoded.right;
					// link encodings imply an internal resource
					if (resource?.type !== "internal") {
						throw new Error(`unresolvable resource of <${row.trait}>`);
					}
					definition = { encoding: l, resource: resource.id, multiple };
					break;
				}
			}

			const bucket = definitions.get(row.entity_kind);
			if (typeof bucket === "undefined") {
				definitions.set(row.entity_kind, new Map([[row.trait, definition]]));
			} else {
				bucket.set(row.trait, definition);
			}
		}

		for await (const row of this.db.run(
			getExportHeadTraitTranslations.bind.named({}),
		)) {
			file(
				`${trait(row.entity_kind, row.trait)}/translations/${row.language}.json`,
				JSON.parse(row.value),
			);
		}

		const tagged = async function* <R>(
			rows: AsyncIterable<R>,
			kind: string,
			root: (row: R) => string,
		) {
			for await (const row of rows) {
				yield { ...row, kind, root: root(row) };
			}
		};

		for await (const row of interleaved([
			tagged(this.db.run(getExportHeadBrands.bind.named({})), "brand", (row) =>
				shard("brands", row.id),
			),
			tagged(
				this.db.run(getExportHeadDevices.bind.named({})),
				"device",
				(row) => shard("devices", row.id),
			),
			tagged(
				this.db.run(getExportHeadCategories.bind.named({})),
				"category",
				(row) => categoryDirectory(row.id),
			),
		])) {
			const definition = definitions.get(row.kind)?.get(row.trait);
			// definitions removed since, or malformed
			if (typeof definition === "undefined") {
				continue;
			}

			const path = `${row.root}/${row.trait}`;
			const value = JSON.parse(row.value);
			const source = JSON.parse(row.source);
			const contents = definition.multiple
				? { values: value, source }
				: { value, source };

			switch (definition.encoding) {
				case "value":
					file(`${path}.json`, contents);
					break;
				case "multilingual-value":
					if (isSome(row.language)) {
						file(`${path}/${row.language}.json`, contents);
					}
					break;
				case "link": {
					const { resource } = definition;
					file(
						`${path}.json`,
						definition.multiple
							? {
									links: (Array.isArray(value) ? value : []).map((id) =>
										linkUri(resource, String(id)),
									),
									source,
								}
							: { link: linkUri(resource, String(value)), source },
					);
					break;
				}
			}
		}

		return entries;
	}

	/** maps derived devices onto the repository tree, optionally with seed for tree */
	async export({
		seed = new IndexExportTree(),
		reexport = false,
	}: IndexExportOptions = {}): Promise<{
		entries: IndexExportTree;
		stats: IndexExportStats;
	}> {
		const additions = new IndexExportTree(seed);

		// indexed wins over the seed
		const indexed = await this.fromIndex();
		const lookup = new IndexExportTraitValueLookup(
			indexed.merge(additions, "add-entities"),
		);

		const integration = new IndexExportDeriveIntegration(
			IndexExportCorrelateCategory.fromLookup(lookup),
		);
		const dcl = new IndexExportDeriveDcl(lookup, await this.dcl.load());

		let count = 0;
		for await (const device of this.db.run(getExportDevices.bind.named({}))) {
			// already indexed, or seeded
			if (!reexport && isSome(lookup.root("device", device.id))) {
				continue;
			}

			const accessor = new IndexExportDeviceAccessor(device);
			const merged = IndexExportDeriveDevice.traits(accessor)
				?.merge(integration.traits(device.id, device.integration), "add-traits")
				?.merge(dcl.traits(accessor), "replace-traits");
			if (typeof merged === "undefined") {
				continue;
			}

			count++;

			for (const [path, node] of merged) {
				// brands are shared across devices, the first one seen names it
				if (!additions.has(path)) {
					additions.set(path, node);
				}
			}
		}

		logger.debug(`exported <${count}> devices`, { count, indexed: reexport });

		// entities and trait definitions already indexed are left out, as is the index itself
		const entries = reexport
			? additions
			: new IndexExportTree(
					[...indexed.merge(additions, "add-entities")].filter(
						([path]) => !indexed.has(path),
					),
				);

		// gather stats
		// source → traits of entities, translated traits count once per source
		const sources = new Map<string, Set<string>>();
		for (const [path, node] of entries) {
			const located = locate(path);
			const trait = isSome(located) ? traitOf(located.rest) : null;
			if (isNone(located) || isNone(trait)) {
				continue;
			}

			const decoded = Schema.decodeUnknownEither(Sourced)(
				node.content.toValue(),
			);
			const source = isLeft(decoded)
				? "malformed"
				: decoded.right.source.kind === "database"
					? `database/${decoded.right.source.value}`
					: decoded.right.source.kind;

			const unit = `${located.root}/${trait}`;
			const bucket = sources.get(source);
			if (typeof bucket === "undefined") {
				sources.set(source, new Set([unit]));
			} else {
				bucket.add(unit);
			}
		}

		return {
			entries,
			stats: {
				traits: new Map(
					[...sources].map(([source, units]) => [source, units.size]),
				),
			},
		};
	}
}
