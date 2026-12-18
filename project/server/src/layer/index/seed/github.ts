/** biome-ignore-all lint/suspicious/noConsole: is a tool */

import { parseArgs } from "node:util";

import { env, required } from "../../../config/utility.ts";
import { IndexForgeGitHub } from "../forge/github/github.service.ts";
import { ServiceIndex } from "../index.service.ts";
import { paced } from "../paced.ts";
import { seeding } from "./utility.ts";

const options = {
	owner: { type: "string" },
	repository: { type: "string" },
	branch: { type: "string", default: "main" },
	domain: { type: "string" },
	// milliseconds between requests
	interval: { type: "string", default: "1000" },
	"migration-directory": {
		type: "string",
		default: "src/service/database/migration/index",
	},
} as const;

const {
	values: {
		owner,
		repository,
		branch,
		domain,
		interval,
		"migration-directory": migrationDirectory,
	},
} = parseArgs({ options });

if (typeof owner === "undefined") {
	console.error("required parameter '--owner' missing (repository owner)");
	process.exit(1);
}
if (typeof repository === "undefined") {
	console.error("required parameter '--repository' missing (repository name)");
	process.exit(1);
}
if (typeof domain === "undefined") {
	console.error(
		"required parameter '--domain' missing (directory of the index database domain, laid out when absent, resumed from when present)",
	);
	process.exit(1);
}
if (!/^\d+$/.test(interval)) {
	console.error(`parameter '--interval' <${interval}> isn't milliseconds`);
	process.exit(1);
}

await seeding(domain, migrationDirectory, async (db) => {
	await new ServiceIndex(
		db,
		new IndexForgeGitHub(
			{
				owner,
				repository,
				branch,
				// as the server reads it, unauthenticated when absent
				app: env.unite("INDEX_GITHUB_APP", (env) => ({
					clientId: env.string(required("CLIENT_ID")),
					privateKey: env.buffer(required("PRIVATE_KEY")),
				})),
				oauth: env.unite("INDEX_GITHUB_OAUTH", (env) => ({
					clientId: env.string(required("CLIENT_ID")),
					clientSecret: env.string(required("CLIENT_SECRET")),
				})),
				callback: { secret: "" },
			},
			paced((input, init) => globalThis.fetch(input, init), {
				interval: Number(interval),
			}),
		),
	).sync();
});
