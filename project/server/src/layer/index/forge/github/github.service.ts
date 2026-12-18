import { createHmac, timingSafeEqual } from "node:crypto";

import { Schema } from "effect";

import { logger as parentLogger } from "../../../../logger.ts";
import {
	IndexForgeGitHubClient,
	type IndexForgeGitHubFetch,
} from "./client.ts";

import type { Config } from "../../../config/config.module.ts";
import type {
	IndexForge,
	IndexForgeChange,
	IndexForgeCommit,
	IndexForgeEntry,
} from "../base.ts";

export type IndexForgeGitHubConfig = NonNullable<Config["index"]["github"]>;

const logger = parentLogger.child({ label: "index" });

export class IndexGitHubTreeTruncatedError extends Error {
	constructor(public hash: string) {
		super(`tree <${hash}> holds more entries than github lists`);
		Object.setPrototypeOf(this, IndexGitHubTreeTruncatedError.prototype);
	}
}

const GitHubRef = Schema.Struct({
	object: Schema.Struct({ sha: Schema.String }),
});

const GitHubCommit = Schema.Struct({
	sha: Schema.String,
	commit: Schema.Struct({
		tree: Schema.Struct({ sha: Schema.String }),
		committer: Schema.Struct({ date: Schema.String }),
	}),
	// absent when the commit email isn't linked to an account
	author: Schema.NullOr(Schema.Struct({ id: Schema.optional(Schema.Number) })),
	parents: Schema.Array(Schema.Struct({ sha: Schema.String })),
});
type GitHubCommit = typeof GitHubCommit.Type;

const GitHubTree = Schema.Struct({
	truncated: Schema.Boolean,
	tree: Schema.Array(
		Schema.Struct({
			path: Schema.String,
			mode: Schema.String,
			type: Schema.String,
			sha: Schema.String,
		}),
	),
});

const GitHubBlob = Schema.Struct({
	content: Schema.String,
	encoding: Schema.Literal("base64", "utf-8"),
});

/** blobs among entries of a tree, submodules not followed */
const blobs = (entries: typeof GitHubTree.Type.tree): IndexForgeEntry[] =>
	entries
		.filter(({ type }) => type === "blob")
		.map(({ path, mode, sha }) => ({ path, mode, hash: sha }));

export class IndexForgeGitHub implements IndexForge {
	private readonly client: IndexForgeGitHubClient;
	/** single levels listed by the latest {@link diff} call, consecutive diffs sharing a side */
	private levels = new Map<string, Promise<typeof GitHubTree.Type>>();

	constructor(
		private readonly config: IndexForgeGitHubConfig,
		fetch?: IndexForgeGitHubFetch,
	) {
		this.client = new IndexForgeGitHubClient(config, fetch);
	}

	// https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
	genuine(signature: string, body: Buffer): boolean {
		const expected = Buffer.from(
			`sha256=${createHmac("sha256", this.config.callback.secret).update(body).digest("hex")}`,
			"utf-8",
		);
		const received = Buffer.from(signature, "utf-8");

		return (
			expected.length === received.length && timingSafeEqual(expected, received)
		);
	}

	/** whether a push to `ref` concerns the index */
	tracks(ref: string): boolean {
		return ref === `refs/heads/${this.config.branch}`;
	}

	async head(): Promise<string> {
		return (
			await this.client.get(
				GitHubRef,
				`/git/ref/heads/${this.config.branch.split("/").map(encodeURIComponent).join("/")}`,
			)
		).object.sha;
	}

	async *ancestry(hash: string): AsyncIterable<IndexForgeCommit> {
		// listing pages through ancestry in bulk, as opposed to one request per commit
		const listed = new Map<string, GitHubCommit>();
		let page = 0;
		let exhausted = false;

		let current: string | undefined = hash;
		while (typeof current !== "undefined") {
			while (!listed.has(current) && !exhausted) {
				page += 1;
				const commits = await this.client.get(
					Schema.Array(GitHubCommit),
					`/commits?sha=${hash}&per_page=100&page=${page}`,
				);
				for (const commit of commits) {
					listed.set(commit.sha, commit);
				}
				exhausted = commits.length < 100;
			}

			const commit: GitHubCommit =
				listed.get(current) ??
				(await this.client.get(GitHubCommit, `/commits/${current}`));

			yield {
				hash: commit.sha,
				tree: commit.commit.tree.sha,
				createdAt: Math.floor(Date.parse(commit.commit.committer.date) / 1000),
				author:
					typeof commit.author?.id !== "undefined"
						? { kind: "github", id: commit.author.id }
						: null,
			};

			current = commit.parents[0]?.sha;
		}
	}

