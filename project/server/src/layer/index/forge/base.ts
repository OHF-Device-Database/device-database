import type { Maybe } from "../../../type/maybe.ts";

/** e.g. `{ kind: "github", id: 1 }` */
export type IndexForgeAuthor = { kind: string; id: string | number };

export type IndexForgeCommit = {
	hash: string;
	tree: string;
	/** seconds since epoch */
	createdAt: number;
	author: Maybe<IndexForgeAuthor>;
};

/** blob within a tree, directories are implied by their contents */
export type IndexForgeEntry = { path: string; mode: string; hash: string };

/** blob differing between two trees, `null` on the side lacking it */
export type IndexForgeChange = {
	path: string;
	before: Maybe<Omit<IndexForgeEntry, "path">>;
	after: Maybe<Omit<IndexForgeEntry, "path">>;
};

/** read access to the repository an index is built from */
export const IndexForge = Symbol("IndexForge");
export interface IndexForge {
	/** hash of the tracked branch tip */
	head(): Promise<string>;
	/** first-parent ancestry of `hash` including itself, newest first */
	ancestry(hash: string): AsyncIterable<IndexForgeCommit>;
	/** blobs of a tree, recursively */
	tree(hash: string): Promise<IndexForgeEntry[]>;
	/** blobs differing between trees `from` and `to`, recursively */
	diff(from: string, to: string): Promise<IndexForgeChange[]>;
	blob(hash: string): Promise<Buffer>;
}

/** changes between listings of two trees, for forges listing trees cheaply */
export const changes = (
	before: IndexForgeEntry[],
	after: IndexForgeEntry[],
): IndexForgeChange[] => {
	const remaining = new Map(before.map((entry) => [entry.path, entry]));

	const changed: IndexForgeChange[] = [];
	for (const { path, mode, hash } of after) {
		const previous = remaining.get(path);
		remaining.delete(path);
		if (previous?.mode === mode && previous.hash === hash) {
			continue;
		}

		changed.push({
			path,
			before:
				typeof previous === "undefined"
					? null
					: { mode: previous.mode, hash: previous.hash },
			after: { mode, hash },
		});
	}
	for (const { path, mode, hash } of remaining.values()) {
		changed.push({ path, before: { mode, hash }, after: null });
	}

	return changed;
};

/** caches blobs for the lifetime of the returned forge, they're content-addressed → never stale */
export const memoize = (forge: IndexForge): IndexForge => {
	const blobs = new Map<string, Promise<Buffer>>();

	return {
		head: () => forge.head(),
		ancestry: (hash) => forge.ancestry(hash),
		tree: (hash) => forge.tree(hash),
		diff: (from, to) => forge.diff(from, to),
		blob: (hash) => {
			let pending = blobs.get(hash);
			if (typeof pending === "undefined") {
				pending = forge.blob(hash);
				blobs.set(hash, pending);
			}

			return pending;
		},
	};
};
