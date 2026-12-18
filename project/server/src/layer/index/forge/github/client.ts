import { createPrivateKey, type KeyObject, sign } from "node:crypto";

import { Schema } from "effect";

import { isNone, isSome, type Maybe } from "../../../../type/maybe.ts";

import type { Config } from "../../../config/config.module.ts";
import type { IndexFetch } from "../../paced.ts";

export type IndexForgeGitHubFetch = IndexFetch;

export type IndexForgeGitHubApp = NonNullable<
	NonNullable<Config["index"]["github"]>["app"]
>;

export type IndexForgeGitHubOAuth = NonNullable<
	NonNullable<Config["index"]["github"]>["oauth"]
>;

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

const API = "https://api.github.com";

const HEADERS = {
	accept: "application/vnd.github+json",
	"user-agent": "device-database",
	"x-github-api-version": "2022-11-28",
} as const;

const Installation = Schema.Struct({ id: Schema.Number });

const InstallationToken = Schema.Struct({
	token: Schema.String,
	expires_at: Schema.Date,
});

/**
 * json web token authenticating as the app
 *
 * backdated a minute against clock drift, expiring within the 10 minutes allowed
 *
 * https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app
 */
export const indexGitHubAppJwt = (
	clientId: string,
	privateKey: KeyObject,
	now: number,
): string => {
	const iat = Math.floor(now / 1000) - 60;
	const encoded = (part: Record<string, unknown>) =>
		Buffer.from(JSON.stringify(part)).toString("base64url");

	const unsigned = `${encoded({ alg: "RS256", typ: "JWT" })}.${encoded({ iat, exp: iat + 600, iss: clientId })}`;
	const signature = sign("sha256", Buffer.from(unsigned), privateKey);
	return `${unsigned}.${signature.toString("base64url")}`;
};

/**
 * rest api of a single repository
 *
 * as installation of the github app when configured, as oauth app otherwise (client credentials, public repositories only, nothing to refresh)
 *
 * unauthenticated when both are absent
 *
 * https://docs.github.com/en/rest/authentication/authenticating-to-the-rest-api#using-basic-authentication
 */
export class IndexForgeGitHubClient {
	private readonly app: Maybe<{ clientId: string; privateKey: KeyObject }>;
	/** `authorization` header value of oauth app client credentials */
	private readonly oauth: Maybe<string>;
	private token: Maybe<{ value: string; expiresAt: number }> = null;
	/** shared by requests while refreshing, checked and set without yielding so that only one refresh is in flight */
	private refreshing: Maybe<Promise<{ value: string; expiresAt: number }>> =
		null;

	constructor(
		private readonly config: Pick<
			NonNullable<Config["index"]["github"]>,
			"owner" | "repository" | "app" | "oauth"
		>,
		private readonly fetch: IndexForgeGitHubFetch = (input, init) =>
			globalThis.fetch(input, init),
		private readonly now: () => number = Date.now,
	) {
		this.app = isSome(config.app)
			? {
					clientId: config.app.clientId,
					privateKey: createPrivateKey(config.app.privateKey),
				}
			: null;
		this.oauth = isSome(config.oauth)
			? `Basic ${Buffer.from(`${config.oauth.clientId}:${config.oauth.clientSecret}`).toString("base64")}`
			: null;
	}

	/** @param init.authorization `authorization` header value */
	private async request<A, I>(
		schema: Schema.Schema<A, I>,
		path: string,
		init: { method?: string; authorization?: string; body?: unknown } = {},
	): Promise<A> {
		const response = await this.fetch(`${API}${path}`, {
			...(typeof init.method === "string" ? { method: init.method } : {}),
			headers: {
				...HEADERS,
				...(typeof init.authorization === "string"
					? { authorization: init.authorization }
					: {}),
				...(typeof init.body !== "undefined"
					? { "content-type": "application/json" }
					: {}),
			},
			...(typeof init.body !== "undefined"
				? { body: JSON.stringify(init.body) }
				: {}),
		});

		if (!response.ok) {
			throw new IndexGitHubRequestError(
				path,
				response.status,
				await response.text(),
			);
		}

		return Schema.decodeUnknownSync(schema)(await response.json());
	}

	/** `authorization` header value, installation access token refreshed a minute ahead of expiry, `null` when unauthenticated */
	private async authorization(): Promise<Maybe<string>> {
		const app = this.app;
		if (isNone(app)) {
			return this.oauth;
		}

		if (isSome(this.token) && this.token.expiresAt - 60_000 > this.now()) {
			return `Bearer ${this.token.value}`;
		}

		if (isNone(this.refreshing)) {
			this.refreshing = (async () => {
				const jwt = `Bearer ${indexGitHubAppJwt(app.clientId, app.privateKey, this.now())}`;
				const installation = await this.request(
					Installation,
					`/repos/${this.repository}/installation`,
					{ authorization: jwt },
				);
				const token = await this.request(
					InstallationToken,
					`/app/installations/${installation.id}/access_tokens`,
					{
						method: "POST",
						authorization: jwt,
						// scoped to the repository rather than any the installation reaches, by name without owner
						body: { repositories: [this.config.repository] },
					},
				);
				this.token = {
					value: token.token,
					expiresAt: token.expires_at.getTime(),
				};

				return this.token;
			})().finally(() => {
				this.refreshing = null;
			});
		}

		return `Bearer ${(await this.refreshing).value}`;
	}

	private get repository(): string {
		return `${encodeURIComponent(this.config.owner)}/${encodeURIComponent(this.config.repository)}`;
	}

	/** @param path relative to the repository, e.g. `/git/blobs/<hash>` */
	async get<A, I>(schema: Schema.Schema<A, I>, path: string): Promise<A> {
		const authorization = await this.authorization();
		return await this.request(schema, `/repos/${this.repository}${path}`, {
			...(isSome(authorization) ? { authorization } : {}),
		});
	}
}
