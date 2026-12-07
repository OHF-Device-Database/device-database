import assert from "node:assert/strict";
import { test } from "node:test";

import { lex } from "../src/lex.ts";
import { parseSource, SourceError } from "../src/source.ts";

test("lex", async (t) => {
	await t.test("distinguishes parameters from look-alikes", () => {
		const tokens = lex(
			`select :a, @b, $c, ?, ?12, ':d', "@e", [$f], \`:g\` -- @h\n/* :i */`,
		).filter((t) => t.kind.startsWith("parameter"));

		assert.deepEqual(
			tokens.map((t) => [t.kind, t.text]),
			[
				["parameter-named", ":a"],
				["parameter-named", "@b"],
				["parameter-named", "$c"],
				["parameter-positional", "?"],
				["parameter-positional", "?12"],
			],
		);
	});

	await t.test("handles escaped quotes", () => {
		const tokens = lex(`'it''s' "a""b" 'back\\'`);
		assert.deepEqual(
			tokens.filter((t) => t.kind !== "whitespace").map((t) => t.text),
			[`'it''s'`, `"a""b"`, `'back\\'`],
		);
	});

	await t.test("reproduces source", () => {
		const source = `select 1; -- x\n/* y */ select 'z';`;
		assert.equal(
			lex(source)
				.map((t) => t.text)
				.join(""),
			source,
		);
	});
});

