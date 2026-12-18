import { DatabaseSync, type StatementSync } from "node:sqlite";
import { type MessagePort, parentPort, workerData } from "node:worker_threads";

import type { BoundQuery, ConnectionMode, ResultMode } from "sql-codegen/types";

import { stdLoad } from "./std.ts";

import type { DatabaseConnectionOptions } from "./index.ts";

export type WorkerData = {
	uri: string;
	connectionMode: ConnectionMode;
	connection: Omit<DatabaseConnectionOptions, "workerCount">;
	// `symbol` isn't supported by `structuredClone` → pass peeked uri as string
	attached: Record<string, string>;
};

export type TransactionPortMessageRequest =
	| {
			kind: "query";
			bound: BoundQuery<
				string | undefined,
				ResultMode,
				ConnectionMode,
				unknown
			>;
			port: MessagePort;
	  }
	| { kind: "done"; rollback: boolean };

const { connectionMode, uri, connection, attached } = workerData as WorkerData;

const parsed = new URL(uri);
const db = new DatabaseSync(parsed, {
	readOnly:
		connectionMode === "r" ||
		// also respect mode encoded in uri
		parsed.searchParams.get("mode") === "ro",
	timeout: 5000,
	defensive: connection.defensive,
});
stdLoad(db);

for (const [key, value] of Object.entries(connection.pragmas)) {
	db.exec(`pragma ${key} = ${value}`);
}
for (const [name, uri] of Object.entries(attached)) {
	const prepared = db.prepare(`attach ? as ${name}`);
	prepared.run(uri);
}

// statements by query text, least recently used first, beyond capacity evicted (finalized once collected)
const STATEMENT_CACHE_SIZE = 256;
const statements = new Map<string, StatementSync>();

parentPort?.on(
	"message",
	async ([transaction, transactionPort]: [
		transaction: "immediate" | "deferred" | "none",
		transactionPort: MessagePort,
	]) => {
		switch (transaction) {
			case "immediate":
				db.exec("begin immediate transaction;");
				break;
			case "deferred":
				db.exec("begin deferred transaction;");
				break;
			case "none":
				break;
		}

		transactionPort.on("message", (message: TransactionPortMessageRequest) => {
			try {
				switch (message.kind) {
					case "query": {
						const { bound, port } = message;

						let statement = statements.get(bound.query);
						if (typeof statement === "undefined") {
							statement = db.prepare(bound.query);
							if (statements.size >= STATEMENT_CACHE_SIZE) {
								const [oldest] = statements.keys();
								if (typeof oldest !== "undefined") {
									statements.delete(oldest);
								}
							}
						} else {
							// most recently used last
							statements.delete(bound.query);
						}
						statements.set(bound.query, statement);

						// set on every execution, a cached statement carrying those of a previous one otherwise
						if (bound.resultMode !== "none") {
							statement.setReadBigInts(bound.integerMode === "bigint");
							statement.setReturnArrays(bound.rowMode === "tuple");

							const iterator = statement.iterate(...bound.parameters);
							for (const row of iterator) {
								port.postMessage(row);
							}
						} else {
							statement.run(...bound.parameters);
						}

						port.close();

						break;
					}
					case "done": {
						if (transaction !== "none") {
							db.exec(message.rollback ? "rollback;" : "commit;");
						}
						transactionPort.close();
						break;
					}
				}
			} catch (e) {
				db.close();
				throw e;
			}
		});
	},
);
