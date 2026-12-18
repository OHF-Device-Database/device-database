/** biome-ignore-all lint/suspicious/noConsole: is a tool */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { logger } from "../../../logger.ts";
import { DatabaseDomain } from "../../../service/database/domain.ts";
import {
	DatabaseSwappable,
	type IDatabaseSwappable,
} from "../../../service/database/index.ts";
import { DatabaseMigrate } from "../../../service/database/migrate/index.ts";

/**
 * opens the index database of the domain at `root`, laid out when absent, migrated, for the duration of `fn`
 *
 * leaves the current generation self-contained, i.e. without wal
 */
export const seeding = async (
	root: string,
	migrationDirectory: string,
	fn: (db: IDatabaseSwappable<"index">) => Promise<void>,
): Promise<void> => {
	// progress is logged at debug
	logger.level = "debug";

	const domain = new DatabaseDomain(root);
	// discards interrupted runs that were never swapped in
	for (const orphaned of await domain.orphaned()) {
		await DatabaseDomain.discard(orphaned);
	}

	// index attaches derived, which it doesn't depend on
	const temporary = await mkdtemp(
		join(tmpdir(), "device-database-index-seed-"),
	);
	try {
		const db = new DatabaseSwappable("index", domain, {
			derived: new DatabaseDomain(temporary, true),
		});

		{
			const migrate = new DatabaseMigrate(db);
			const plan = migrate.plan(
				await Array.fromAsync(DatabaseMigrate.migrations(migrationDirectory)),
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
			await fn(db);
		} finally {
			await db.despawn();
			db.raw.close();

			// checkpoints and removes the wal
			const raw = new DatabaseSync(join(root, "current", "db"));
			raw.exec("pragma journal_mode = delete");
			raw.close();
		}

		console.log(`seeded <${root}>`);
	} finally {
		await rm(temporary, { recursive: true, force: true });
	}
};
