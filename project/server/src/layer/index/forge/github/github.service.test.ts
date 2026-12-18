import { createHmac, generateKeyPairSync, verify } from "node:crypto";
import { type TestContext, test } from "node:test";

import { Schema } from "effect";

import { IndexForgeGitHubClient, IndexGitHubRequestError } from "./client.ts";
import {
	IndexForgeGitHub,
	IndexGitHubTreeTruncatedError,
} from "./github.service.ts";

import type { IndexForgeGitHubFetch } from "./client.ts";

const config = {
	owner: "owner",
	repository: "repository",
	branch: "main",
	app: null,
	oauth: null,
	callback: { secret: "secret" },
};

/** serves json bodies by path and query, anything else is missing */
const fake = (routes: Record<string, unknown>) => {
	const requests: string[] = [];
	const methods: string[] = [];
	const headers: Record<string, string>[] = [];
	const bodies: (string | undefined)[] = [];

	const fetch: IndexForgeGitHubFetch = async (input, init) => {
		const url = new URL(input);
		const path = `${url.pathname.replace(/^\/repos\/owner\/repository/, "")}${url.search}`;
		requests.push(path);
		methods.push(init?.method ?? "GET");
		headers.push(init?.headers ?? {});
		bodies.push(init?.body);

		return path in routes
			? new Response(JSON.stringify(routes[path]))
			: new Response("missing", { status: 404 });
	};

	return { requests, methods, headers, bodies, fetch };
};

const commit = (
	sha: string,
	parents: string[],
	{ author = { id: 1 } }: { author?: { id?: number } | null } = {},
) => ({
	sha,
	commit: {
		tree: { sha: `tree-${sha}` },
		committer: { date: "2026-11-20T12:00:00Z" },
	},
	author,
	parents: parents.map((sha) => ({ sha })),
});

const collect = async <T>(iterable: AsyncIterable<T>): Promise<T[]> => {
	const collected: T[] = [];
	for await (const item of iterable) {
		collected.push(item);
	}
	return collected;
};

