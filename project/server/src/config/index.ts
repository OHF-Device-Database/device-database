import { createType } from "@lppedd/di-wise-neo";
import { Schema } from "effect/index";

import { floor } from "../type/codec/integer";
import { env, optional, required } from "./utility";

export enum SnapshotDeferTarget {
	None = "none",
	ObjectStore = "object-store",
}

/* node:coverage disable */
export const config = () => {
	const host = env.string(required("HOST", "127.0.0.1"));
	const port = env.integer(required("PORT", floor(3000)));

	return {
		host,
		port,
		logLevel: env.string(required("LOG_LEVEL", "debug")),
		/** opens node inspector */
		inspect: env.boolean(required("INSPECT", false)),
		secure: env.boolean(required("SECURE", true)),
		/** initially running side-by-side with with other instance */
		initiallyConcurrent: env.boolean(required("INITIALLY_CONCURRENT", false)),
		/** how the server is reachable by clients, used to build absolute urls */
		external: {
			// e.g. "example.com", defaults to the listening address
			authority: env.string(required("EXTERNAL_AUTHORITY", `${host}:${port}`)),
			// https / http
			secure: env.boolean(required("EXTERNAL_SECURE", false)),
		},
		signing: {
			voucher: env.string(required("SIGNING_VOUCHER")),
		},
		database: {
			domain: {
				derived: {
					path: env.string(
						required("DATABASE_DOMAIN_DERIVED_PATH", "./database/derived"),
					),
					readOnly: env.boolean(
						required("DATABASE_DOMAIN_DERIVED_READ_ONLY", false),
					),
				},
				staging: {
					path: env.string(
						required("DATABASE_DOMAIN_STAGING_PATH", "./database/staging"),
					),
					readOnly: env.boolean(
						required("DATABASE_DOMAIN_STAGING_READ_ONLY", false),
					),
				},
				index: {
					path: env.string(
						required("DATABASE_DOMAIN_INDEX_PATH", "./database/index"),
					),
					readOnly: env.boolean(
						required("DATABASE_DOMAIN_INDEX_READ_ONLY", false),
					),
				},
			},
			/** should migrations be applied, or should the schema   */
			migrate: env.boolean(required("DATABASE_MIGRATE", true)),
			snapshot: {
				destination: {
					staging: env.string(
						optional("DATABASE_SNAPSHOT_DESTINATION_STAGING"),
					),
				},
			},
		},
		snapshot: {
			voucher: {
				/** when the next voucher is expected at the earliest in relation to the creation time of the previous voucher — in seconds */
				expectedAfter: env.integer(
					required("SNAPSHOT_VOUCHER_EXPECTED_AFTER", floor(60 * 60 * 23)),
				),
				/** how long a voucher is valid for — in seconds */
				ttl: env.integer(required("SNAPSHOT_VOUCHER_TTL", floor(60 * 60 * 2))),
				/** how many submissions are required prior to ingesting submission data */
				minSeq: env.integer(required("SNAPSHOT_VOUCHER_MIN_SEQ", floor(7))),
			},
			/** subsequent days with no submissions after which all data pertaining to a submitting instance is deleted */
			revokeAfter: env.integer(required("SNAPSHOT_REVOKE_AFTER", floor(60))),
			defer: {
				target: env.choice(Schema.Enums(SnapshotDeferTarget))(
					required("SNAPSHOT_DEFER_TARGET", SnapshotDeferTarget.None),
				),
				/** allows processing of deferred snapshot to be paused while still taking in new snapshots */
				process: env.boolean(required("SNAPSHOT_DEFER_PROCESS", true)),
				objectStore: env.many((env) =>
					env.unite("SNAPSHOT_DEFER_OBJECT_STORE", (env) => ({
						accessKeyId: env.string(required("ACCESS_KEY_ID")),
						secretAccessKey: env.string(required("SECRET_ACCESS_KEY")),
						endpoint: env.string(required("ENDPOINT")),
						region: env.string(required("REGION", "auto")),
						bucket: env.string(required("BUCKET")),
					})),
				),
			},
		},
		vendor: {
			slack: env.unite("VENDOR_SLACK", (env) => ({
				botToken: env.string(required("BOT_TOKEN")),
				callback: {
					signingKey: env.string(required("CALLBACK_SIGNING_KEY")),
				},
			})),
		},
		introspection: {
			bearerToken: env.string(optional("INTROSPECTION_BEARER_TOKEN")),
		},
		index: {
			/** repository the index is built from */
			github: env.unite("INDEX_GITHUB", (env) => ({
				owner: env.string(required("OWNER")),
				repository: env.string(required("REPOSITORY")),
				branch: env.string(required("BRANCH", "main")),
				/** github app the repository is read as, unauthenticated requests being heavily rate-limited */
				app: env.unite("APP", (env) => ({
					/** `iss` of json web tokens, the client id (or app id) */
					clientId: env.string(required("CLIENT_ID")),
					/** pem encoded private key */
					privateKey: env.buffer(required("PRIVATE_KEY")),
				})),
				/** used in place of github app when not configured */
				oauth: env.unite("OAUTH", (env) => ({
					clientId: env.string(required("CLIENT_ID")),
					clientSecret: env.string(required("CLIENT_SECRET")),
				})),
				callback: {
					/** webhook secret */
					secret: env.string(required("CALLBACK_SECRET")),
				},
			})),
			/** distributed compliance ledger node, e.g. a self-hosted observer node */
			dcl: {
				enable: env.boolean(required("INDEX_DCL_ENABLE", false)),
				/** rest endpoint */
				url: env.string(
					required("INDEX_DCL_URL", "https://on.dcl.csa-iot.org"),
				),
			},
		},
		scheduler: {
			enable: env.boolean(required("SCHEDULER_ENABLE", false)),
		},
	} as const;
};

type Config = ReturnType<typeof config>;

type ConfigProvider = <T>(fn: (config: Config) => T) => T;

export const ConfigProvider = createType<ConfigProvider>("ConfigProvider");
export const configProvider =
	<C extends () => unknown>(
		config: C,
	): (<T>(fn: (config: ReturnType<C>) => T) => T) =>
	<T>(fn: (config: ReturnType<C>) => T) =>
		fn(config() as ReturnType<C>);
/* node:coverage enable */
