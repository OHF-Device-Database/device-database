import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { promisify } from "node:util";

import { logger } from "../../../../logger.ts";
import { testDatabaseSwappable } from "../../../../service/database/utility.ts";
import { ServiceIndex } from "../../index.service.ts";
import { shard } from "../../locate.ts";
import { IndexForgeGit, IndexForgeGitObjectMissingError } from "./git.ts";

logger.silent = true;

const exec = promisify(execFile);

const available = await exec("git", ["--version"]).then(
	() => true,
	() => false,
);

const device = "45d6718c-bb96-4a86-b646-94418980cb88";

test("index forge git", { skip: !available }, async (t: TestContext) => {
	const directory = await mkdtemp(join(tmpdir(), "index-forge-git-"));
	t.after(() => rm(directory, { recursive: true, force: true }));

	const git = async (args: string[], date = 0) =>
		(
			await exec(
				"git",
				[
					"-C",
					directory,
					"-c",
					"commit.gpgsign=false",
					"-c",
					"user.name=test",
					"-c",
					"user.email=test@example.com",
					...args,
				],
				{
					env: {
						...process.env,
						GIT_AUTHOR_DATE: `@${date} +0000`,
						GIT_COMMITTER_DATE: `@${date} +0000`,
					},
				},
			)
		).stdout.trim();
	const commit = async (message: string, date: number) => {
		await git(["add", "--all"]);
		await git(["commit", "--quiet", "--message", message], date);
		return git(["rev-parse", "HEAD"]);
	};
	const file = async (path: string, content: string) => {
		await mkdir(join(directory, path, ".."), { recursive: true });
		await writeFile(join(directory, path), content);
	};

	await git(["init", "--quiet", "--initial-branch", "main"]);
	await file("traits/devices/name/definition.jsonc", '{"type": "text"}');
	const first = await commit("first", 100);

	await file(`${shard("devices", device)}/name.json`, json("Cooler"));
	await symlink(
		"name.json",
		join(directory, shard("devices", device), "alias.json"),
	);
	const second = await commit("second", 200);

	// merged side branch, not part of the first-parent chain
	await git(["checkout", "--quiet", "-b", "side"]);
	await file(`${shard("devices", device)}/name.json`, json("Chiller"));
	const side = await commit("side", 300);
	await git(["checkout", "--quiet", "main"]);
	await git(["merge", "--quiet", "--no-ff", "--message", "merge", "side"], 400);
	const merge = await git(["rev-parse", "HEAD"]);

	await t.test("reads commits and trees", async (t: TestContext) => {
		await using forge = new IndexForgeGit({ directory, branch: "main" });

		t.assert.strictEqual(await forge.head(), merge);

		const ancestry = [];
		for await (const commit of forge.ancestry(merge)) {
			ancestry.push(commit);
		}
		t.assert.deepStrictEqual(
			ancestry.map(({ hash, createdAt, author }) => ({
				hash,
				createdAt,
				author,
			})),
			[merge, second, first].map((hash, idx) => ({
				hash,
				createdAt: [400, 200, 100][idx],
				author: null,
			})),
		);
		t.assert.ok(!ancestry.some(({ hash }) => hash === side));

		// stops early
		for await (const commit of forge.ancestry(merge)) {
			t.assert.strictEqual(commit.hash, merge);
			break;
		}

		const [, tree] = ancestry;
		const entries = await forge.tree(tree?.tree ?? "");
		t.assert.deepStrictEqual(
			entries.map(({ path, mode }) => ({ path, mode })),
			[
				{ path: `${shard("devices", device)}/alias.json`, mode: "120000" },
				{ path: `${shard("devices", device)}/name.json`, mode: "100644" },
				{ path: "traits/devices/name/definition.jsonc", mode: "100644" },
			],
		);

		// merging `side` modified the name
		const [last] = ancestry;
		t.assert.deepStrictEqual(
			(await forge.diff(tree?.tree ?? "", last?.tree ?? "")).map(
				({ path, before, after }) => ({
					path,
					before: before?.mode,
					after: after?.mode,
				}),
			),
			[
				{
					path: `${shard("devices", device)}/name.json`,
					before: "100644",
					after: "100644",
				},
			],
		);

		// read in order, concurrently requested
		t.assert.deepStrictEqual(
			(await Promise.all(entries.map(({ hash }) => forge.blob(hash)))).map(
				(blob) => blob.toString("utf-8"),
			),
			["name.json", json("Cooler"), '{"type": "text"}'],
		);
		await t.assert.rejects(
			forge.blob("0".repeat(40)),
			IndexForgeGitObjectMissingError,
		);
		// still serving after a failure
		t.assert.strictEqual(
			(await forge.blob(entries[2]?.hash ?? "")).toString("utf-8"),
			'{"type": "text"}',
		);
	});

	await t.test("builds history", async (t: TestContext) => {
		await using databases = await testDatabaseSwappable("index", {
			derived: true,
			index: true,
		});
		const db = databases.index;
		await using forge = new IndexForgeGit({ directory, branch: "main" });
		await new ServiceIndex(db, forge).sync();

		t.assert.deepStrictEqual(
			[
				...db.raw.query(
					"select hash, sequence, created_at from history order by sequence",
					{ returnArray: false },
					{},
				),
			].map((row) => ({ ...row })),
			[
				{ hash: first, sequence: 1, created_at: 100 },
				{ hash: second, sequence: 2, created_at: 200 },
				{ hash: merge, sequence: 3, created_at: 400 },
			],
		);
		t.assert.deepStrictEqual(
			[
				...db.raw.query(
					"select trait, value, history_hash from head_entity where entity_kind = 'device'",
					{ returnArray: false },
					{},
				),
			].map((row) => ({ ...row })),
			[{ trait: "name", value: '"Chiller"', history_hash: merge }],
		);
	});
});

const json = (value: unknown) =>
	JSON.stringify({ value, source: { kind: "community" } });
