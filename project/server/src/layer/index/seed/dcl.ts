/** biome-ignore-all lint/suspicious/noConsole: is a tool */

import { parseArgs } from "node:util";

import { IndexExternalDclClient } from "../external/dcl/client.ts";
import { ServiceIndexExternalDcl } from "../external/dcl/dcl.service.ts";
import { paced } from "../paced.ts";
import { seeding } from "./utility.ts";

const options = {
	// rest endpoint of a ledger node
	url: { type: "string", default: "https://on.dcl.csa-iot.org" },
	domain: { type: "string" },
	// milliseconds between requests
	interval: { type: "string", default: "500" },
	"migration-directory": {
		type: "string",
		default: "src/service/database/migration/index",
	},
} as const;

const {
	values: { url, domain, interval, "migration-directory": migrationDirectory },
} = parseArgs({ options });

if (typeof domain === "undefined") {
	console.error(
		"required parameter '--domain' missing (directory of the index database domain, laid out when absent, updated from its ledger height when present)",
	);
	process.exit(1);
}
if (!/^\d+$/.test(interval)) {
	console.error(`parameter '--interval' <${interval}> isn't milliseconds`);
	process.exit(1);
}

await seeding(domain, migrationDirectory, async (db) => {
	const service = new ServiceIndexExternalDcl(
		db,
		new IndexExternalDclClient(
			{ url },
			paced((input, init) => globalThis.fetch(input, init), {
				interval: Number(interval),
			}),
		),
	);

	await service.sync();
	// walking the ledger takes hours, catches up on entries changed meanwhile
	await service.sync();
});
