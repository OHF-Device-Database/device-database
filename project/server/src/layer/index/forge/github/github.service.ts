import { createHmac, timingSafeEqual } from "node:crypto";

import { Schema } from "effect";

import { logger as parentLogger } from "../../../../logger";
import { IndexForgeGitHubClient, type IndexForgeGitHubFetch } from "./client";

import type { Config } from "../../../config/config.module";
import type { IndexForge, IndexForgeCommit, IndexForgeEntry } from "../base";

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
	/** blobs below subtrees listed by the latest {@link tree} call, consecutive commits sharing most of them */
	private subtrees = new Map<string, Promise<IndexForgeEntry[]>>();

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
		const previous = this.subtrees;
		const current = new Map<string, Promise<IndexForgeEntry[]>>();
		this.subtrees = current;
		const counted = { listed: 0, reused: 0 };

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
				const carried = current.has(sha) || previous.has(sha);
				const entries = await subtree(sha, `${full}/`);
				logger.debug(
					`subtree <${i + 1}/${subtrees.length}> <${full}> ${carried ? "carried over" : "listed"}, <${entries.length}> blobs`,
					{ tree: sha, path: full, carried, blobs: entries.length },
				);
				for (const entry of entries) {
					nested.push({ ...entry, path: `${path}/${entry.path}` });
				}
			}
			return [...blobs(level.tree), ...nested];
		};

		// trees are content-addressed → listings of unchanged subtrees carried over
		const subtree = (
			hash: string,
			prefix: string,
		): Promise<IndexForgeEntry[]> => {
			let pending = current.get(hash) ?? previous.get(hash);
			if (typeof pending === "undefined") {
				counted.listed += 1;
				pending = list(hash, prefix);
			} else {
				counted.reused += 1;
			}
			current.set(hash, pending);
			return pending;
		};

		try {
			const entries = await list(hash, "");
			if (counted.listed + counted.reused > 0) {
				logger.debug(
					`listed tree <${hash}> level by level, <${counted.listed}> subtrees listed, <${counted.reused}> carried over`,
					{ tree: hash, ...counted, blobs: entries.length },
				);
			}
			return entries;
		} catch (e) {
			// failed listings aren't carried over
			this.subtrees = new Map();
			throw e;
		}
	}

	async blob(hash: string): Promise<Buffer> {
		const { content, encoding } = await this.client.get(
			GitHubBlob,
			`/git/blobs/${hash}`,
		);
		return Buffer.from(content, encoding === "base64" ? "base64" : "utf-8");
	}
}
