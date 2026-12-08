/** biome-ignore-all lint/suspicious/noConsole: is a tool */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Database } from "../../../service/database";
import { bake } from "../../../service/database/base";
import { DatabaseMigrate } from "../../../service/database/migrate";
import { unroll } from "../../../utility/iterable";
import { ServiceIndexExportCorrelateDcl } from "./correlate/dcl.service";
import { ServiceIndexExport } from "./export.service";

import type { IndexExportStats } from "./export.service";
import type { IndexExportTree } from "./tree";

const options = {
	derived: { type: "string" },
	index: { type: "string" },
	output: { type: "string" },
	"include-indexed": { type: "boolean", default: true },
	"seed-directory": {
		type: "string",
		default: "src/layer/index/export/seed",
	},
	"migration-directory": {
		type: "string",
		default: "src/service/database/migration/index",
	},
} as const;

const {
	values: {
		derived,
		index,
		output,
		"include-indexed": reexport,
		"seed-directory": seedDirectory,
		"migration-directory": migrationDirectory,
	},
} = parseArgs({ options });

if (typeof derived === "undefined") {
	console.error(
		"required parameter '--derived' missing (location of derived database)",
	);
	process.exit(1);
}
if (typeof output === "undefined") {
	console.error(
		"required parameter '--output' missing (directory the tree is written to)",
	);
	process.exit(1);
}

let entries: IndexExportTree;
let stats: IndexExportStats;

const temporary = await mkdtemp(
	join(tmpdir(), "device-database-index-export-"),
);
try {
	// without an index, nothing counts as indexed
	const db = new Database(
		"index",
		bake({
			location: index ?? join(temporary, "index.db"),
			readOnly: typeof index !== "undefined",
		}),
		{ derived: bake({ location: derived, readOnly: true }) },
	);

	if (typeof index === "undefined") {
		const migrate = new DatabaseMigrate(db);
		const plan = migrate.plan(
			await unroll(DatabaseMigrate.migrations(migrationDirectory)),
		);
		if (!DatabaseMigrate.viable(plan)) {
			console.error("migration plan not viable");
			console.error(plan);
			process.exit(1);
		}
		migrate.act(plan);
	}

	await db.spawn();
	try {
		({ entries, stats } = await new ServiceIndexExport(
			db,
			new ServiceIndexExportCorrelateDcl(db),
		).export({
			seed: await ServiceIndexExport.fromTree(seedDirectory),
			reexport,
		}));
	} finally {
		await db.despawn();
		db.raw.close();
	}
} finally {
	await rm(temporary, { recursive: true, force: true });
}

await entries.write(output);

console.log(`exported <${entries.size}> entries into <${output}>`);
console.log("traits by source:");
for (const [source, count] of [...stats.traits].toSorted(
	([, a], [, b]) => b - a,
)) {
	console.log(`  ${source}: <${count}>`);
}
