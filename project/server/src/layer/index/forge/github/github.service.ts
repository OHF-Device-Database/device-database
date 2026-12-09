import { createHmac, timingSafeEqual } from "node:crypto";

import { Schema } from "effect";

import { IndexForgeGitHubClient, type IndexForgeGitHubFetch } from "./client";

import type { Config } from "../../../config/config.module";
import type { IndexForge, IndexForgeCommit, IndexForgeEntry } from "../base";

export type IndexForgeGitHubConfig = NonNullable<Config["index"]["github"]>;

export class IndexGitHubTreeTruncatedError extends Error {
	constructor(public hash: string) {
		super(`tree <${hash}> exceeds what github lists recursively`);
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

export class IndexForgeGitHub implements IndexForge {
	private readonly client: IndexForgeGitHubClient;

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

	async tree(hash: string): Promise<IndexForgeEntry[]> {
		const tree = await this.client.get(
			GitHubTree,
			`/git/trees/${hash}?recursive=1`,
		);
		if (tree.truncated) {
			throw new IndexGitHubTreeTruncatedError(hash);
		}

		// submodules are not followed
		return tree.tree
			.filter((item) => item.type === "blob")
			.map(({ path, mode, sha }) => ({ path, mode, hash: sha }));
	}

	async blob(hash: string): Promise<Buffer> {
		const { content, encoding } = await this.client.get(
			GitHubBlob,
			`/git/blobs/${hash}`,
		);
		return Buffer.from(content, encoding === "base64" ? "base64" : "utf-8");
	}
}