test("parseSource", async (t) => {
	await t.test("splits annotated statements", () => {
		const queries = parseSource(
			[
				"-- name: GetA :one",
				"select 1 a;",
				"",
				"-- name: GetB :many",
				"select 2 b;",
				"-- name: DeleteC :exec",
				"delete from c -- trailing",
				"",
			].join("\n"),
		);

		assert.deepEqual(
			queries.map((q) => [q.name, q.command, q.statement, q.line]),
			[
				["GetA", ":one", "select 1 a", 1],
				["GetB", ":many", "select 2 b", 4],
				["DeleteC", ":exec", "delete from c", 6],
			],
		);
	});

	await t.test("rewrites named parameters in order of first appearance", () => {
		const [query] = parseSource(
			"-- name: GetA :one\nselect @b, :a, @b, $c, '@d';",
		);

		assert.equal(query?.statement, "select ?1, ?2, ?1, ?3, '@d'");
		assert.equal(query?.original, "select @b, :a, @b, $c, '@d'");
		assert.deepEqual(query?.parameters, [
			{ name: "b", index: 1 },
			{ name: "a", index: 2 },
			{ name: "c", index: 3 },
		]);
	});

	await t.test("collects column annotations and comments", () => {
		const [query] = parseSource(
			[
				"-- name: GetA :one",
				"-- column: count integer not null",
				`-- column: "odd ""name""" varchar(10)`,
				"-- explains something",
				"/* block */",
				"select 1;",
			].join("\n"),
		);

		assert.deepEqual(query?.columns, [
			{ name: "count", declared: "integer", notNull: true, line: 2 },
			{ name: `odd "name"`, declared: "varchar(10)", notNull: false, line: 3 },
		]);
		assert.deepEqual(query?.comments, [
			"-- column: count integer not null",
			`-- column: "odd ""name""" varchar(10)`,
			"-- explains something",
			"/* block */",
		]);
	});

	const rejects = (source: string, line: number, message: RegExp) => {
		assert.throws(
			() => parseSource(source, "q.sql"),
			(e: unknown) => {
				assert.ok(e instanceof SourceError);
				assert.equal(e.line, line);
				assert.equal(e.path, "q.sql");
				assert.match(e.message, message);
				return true;
			},
		);
	};

	await t.test("rejects positional parameters", () => {
		rejects("-- name: GetA :one\nselect\n?;", 3, /positional parameter <\?>/);
		rejects("-- name: GetA :one\nselect ?1;", 2, /positional parameter <\?1>/);
	});

	await t.test("rejects statements without annotation", () => {
		rejects("-- comment\nselect 1;", 2, /without preceding annotation/);
		rejects(
			"-- name: GetA :one\nselect 1;\nselect 2;",
			3,
			/without preceding annotation/,
		);
	});

	await t.test("rejects unknown commands", () => {
		rejects("-- name: GetA :batchexec\nselect 1;", 1, /unexpected command/);
	});

	await t.test("rejects empty queries", () => {
		rejects("-- name: GetA :one\n-- nothing\n;", 1, /is empty/);
	});

	await t.test("rejects column annotations without type", () => {
		rejects(
			"-- name: GetA :one\n-- column: a not null\nselect 1 a;",
			2,
			/without type/,
		);
	});

	await t.test("rejects unterminated quotes", () => {
		rejects("-- name: GetA :one\nselect\n'a;", 3, /unterminated/);
	});

	await t.test("includes queries as common table expressions", () => {
		const queries = parseSource(
			[
				"-- name: GetCount :one",
				"-- include: GetMatching as matching",
				"select count(*) total from matching where id > @min;",
				"",
				"-- name: GetMatching :many",
				"select id from item where name like @pattern and id > @min;",
			].join("\n"),
		);

		const [count, matching] = queries;
		assert.equal(
			count?.statement,
			"with matching as (\nselect id from item where name like ?1 and id > ?2\n)\nselect count(*) total from matching where id > ?2",
		);
		assert.equal(
			count?.original,
			"with matching as (\nselect id from item where name like @pattern and id > @min\n)\nselect count(*) total from matching where id > @min",
		);
		assert.deepEqual(count?.parameters, [
			{ name: "pattern", index: 1 },
			{ name: "min", index: 2 },
		]);
		assert.deepEqual(count?.comments, ["-- include: GetMatching as matching"]);
		assert.equal(
			matching?.statement,
			"select id from item where name like ?1 and id > ?2",
		);
	});

	await t.test(
		"includes nested queries in order, after existing with clauses",
		() => {
			const queries = parseSource(
				[
					"-- name: GetA :many",
					"select 1 a;",
					"-- name: GetB :many",
					"-- include: GetA as a",
					"select a b from a;",
					"-- name: GetC :many",
					"-- include: GetB as b materialized",
					"-- include: GetA AS a NOT  MATERIALIZED",
					"with recursive r(n) as (select 1 union all select n + 1 from r where n < 3)",
					"select * from r, a, b;",
				].join("\n"),
			);

			assert.equal(
				queries[2]?.statement,
				[
					"with recursive b as materialized (",
					"with a as (",
					"select 1 a",
					")",
					"select a b from a",
					"), a as not materialized (",
					"select 1 a",
					"), r(n) as (select 1 union all select n + 1 from r where n < 3)",
					"select * from r, a, b",
				].join("\n"),
			);
		},
	);

	await t.test(
		"includes queries that define common table expressions themselves",
		() => {
			const queries = parseSource(
				[
					"-- name: GetA :many",
					"with x as (select @a v) select v from x;",
					"-- name: GetB :many",
					"-- include: GetA as a",
					"with x as (select @b v) select v from x, a;",
				].join("\n"),
			);

			// the included query's `x` is scoped to its body, so it doesn't clash with the including query's `x`
			assert.equal(
				queries[1]?.statement,
				[
					"with a as (",
					"with x as (select ?1 v) select v from x",
					"), x as (select ?2 v) select v from x, a",
				].join("\n"),
			);
			assert.deepEqual(queries[1]?.parameters, [
				{ name: "a", index: 1 },
				{ name: "b", index: 2 },
			]);
		},
	);

	await t.test("rejects malformed includes", () => {
		rejects(
			"-- name: GetA :one\n-- include: GetB b\nselect 1;",
			2,
			/malformed include annotation/,
		);
	});

	await t.test("rejects includes of unknown queries", () => {
		rejects(
			"-- name: GetA :one\n-- include: GetB as b\nselect 1;",
			2,
			/includes unknown query <GetB>/,
		);
	});

	await t.test("rejects includes of queries without rows", () => {
		rejects(
			"-- name: DeleteB :exec\ndelete from b;\n-- name: GetA :one\n-- include: DeleteB as b\nselect 1;",
			4,
			/doesn't return rows/,
		);
	});

	await t.test("rejects duplicate common table expression names", () => {
		const b = "-- name: GetB :one\nselect 1;\n";
		rejects(
			`${b}-- name: GetA :one\n-- include: GetB as b\n-- include: GetB as B\nselect 1;`,
			5,
			/more than one query as <B>/,
		);
		rejects(
			`${b}-- name: GetA :one\n-- include: GetB as b\nwith x(y) as materialized (select 1), "B" as (select 2) select 1;`,
			4,
			/which it already defines/,
		);
	});

	await t.test("rejects include cycles", () => {
		rejects(
			"-- name: GetA :one\n-- include: GetA as a\nselect 1;",
			2,
			/include cycle \(GetA → GetA\)/,
		);
		rejects(
			[
				"-- name: GetA :one",
				"-- include: GetB as b",
				"select 1;",
				"-- name: GetB :one",
				"-- include: GetC as c",
				"select 1;",
				"-- name: GetC :one",
				"-- include: GetB as b",
				"select 1;",
			].join("\n"),
			8,
			/include cycle \(GetB → GetC → GetB\)/,
		);
	});
});
