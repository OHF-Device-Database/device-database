import { Schema } from "effect";

import { isSome } from "../../../../type/maybe";

import type { Config } from "../../../config/config.module";
import type { IndexFetch } from "../../paced";

export type IndexForgeGitHubFetch = IndexFetch;

export class IndexGitHubRequestError extends Error {
	constructor(
		public path: string,
		public status: number,
		public body: string,
	) {
		super(`github request <${path}> failed with <${status}>`);
		Object.setPrototypeOf(this, IndexGitHubRequestError.prototype);
	}
}

/** rest api of a single repository */
export class IndexForgeGitHubClient {
	constructor(
		private readonly config: Pick<
			NonNullable<Config["index"]["github"]>,
			"owner" | "repository" | "token"
		>,
		private readonly fetch: IndexForgeGitHubFetch = (input, init) =>
			globalThis.fetch(input, init),
	) {}

	/** @param path relative to the repository, e.g. `/git/blobs/<hash>` */
	async get<A, I>(schema: Schema.Schema<A, I>, path: string): Promise<A> {
		const response = await this.fetch(
			`https://api.github.com/repos/${encodeURIComponent(this.config.owner)}/${encodeURIComponent(this.config.repository)}${path}`,
			{
				headers: {
					accept: "application/vnd.github+json",
					"user-agent": "device-database",
					"x-github-api-version": "2022-11-28",
					...(isSome(this.config.token)
						? { authorization: `Bearer ${this.config.token}` }
						: {}),
				},
			},
		);

		if (!response.ok) {
			throw new IndexGitHubRequestError(
				path,
				response.status,
				await response.text(),
			);
		}

		return Schema.decodeUnknownSync(schema)(await response.json());
	}
}