test("index forge github", async (t: TestContext) => {
	await t.test("resolves head", async (t: TestContext) => {
		const github = fake({
			"/git/ref/heads/release/v1": { object: { sha: "a" } },
		});
		const forge = new IndexForgeGitHub(
			{ ...config, branch: "release/v1" },
			github.fetch,
		);

		t.assert.strictEqual(await forge.head(), "a");
		// unauthenticated without an app
		t.assert.strictEqual(github.headers[0]?.authorization, undefined);
	});

	await t.test(
		"authenticates as oauth app through client credentials",
		async (t: TestContext) => {
			const github = fake({ "/git/ref/heads/main": { object: { sha: "a" } } });
			const forge = new IndexForgeGitHub(
				{
					...config,
					oauth: { clientId: "Ov23.client", clientSecret: "secret" },
				},
				github.fetch,
			);

			await forge.head();
			await forge.head();
			// basic authentication on every request, nothing exchanged
			t.assert.deepStrictEqual(github.requests, [
				"/git/ref/heads/main",
				"/git/ref/heads/main",
			]);
			const basic = `Basic ${Buffer.from("Ov23.client:secret").toString("base64")}`;
			t.assert.deepStrictEqual(
				github.headers.map(({ authorization }) => authorization),
				[basic, basic],
			);
		},
	);

	await t.test(
		"authenticates as installation of the app",
		async (t: TestContext) => {
			const { privateKey, publicKey } = generateKeyPairSync("rsa", {
				modulusLength: 2048,
			});
			const app = {
				clientId: "Iv1.client",
				privateKey: Buffer.from(
					privateKey.export({ type: "pkcs1", format: "pem" }),
				),
			};

			let now = Date.parse("2026-12-01T12:00:00Z");
			const github = fake({
				"/installation": { id: 7 },
				"/app/installations/7/access_tokens": {
					token: "ghs_token",
					expires_at: "2026-12-01T13:00:00Z",
				},
				"/git/ref/heads/main": { object: { sha: "a" } },
			});
			// github app taking precedence over an oauth app
			const client = new IndexForgeGitHubClient(
				{
					...config,
					app,
					oauth: { clientId: "Ov23.client", clientSecret: "secret" },
				},
				github.fetch,
				() => now,
			);
			const head = () =>
				client.get(
					Schema.Struct({ object: Schema.Struct({ sha: Schema.String }) }),
					"/git/ref/heads/main",
				);

			// installation looked up and its token created with a json web token of the app
			await head();
			t.assert.deepStrictEqual(github.requests, [
				"/installation",
				"/app/installations/7/access_tokens",
				"/git/ref/heads/main",
			]);
			t.assert.deepStrictEqual(github.methods, ["GET", "POST", "GET"]);
			// token scoped to the repository
			t.assert.deepStrictEqual(JSON.parse(github.bodies[1] ?? "null"), {
				repositories: ["repository"],
			});
			t.assert.strictEqual(
				github.headers[1]?.["content-type"],
				"application/json",
			);
			t.assert.strictEqual(
				github.headers[2]?.authorization,
				"Bearer ghs_token",
			);

			const jwt = github.headers[0]?.authorization?.replace(/^Bearer /, "");
			const [header, payload, signature] = jwt?.split(".") ?? [];
			const decoded = (part: string | undefined) =>
				JSON.parse(Buffer.from(part ?? "", "base64url").toString());
			t.assert.deepStrictEqual(decoded(header), { alg: "RS256", typ: "JWT" });
			// backdated against clock drift, expiring within 10 minutes
			const iat = now / 1000 - 60;
			t.assert.deepStrictEqual(decoded(payload), {
				iat,
				exp: iat + 600,
				iss: "Iv1.client",
			});
			t.assert.ok(
				verify(
					"sha256",
					Buffer.from(`${header}.${payload}`),
					publicKey,
					Buffer.from(signature ?? "", "base64url"),
				),
			);
			t.assert.strictEqual(github.headers[1]?.authorization, `Bearer ${jwt}`);

			// reused while valid
			await head();
			t.assert.strictEqual(github.requests.length, 4);

			// refreshed within a minute of expiry, once for concurrent requests
			now = Date.parse("2026-12-01T12:59:30Z");
			await Promise.all([head(), head()]);
			t.assert.deepStrictEqual(github.requests.slice(4), [
				"/installation",
				"/app/installations/7/access_tokens",
				"/git/ref/heads/main",
				"/git/ref/heads/main",
			]);
		},
	);

	await t.test("walks first-parent ancestry", async (t: TestContext) => {
		// `side` is merged into `c`, listing interleaves it
		const github = fake({
			"/commits?sha=c&per_page=100&page=1": [
				commit("c", ["b", "side"]),
				commit("side", ["a"]),
				commit("b", ["a"], { author: null }),
				commit("a", [], { author: {} }),
			],
		});
		const forge = new IndexForgeGitHub(config, github.fetch);

		const createdAt = Date.parse("2026-11-20T12:00:00Z") / 1000;
		t.assert.deepStrictEqual(await collect(forge.ancestry("c")), [
			{
				hash: "c",
				tree: "tree-c",
				createdAt,
				author: { kind: "github", id: 1 },
			},
			{
				hash: "b",
				tree: "tree-b",
				createdAt,
				author: null,
			},
			{
				hash: "a",
				tree: "tree-a",
				createdAt,
				author: null,
			},
		]);
		t.assert.deepStrictEqual(github.requests, [
			"/commits?sha=c&per_page=100&page=1",
		]);
	});

	await t.test(
		"pages through ancestry, fetching unlisted commits",
		async (t: TestContext) => {
			const shas = Array.from({ length: 150 }, (_, idx) => `c${idx}`);
			const chain = shas.map((sha, idx) =>
				commit(sha, idx === 0 ? [] : [shas[idx - 1]]),
			);
			const listing = chain.toReversed().filter(({ sha }) => sha !== "c10");

			const github = fake({
				"/commits?sha=c149&per_page=100&page=1": listing.slice(0, 100),
				"/commits?sha=c149&per_page=100&page=2": listing.slice(100),
				"/commits/c10": chain[10],
			});
			const forge = new IndexForgeGitHub(config, github.fetch);

			// lazily → stopping early leaves remaining pages untouched
			for await (const _ of forge.ancestry("c149")) {
				break;
			}
			t.assert.deepStrictEqual(github.requests, [
				"/commits?sha=c149&per_page=100&page=1",
			]);

			github.requests.length = 0;
			t.assert.deepStrictEqual(
				(await collect(forge.ancestry("c149"))).map(({ hash }) => hash),
				shas.toReversed(),
			);
			t.assert.deepStrictEqual(github.requests, [
				"/commits?sha=c149&per_page=100&page=1",
				"/commits?sha=c149&per_page=100&page=2",
				"/commits/c10",
			]);
		},
	);

	await t.test("lists blobs of trees", async (t: TestContext) => {
		const github = fake({
			"/git/trees/t?recursive=1": {
				truncated: false,
				tree: [
					{ path: "entities", mode: "040000", type: "tree", sha: "1" },
					{ path: "entities/name", mode: "100644", type: "blob", sha: "2" },
					{ path: "entities/link", mode: "120000", type: "blob", sha: "3" },
					{ path: "vendored", mode: "160000", type: "commit", sha: "4" },
				],
			},
			"/git/trees/truncated?recursive=1": { truncated: true, tree: [] },
			"/git/trees/truncated": { truncated: true, tree: [] },
		});
		const forge = new IndexForgeGitHub(config, github.fetch);

		t.assert.deepStrictEqual(await forge.tree("t"), [
			{ path: "entities/name", mode: "100644", hash: "2" },
			{ path: "entities/link", mode: "120000", hash: "3" },
		]);
		// a single level too large to list
		await t.assert.rejects(
			forge.tree("truncated"),
			IndexGitHubTreeTruncatedError,
		);
	});

	await t.test(
		"lists trees too large to list at once level by level",
		async (t: TestContext) => {
			const tree = (
				entries: [path: string, type: "blob" | "tree", sha: string][],
				truncated = false,
			) => ({
				truncated,
				tree: entries.map(([path, type, sha]) => ({
					path,
					type,
					sha,
					mode: type === "tree" ? "040000" : "100644",
				})),
			});
			const github = fake({
				// root and `entities` too large, its shards aren't
				"/git/trees/root?recursive=1": tree([], true),
				"/git/trees/root": tree([
					["README.md", "blob", "readme"],
					["entities", "tree", "entities"],
				]),
				"/git/trees/entities?recursive=1": tree([], true),
				"/git/trees/entities": tree([
					["brands", "tree", "brands"],
					["devices", "tree", "devices"],
				]),
				"/git/trees/brands?recursive=1": tree([
					["ab", "tree", "ab"],
					["ab/v1-name.json", "blob", "acme"],
				]),
				"/git/trees/devices?recursive=1": tree([
					["cd/v1-name.json", "blob", "bulb"],
				]),
			});
			const forge = new IndexForgeGitHub(config, github.fetch);

			t.assert.deepStrictEqual(await forge.tree("root"), [
				{ path: "README.md", mode: "100644", hash: "readme" },
				{
					path: "entities/brands/ab/v1-name.json",
					mode: "100644",
					hash: "acme",
				},
				{
					path: "entities/devices/cd/v1-name.json",
					mode: "100644",
					hash: "bulb",
				},
			]);
			t.assert.deepStrictEqual(github.requests, [
				"/git/trees/root?recursive=1",
				"/git/trees/root",
				"/git/trees/entities?recursive=1",
				"/git/trees/entities",
				"/git/trees/brands?recursive=1",
				"/git/trees/devices?recursive=1",
			]);
		},
	);

	await t.test(
		"diffs trees level by level where they differ",
		async (t: TestContext) => {
			const tree = (
				entries: [
					path: string,
					type: "blob" | "tree",
					sha: string,
					mode?: string,
				][],
			) => ({
				truncated: false,
				tree: entries.map(([path, type, sha, mode]) => ({
					path,
					type,
					sha,
					mode: mode ?? (type === "tree" ? "040000" : "100644"),
				})),
			});
			const github = fake({
				"/git/trees/root-a": tree([
					["README.md", "blob", "readme"],
					["entities", "tree", "entities-a"],
					["link", "blob", "link"],
				]),
				"/git/trees/root-b": tree([
					["README.md", "blob", "readme"],
					["entities", "tree", "entities-b"],
					["link", "blob", "link", "120000"],
					["added", "tree", "added"],
				]),
				"/git/trees/root-c": tree([
					["README.md", "blob", "readme-c"],
					["entities", "tree", "entities-b"],
					["link", "blob", "link", "120000"],
					["added", "tree", "added"],
				]),
				"/git/trees/entities-a": tree([
					["devices", "tree", "devices-a"],
					["brands", "tree", "brands"],
				]),
				"/git/trees/entities-b": tree([
					["devices", "tree", "devices-b"],
					["brands", "tree", "brands"],
				]),
				"/git/trees/devices-a": tree([
					["ab", "tree", "ab-a"],
					["cd", "tree", "cd"],
				]),
				"/git/trees/devices-b": tree([
					["ab", "tree", "ab-b"],
					["cd", "tree", "cd"],
				]),
				"/git/trees/ab-a": tree([
					["x.json", "blob", "x"],
					["removed", "tree", "removed"],
				]),
				"/git/trees/ab-b": tree([
					["x.json", "blob", "x-b"],
					["y.json", "blob", "y"],
				]),
				// present on a single side → listed as a whole
				"/git/trees/removed?recursive=1": tree([["z.json", "blob", "z"]]),
				"/git/trees/added?recursive=1": tree([["n.json", "blob", "n"]]),
			});
			const forge = new IndexForgeGitHub(config, github.fetch);
			const blob = (hash: string, mode = "100644") => ({ mode, hash });

			t.assert.deepStrictEqual(await forge.diff("root-a", "root-a"), []);
			t.assert.deepStrictEqual(github.requests, []);

			t.assert.deepStrictEqual(await forge.diff("root-a", "root-b"), [
				{
					path: "entities/devices/ab/x.json",
					before: blob("x"),
					after: blob("x-b"),
				},
				{
					path: "entities/devices/ab/removed/z.json",
					before: blob("z"),
					after: null,
				},
				{ path: "entities/devices/ab/y.json", before: null, after: blob("y") },
				{
					path: "link",
					before: blob("link"),
					after: blob("link", "120000"),
				},
				{ path: "added/n.json", before: null, after: blob("n") },
			]);
			// unchanged subtrees (`brands`, `cd`) not descended into
			t.assert.deepStrictEqual(github.requests, [
				"/git/trees/root-a",
				"/git/trees/root-b",
				"/git/trees/entities-a",
				"/git/trees/entities-b",
				"/git/trees/devices-a",
				"/git/trees/devices-b",
				"/git/trees/ab-a",
				"/git/trees/ab-b",
				"/git/trees/removed?recursive=1",
				"/git/trees/added?recursive=1",
			]);

			// levels of the shared side carried over
			github.requests.length = 0;
			t.assert.deepStrictEqual(await forge.diff("root-b", "root-c"), [
				{
					path: "README.md",
					before: blob("readme"),
					after: blob("readme-c"),
				},
			]);
			t.assert.deepStrictEqual(github.requests, ["/git/trees/root-c"]);
		},
	);

	await t.test("decodes blobs", async (t: TestContext) => {
		const github = fake({
			"/git/blobs/base64": {
				content: Buffer.from("ä").toString("base64"),
				encoding: "base64",
			},
			"/git/blobs/utf-8": { content: "ä", encoding: "utf-8" },
		});
		const forge = new IndexForgeGitHub(config, github.fetch);

		t.assert.strictEqual((await forge.blob("base64")).toString("utf-8"), "ä");
		t.assert.strictEqual((await forge.blob("utf-8")).toString("utf-8"), "ä");
	});

	await t.test("surfaces failed requests", async (t: TestContext) => {
		const forge = new IndexForgeGitHub(config, fake({}).fetch);

		await t.assert.rejects(
			forge.blob("absent"),
			(error) =>
				error instanceof IndexGitHubRequestError &&
				error.status === 404 &&
				error.body === "missing",
		);
	});

	await t.test("verifies webhook signature", (t: TestContext) => {
		const forge = new IndexForgeGitHub(config, fake({}).fetch);

		const body = Buffer.from('{"ref":"refs/heads/main"}');
		const signature = `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}`;

		t.assert.strictEqual(forge.genuine(signature, body), true);
		t.assert.strictEqual(forge.genuine(signature, Buffer.from("{}")), false);
		t.assert.strictEqual(forge.genuine("sha256=00", body), false);
		t.assert.strictEqual(forge.tracks("refs/heads/main"), true);
		t.assert.strictEqual(forge.tracks("refs/heads/other"), false);
	});
});
