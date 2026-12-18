import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { RootNode } from "jsonc-morph";

import { isSome } from "../../../type/maybe.ts";
import { locate, traitOf } from "../locate.ts";

/** file of the repository tree, contents retain comments and formatting */
export type IndexExportNode = Readonly<{ content: RootNode }>;

export class IndexExportTreeConflictError extends Error {
	constructor(public path: string) {
		super(`'${path}' conflicts with a present node`);
		Object.setPrototypeOf(this, IndexExportTreeConflictError.prototype);
	}
}

export class IndexExportTreeAmbiguousError extends Error {
	constructor(public path: string) {
		super(`both '${path}.json' and '${path}.jsonc' present`);
		Object.setPrototypeOf(this, IndexExportTreeAmbiguousError.prototype);
	}
}

/** nodes by path relative to the tree's root, paths that can't coexist on a filesystem are rejected */
export class IndexExportTree extends Map<string, IndexExportNode> {
	/** ancestors of present nodes */
	private readonly directories = new Set<string>();

	constructor(entries: Iterable<readonly [string, IndexExportNode]> = []) {
		// `Map` populates through `set` before fields are initialized
		super();
		for (const [path, node] of entries) {
			this.set(path, node);
		}
	}

	private static ancestors(path: string): string[] {
		const segments = path.split("/");
		return segments
			.slice(1)
			.map((_, idx) => segments.slice(0, idx + 1).join("/"));
	}

	/** directory of the entity or trait definition a path belongs to, the path itself otherwise */
	private static unit(path: string): string {
		const located = locate(path);
		if (isSome(located)) {
			return located.root;
		}

		const segments = path.split("/");
		return segments[0] === "traits" && segments.length > 3
			? segments.slice(0, 3).join("/")
			: path;
	}

	/** trait a path belongs to (`<trait>.json` and `<trait>/…` alike), either of an entity or a trait definition, the path itself otherwise */
	private static trait(path: string): string {
		const located = locate(path);
		if (isSome(located)) {
			const trait = traitOf(located.rest);
			return isSome(trait) ? `${located.root}/${trait}` : located.root;
		}

		const segments = path.split("/");
		return segments[0] === "traits" && segments.length > 3
			? segments.slice(0, 3).join("/")
			: path;
	}

	/**
	 * new tree of this tree's nodes, with those of `other` applied on top
	 *
	 * - `replace-traits`
	 *	 traits of `other` replace present ones as a whole, e.g. `<trait>/de.json` is dropped when `other` holds `<trait>/en.json` only
	 * - `add-entities`
	 *	 only entities and trait definitions not present in this tree are applied
	 * - `add-traits`
	 *	 as `add-entities`, but traits of entities present in this tree are applied as well when the entity doesn't carry them yet.
	 *	 additional translation values are not added (e.g. `<trait>/de.json` isn't applied when this tree holds `<trait>/en.json`)
	 */
	merge(
		other: ReadonlyIndexExportTree,
		mode: "replace-traits" | "add-entities" | "add-traits",
	): IndexExportTree {
		switch (mode) {
			case "replace-traits": {
				const replaced = new Set([...other.keys()].map(IndexExportTree.trait));
				const merged = new IndexExportTree(
					[...this].filter(([path]) => {
						const stem = /^(.*)\.jsonc?$/.exec(path)?.[1];
						return !(
							replaced.has(IndexExportTree.trait(path)) ||
							// paths outside of traits conflicting on the filesystem
							other.isDirectory(path) ||
							IndexExportTree.ancestors(path).some((ancestor) =>
								other.has(ancestor),
							) ||
							(typeof stem !== "undefined" &&
								(other.has(`${stem}.json`) || other.has(`${stem}.jsonc`)))
						);
					}),
				);
				for (const [path, node] of other) {
					merged.set(path, node);
				}

				return merged;
			}
			case "add-entities":
			case "add-traits": {
				const unit =
					mode === "add-entities"
						? IndexExportTree.unit
						: IndexExportTree.trait;

				const merged = new IndexExportTree(this);
				const present = new Set([...this.keys()].map(unit));
				for (const [path, node] of other) {
					if (!present.has(unit(path))) {
						merged.set(path, node);
					}
				}

				return merged;
			}
		}
	}

	/** writes nodes below `directory`, inverse of `ServiceIndexExport.fromTree` */
	async write(directory: string): Promise<void> {
		for (const [path, node] of this) {
			const absolute = join(directory, path);
			await mkdir(dirname(absolute), { recursive: true });
			await writeFile(absolute, node.content.toString());
		}
	}

	/** whether `path` is an ancestor of present nodes */
	isDirectory(path: string): boolean {
		return this.directories.has(path);
	}

	override set(path: string, node: IndexExportNode): this {
		const ancestors = IndexExportTree.ancestors(path);
		if (
			this.has(path) ||
			this.directories.has(path) ||
			ancestors.some((ancestor) => this.has(ancestor))
		) {
			throw new IndexExportTreeConflictError(path);
		}

		const stem = /^(.*)\.jsonc?$/.exec(path)?.[1];
		if (
			typeof stem !== "undefined" &&
			(this.has(`${stem}.json`) || this.has(`${stem}.jsonc`))
		) {
			throw new IndexExportTreeAmbiguousError(stem);
		}

		super.set(path, node);
		for (const ancestor of ancestors) {
			this.directories.add(ancestor);
		}

		return this;
	}

	override delete(path: string): boolean {
		const deleted = super.delete(path);
		if (deleted) {
			this.directories.clear();
			for (const present of this.keys()) {
				for (const ancestor of IndexExportTree.ancestors(present)) {
					this.directories.add(ancestor);
				}
			}
		}

		return deleted;
	}

	override clear(): void {
		super.clear();
		this.directories.clear();
	}
}

/** {@link IndexExportTree} without the methods modifying it, those deriving a new tree (e.g. `merge`) remain */
export type ReadonlyIndexExportTree = Omit<
	IndexExportTree,
	"set" | "delete" | "clear"
>;
