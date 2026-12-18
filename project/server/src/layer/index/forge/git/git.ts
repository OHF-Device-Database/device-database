import { type ChildProcessByStdio, execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { promisify } from "node:util";

import { changes } from "../base.ts";

import type {
	IndexForge,
	IndexForgeChange,
	IndexForgeCommit,
	IndexForgeEntry,
} from "../base.ts";

const exec = promisify(execFile);

export class IndexForgeGitObjectMissingError extends Error {
	constructor(public hash: string) {
		super(`object <${hash}> missing`);
		Object.setPrototypeOf(this, IndexForgeGitObjectMissingError.prototype);
	}
}

export type IndexForgeGitConfig = {
	/** working tree or bare repository */
	directory: string;
	branch: string;
};

/**
 * reads a repository on the filesystem through the `git` binary, commits carry no author
 *
 * blobs are read through a single `git cat-file --batch`, released by {@link close}
 */
export class IndexForgeGit implements IndexForge, AsyncDisposable {
	private batch:
		| {
				process: ChildProcessByStdio<Writable, Readable, null>;
				/** bytes read past what was consumed */
				pending: Buffer;
				/** called once more bytes arrived, or the process ended */
				wake: (() => void) | undefined;
				ended: boolean;
		  }
		| undefined;
	/** serializes requests to the batch process, answers arrive in order */
	private queue: Promise<unknown> = Promise.resolve();

	constructor(private readonly config: IndexForgeGitConfig) {}

	private async git(args: string[]): Promise<Buffer> {
		const { stdout } = await exec(
			"git",
			["-C", this.config.directory, ...args],
			{
				encoding: "buffer",
				maxBuffer: Number.POSITIVE_INFINITY,
			},
		);
		return stdout;
	}

	async head(): Promise<string> {
		return (
			await this.git([
				"rev-parse",
				"--verify",
				`refs/heads/${this.config.branch}^{commit}`,
			])
		)
			.toString("utf-8")
			.trim();
	}

	/** streamed, stopping early ends `git rev-list` */
	async *ancestry(hash: string): AsyncIterable<IndexForgeCommit> {
		const child = spawn(
			"git",
			[
				"-C",
				this.config.directory,
				"rev-list",
				"--first-parent",
				"--no-commit-header",
				"--format=%H %T %ct",
				hash,
			],
			{ stdio: ["ignore", "pipe", "pipe"] },
		);
		let stderr = "";
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf-8");
		});
		const exited = new Promise<number | null>((resolve) =>
			child.once("close", resolve),
		);

		try {
			for await (const line of createInterface({ input: child.stdout })) {
				const [commit, tree, createdAt] = line.split(" ");
				if (
					typeof commit === "undefined" ||
					typeof tree === "undefined" ||
					typeof createdAt === "undefined"
				) {
					continue;
				}

				yield {
					hash: commit,
					tree,
					createdAt: Number(createdAt),
					author: null,
				};
			}

			const code = await exited;
			if (code !== 0) {
				throw new Error(`git rev-list exited with <${code}>: ${stderr.trim()}`);
			}
		} finally {
			if (child.exitCode === null) {
				child.kill();
			}
		}
	}

	/** blobs only, submodules (commits) aren't part of the tree */
	async tree(hash: string): Promise<IndexForgeEntry[]> {
		const entries: IndexForgeEntry[] = [];
		for (const record of (await this.git(["ls-tree", "-r", "-z", hash]))
			.toString("utf-8")
			.split("\0")) {
			// `<mode> <type> <hash>\t<path>`
			const [, mode, type, blob, path] =
				/^(\d+) (\w+) ([0-9a-f]+)\t(.*)$/s.exec(record) ?? [];
			if (
				type === "blob" &&
				typeof mode !== "undefined" &&
				typeof blob !== "undefined" &&
				typeof path !== "undefined"
			) {
				entries.push({ path, mode, hash: blob });
			}
		}

		return entries;
	}

	/** listed locally → cheap enough to diff complete listings */
	async diff(from: string, to: string): Promise<IndexForgeChange[]> {
		return changes(await this.tree(from), await this.tree(to));
	}

	blob(hash: string): Promise<Buffer> {
		const read = this.queue.then(() => this.read(hash));
		// failures don't block succeeding requests
		this.queue = read.catch(() => undefined);
		return read;
	}

	private spawnBatch(): NonNullable<IndexForgeGit["batch"]> {
		const process = spawn(
			"git",
			["-C", this.config.directory, "cat-file", "--batch"],
			{ stdio: ["pipe", "pipe", "inherit"] },
		);
		const batch: NonNullable<IndexForgeGit["batch"]> = {
			process,
			pending: Buffer.alloc(0),
			wake: undefined,
			ended: false,
		};
		process.stdout.on("data", (chunk: Buffer) => {
			batch.pending = Buffer.concat([batch.pending, chunk]);
			batch.wake?.();
		});
		process.stdout.once("close", () => {
			batch.ended = true;
			batch.wake?.();
		});

		return batch;
	}

	/** consumes `size` bytes, or up to and including the next newline when `null` */
	private async take(size: number | null): Promise<Buffer> {
		this.batch ??= this.spawnBatch();
		const batch = this.batch;

		while (true) {
			const end = size === null ? batch.pending.indexOf(0x0a) + 1 : size;
			if (end > 0 && batch.pending.length >= end) {
				const taken = batch.pending.subarray(0, end);
				batch.pending = batch.pending.subarray(end);
				return taken;
			}
			if (batch.ended) {
				throw new Error("git cat-file ended unexpectedly");
			}

			await new Promise<void>((resolve) => {
				batch.wake = resolve;
			});
			batch.wake = undefined;
		}
	}

	private async read(hash: string): Promise<Buffer> {
		this.batch ??= this.spawnBatch();
		this.batch.process.stdin.write(`${hash}\n`);

		// `<hash> <type> <size>`, or `<hash> missing`
		const header = (await this.take(null)).toString("utf-8").trim();
		const [, type, size] = header.split(" ");
		if (typeof size === "undefined") {
			throw new IndexForgeGitObjectMissingError(hash);
		}

		const content = Buffer.from(await this.take(Number(size)));
		// trailing newline
		await this.take(1);
		if (type !== "blob") {
			throw new IndexForgeGitObjectMissingError(hash);
		}

		return content;
	}

	/** ends the batch process blobs are read through */
	async close(): Promise<void> {
		const batch = this.batch;
		this.batch = undefined;
		if (typeof batch === "undefined" || batch.ended) {
			return;
		}

		const closed = new Promise((resolve) =>
			batch.process.once("close", resolve),
		);
		batch.process.stdin.end();
		await closed;
	}

	[Symbol.asyncDispose](): Promise<void> {
		return this.close();
	}
}