	/**
	 * blobs of a tree, recursively
	 *
	 * trees github doesn't list recursively at once (100k entries, 7mb) are listed level by level until their subtrees fit
	 */
	async tree(hash: string): Promise<IndexForgeEntry[]> {
		let listed = 0;

		// prefix only used for logging
		const list = async (
			hash: string,
			prefix: string,
		): Promise<IndexForgeEntry[]> => {
			const recursive = await this.client.get(
				GitHubTree,
				`/git/trees/${hash}?recursive=1`,
			);
			if (!recursive.truncated) {
				return blobs(recursive.tree);
			}

			const level = await this.client.get(GitHubTree, `/git/trees/${hash}`);
			if (level.truncated) {
				throw new IndexGitHubTreeTruncatedError(hash);
			}

			const subtrees = level.tree.filter(({ type }) => type === "tree");
			logger.debug(
				`tree <${hash}> too large to list at once, listing its <${subtrees.length}> subtrees`,
				{ tree: hash, subtrees: subtrees.length },
			);

			// one after another, as requests are anyway
			const nested: IndexForgeEntry[] = [];
			for (const [i, { path, sha }] of subtrees.entries()) {
				const full = `${prefix}${path}`;
				listed += 1;
				const entries = await list(sha, `${full}/`);
				logger.debug(
					`subtree <${i + 1}/${subtrees.length}> <${full}> listed, <${entries.length}> blobs`,
					{ tree: sha, path: full, blobs: entries.length },
				);
				for (const entry of entries) {
					nested.push({ ...entry, path: `${path}/${entry.path}` });
				}
			}
			return [...blobs(level.tree), ...nested];
		};

		const entries = await list(hash, "");
		if (listed > 0) {
			logger.debug(
				`listed tree <${hash}> level by level, <${listed}> subtrees listed`,
				{ tree: hash, listed, blobs: entries.length },
			);
		}
		return entries;
	}

	/**
	 * descends level by level into subtrees differing between both trees, subtrees present on a single side are listed as a whole
	 *
	 * requests scale with the depth of changed paths rather than the size of trees
	 */
	async diff(from: string, to: string): Promise<IndexForgeChange[]> {
		const previous = this.levels;
		const current = new Map<string, Promise<typeof GitHubTree.Type>>();
		this.levels = current;
		const counted = { listed: 0, reused: 0 };

		const level = async (hash: string): Promise<typeof GitHubTree.Type> => {
			let pending = current.get(hash) ?? previous.get(hash);
			if (typeof pending === "undefined") {
				counted.listed += 1;
				pending = this.client.get(GitHubTree, `/git/trees/${hash}`);
			} else {
				counted.reused += 1;
			}
			current.set(hash, pending);

			const listed = await pending;
			if (listed.truncated) {
				throw new IndexGitHubTreeTruncatedError(hash);
			}
			return listed;
		};

		const changed = new Map<string, IndexForgeChange>();
		const record = (
			side: "before" | "after",
			{ path, mode, hash }: IndexForgeEntry,
		) => {
			const change = changed.get(path);
			if (typeof change === "undefined") {
				changed.set(path, {
					path,
					before: null,
					after: null,
					[side]: { mode, hash },
				});
			} else {
				change[side] = { mode, hash };
			}
		};

		const compare = async (
			before: string,
			after: string,
			path: string,
		): Promise<void> => {
			const sides = {
				before: new Map(
					(await level(before)).tree.map((entry) => [entry.path, entry]),
				),
				after: new Map(
					(await level(after)).tree.map((entry) => [entry.path, entry]),
				),
			};

			for (const name of new Set([
				...sides.before.keys(),
				...sides.after.keys(),
			])) {
				const full = path === "" ? name : `${path}/${name}`;
				const entries = {
					before: sides.before.get(name),
					after: sides.after.get(name),
				};
				if (
					entries.before?.sha === entries.after?.sha &&
					entries.before?.mode === entries.after?.mode
				) {
					continue;
				}
				if (entries.before?.type === "tree" && entries.after?.type === "tree") {
					await compare(entries.before.sha, entries.after.sha, full);
					continue;
				}

				// submodules (commits) aren't followed
				for (const side of ["before", "after"] as const) {
					const entry = entries[side];
					if (entry?.type === "blob") {
						record(side, { path: full, mode: entry.mode, hash: entry.sha });
					} else if (entry?.type === "tree") {
						for (const nested of await this.tree(entry.sha)) {
							record(side, { ...nested, path: `${full}/${nested.path}` });
						}
					}
				}
			}
		};

		if (from !== to) {
			try {
				await compare(from, to, "");
			} catch (e) {
				// failed listings aren't carried over
				this.levels = new Map();
				throw e;
			}
		}
		logger.debug(
			`diffed tree <${from}> against <${to}>, <${changed.size}> blobs changed, <${counted.listed}> levels listed, <${counted.reused}> carried over`,
			{ from, to, changed: changed.size, ...counted },
		);

		return [...changed.values()];
	}

	async blob(hash: string): Promise<Buffer> {
		const { content, encoding } = await this.client.get(
			GitHubBlob,
			`/git/blobs/${hash}`,
		);
		return Buffer.from(content, encoding === "base64" ? "base64" : "utf-8");
	}
}
