/** biome-ignore-all lint/suspicious/noConsole: is a tool */

import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { getHistoryLatest } from "../../../service/database/query/index/history-get.ts";
import { isNone } from "../../../type/maybe.ts";
import { IndexForgeGit } from "../forge/git/git.ts";
import { ServiceIndex } from "../index.service.ts";
import { seeding } from "./utility.ts";

const options = {
	repository: { type: "string" },
	branch: { type: "string", default: "main" },
	domain: { type: "string" },
	"migration-directory": {
		type: "string",
		default: "src/service/database/migration/index",
	},
} as const;

const {
	values: {
		repository,
		branch,
		domain,
		"migration-directory": migrationDirectory,
	},
} = parseArgs({ options });

if (typeof repository === "undefined") {
	console.error(
		"required parameter '--repository' missing (location of git repository)",
	);
	process.exit(1);
}
if (typeof domain === "undefined") {
	console.error(
		"required parameter '--domain' missing (directory of the index database domain, laid out when absent, resumed from when present)",
	);
	process.exit(1);
}

await seeding(domain, migrationDirectory, async (db) => {
	await using forge = new IndexForgeGit({
		directory: resolve(repository),
		branch,
	});
	await new ServiceIndex(db, forge).sync();

	const latest = await db.run(getHistoryLatest.bind.anonymous([]));
	if (isNone(latest)) {
		console.log(`nothing indexed from <${repository}> (${branch})`);
	} else {
		console.log(
			`indexed <${latest.sequence}> commits from <${repository}> (${branch}), up to <${latest.hash}>`,
		);
	}
});
