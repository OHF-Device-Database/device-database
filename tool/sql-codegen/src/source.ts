import { isTrivia, LexError, lex } from "./lex.ts";

import type { Token } from "./lex.ts";

export const COMMANDS = [":one", ":many", ":exec"] as const;
export type Command = (typeof COMMANDS)[number];

export type SourceParameter = {
	/** name without sigil, e.g. `id` for `@id` */
	name: string;
	/** 1-based index used in the rewritten statement (`?<index>`) */
	index: number;
};

/**
 * explicitly typed output column (`-- column: <name> <declared type> [not null]`)
 * for columns sqlite can't attribute a declared type to (e.g. expressions)
 */
export type SourceColumnAnnotation = {
	name: string;
	/** interpreted like the declared type of a table column */
	declared: string;
	notNull: boolean;
	line: number;
};

export type SourceQuery = {
	name: string;
	command: Command;
	/** statement as written (with included queries expanded), used for documentation */
	original: string;
	/** statement with named parameters rewritten to numbered parameters (`?<index>`) */
	statement: string;
	/** ordered by index */
	parameters: SourceParameter[];
	columns: SourceColumnAnnotation[];
	/** comments preceding the statement (including column annotations) */
	comments: string[];
	/** 1-based line of the `-- name:` annotation */
	line: number;
};

export class SourceError extends Error {
	readonly path: string | undefined;
	readonly line: number;

	constructor(message: string, line: number, path?: string) {
		super(`${path ?? "<source>"}:${line}: ${message}`);
		this.name = "SourceError";
		this.path = path;
		this.line = line;
	}
}

const ANNOTATION = /^--\s*name:\s*(?<name>\S+)\s+(?<command>:\S+)\s*$/;
const ANNOTATION_COLUMN =
	/^--\s*column:\s*(?:"(?<quoted>(?:[^"]|"")+)"|(?<name>\S+))\s+(?<declared>.*?)\s*$/;
const NOT_NULL = /\s*\bnot\s+null$/i;
const ANNOTATION_INCLUDE_PREFIX = /^--\s*include:/;
const ANNOTATION_INCLUDE =
	/^--\s*include:\s*(?<query>\S+)\s+as\s+(?<cte>[a-z_][a-z0-9_$]*)(?:\s+(?<materialized>(?:not\s+)?materialized))?\s*$/i;

type SourceInclude = {
	query: string;
	cte: string;
	materialized: "materialized" | "not materialized" | undefined;
	line: number;
	start: number;
};

const isWord = (token: Token | undefined, word: string): boolean =>
	token?.kind === "word" && token.text.toLowerCase() === word;

const isPunctuation = (token: Token | undefined, text: string): boolean =>
	token?.kind === "other" && token.text === text;

/** lower-cased names of the common table expressions a statement defines itself (best effort) */
const cteNames = (tokens: Token[]): string[] => {
	const words = tokens.filter((t) => !isTrivia(t));
	if (!isWord(words[0], "with")) {
		return [];
	}

	// index after the parenthesized group opening at `i`, `i` if there isn't one
	const skipGroup = (i: number): number => {
		if (!isPunctuation(words[i], "(")) {
			return i;
		}
		let depth = 0;
		for (let j = i; j < words.length; j++) {
			if (isPunctuation(words[j], "(")) {
				depth++;
			} else if (isPunctuation(words[j], ")") && --depth === 0) {
				return j + 1;
			}
		}
		return words.length;
	};

	const names: string[] = [];
	let i = isWord(words[1], "recursive") ? 2 : 1;
	while (i < words.length) {
		const name = words[i] as Token;
		if (name.kind === "word") {
			names.push(name.text.toLowerCase());
		} else if (name.kind === "identifier-quoted") {
			const quote = name.text[0] as string;
			names.push(
				name.text
					.slice(1, -1)
					.replaceAll(quote === "[" ? "]" : quote.repeat(2), quote)
					.toLowerCase(),
			);
		} else {
			break;
		}

		// optional column list
		i = skipGroup(i + 1);
		if (!isWord(words[i], "as")) {
			break;
		}
		i++;
		if (isWord(words[i], "not")) {
			i++;
		}
		if (isWord(words[i], "materialized")) {
			i++;
		}
		i = skipGroup(i);
		if (!isPunctuation(words[i], ",")) {
			break;
		}
		i++;
	}
	return names;
};

const lineOf = (source: string, offset: number): number => {
	let line = 1;
	for (let i = 0; i < offset; i++) {
		if (source[i] === "\n") {
			line++;
		}
	}
	return line;
};

const isCommand = (command: string): command is Command =>
	(COMMANDS as readonly string[]).includes(command);

/**
 * splits a file into queries, each preceded by a sqlc-style annotation (`-- name: <Name> <:command>`)
 * and terminated by a semicolon (or end of file)
 *
 * `-- include: <Name> as <cte> [[not] materialized]` prepends another query of the same file
 * as a common table expression
 */
export const parseSource = (source: string, path?: string): SourceQuery[] => {
	let tokens: Token[];
	try {
		tokens = lex(source);
	} catch (e) {
		if (e instanceof LexError) {
			throw new SourceError(e.message, lineOf(source, e.offset), path);
		}
		throw e;
	}

	const parsed: {
		name: string;
		command: Command;
		tokens: Token[];
		columns: SourceColumnAnnotation[];
		includes: SourceInclude[];
		comments: string[];
		line: number;
	}[] = [];

	let i = 0;
	while (i < tokens.length) {
		const token = tokens[i] as Token;

		const annotation =
			token.kind === "comment-line" ? ANNOTATION.exec(token.text) : null;
		if (annotation === null) {
			if (!isTrivia(token)) {
				throw new SourceError(
					`statement without preceding annotation (expected "-- name: <Name> <${COMMANDS.join(" | ")}>")`,
					lineOf(source, token.start),
					path,
				);
			}
			i++;
			continue;
		}

		const line = lineOf(source, token.start);
		const { name, command } = annotation.groups as {
			name: string;
			command: string;
		};
		if (!isCommand(command)) {
			throw new SourceError(
				`unexpected command <${command}> (allowed: ${COMMANDS.map((c) => `"${c}"`).join(", ")})`,
				line,
				path,
			);
		}

		i++;
		const body: Token[] = [];
		while (i < tokens.length) {
			const t = tokens[i] as Token;
			i++;
			if (t.kind === "semicolon") {
				break;
			}
			body.push(t);
		}

		// leading and trailing trivia is not part of the statement
		// (a trailing line comment would otherwise swallow anything appended to the statement)
		const first = body.findIndex((t) => !isTrivia(t));
		const last = body.findLastIndex((t) => !isTrivia(t));
		if (first === -1) {
			throw new SourceError(`query <${name}> is empty`, line, path);
		}
		const statementTokens = body.slice(first, last + 1);

		const columns: SourceColumnAnnotation[] = [];
		const includes: SourceInclude[] = [];
		const comments: string[] = [];
		for (const t of body.slice(0, first)) {
			if (t.kind === "whitespace") {
				continue;
			}
			comments.push(t.text);

			if (t.kind === "comment-line" && ANNOTATION_INCLUDE_PREFIX.test(t.text)) {
				const include = ANNOTATION_INCLUDE.exec(t.text);
				const includeLine = lineOf(source, t.start);
				if (include === null) {
					throw new SourceError(
						`malformed include annotation (expected "-- include: <Name> as <cte> [[not] materialized]")`,
						includeLine,
						path,
					);
				}
				const groups = include.groups as {
					query: string;
					cte: string;
					materialized: string | undefined;
				};
				includes.push({
					query: groups.query,
					cte: groups.cte,
					materialized: groups.materialized
						?.toLowerCase()
						.split(/\s+/)
						.join(" ") as SourceInclude["materialized"],
					line: includeLine,
					start: t.start,
				});
				continue;
			}

			const column =
				t.kind === "comment-line" ? ANNOTATION_COLUMN.exec(t.text) : null;
			if (column === null) {
				continue;
			}

			const groups = column.groups as {
				quoted: string | undefined;
				name: string | undefined;
				declared: string;
			};
			const notNull = NOT_NULL.test(groups.declared);
			const declared = groups.declared.replace(NOT_NULL, "");
			const columnLine = lineOf(source, t.start);
			if (declared === "") {
				throw new SourceError(
					`column annotation without type (expected "-- column: <name> <type> [not null]")`,
					columnLine,
					path,
				);
			}
			columns.push({
				name: groups.quoted?.replaceAll('""', '"') ?? (groups.name as string),
				declared,
				notNull,
				line: columnLine,
			});
		}

		const positional = statementTokens.find(
			(t) => t.kind === "parameter-positional",
		);
		if (typeof positional !== "undefined") {
			throw new SourceError(
				`query <${name}> uses positional parameter <${positional.text}>, which can't be named, use a named parameter instead (e.g. "@id")`,
				lineOf(source, positional.start),
				path,
			);
		}

		parsed.push({
			name,
			command,
			tokens: statementTokens,
			columns,
			includes,
			comments,
			line,
		});
	}

	// queries may be included before they're defined, so includes are expanded once all are known
	const byName = new Map(parsed.map((query) => [query.name, query]));
	const expanded = new Map<string, Token[]>();
	const expand = (query: (typeof parsed)[number], chain: string[]): Token[] => {
		const cached = expanded.get(query.name);
		if (typeof cached !== "undefined") {
			return cached;
		}
		if (query.includes.length === 0) {
			expanded.set(query.name, query.tokens);
			return query.tokens;
		}

		const own = cteNames(query.tokens);
		const seen = new Set<string>();
		const ctes: Token[] = [];
		const text = (text: string, start: number): Token => ({
			kind: "other",
			start,
			end: start,
			text,
		});
		for (const include of query.includes) {
			const fail = (message: string) =>
				new SourceError(`query <${query.name}> ${message}`, include.line, path);

			const included = byName.get(include.query);
			if (typeof included === "undefined") {
				throw fail(`includes unknown query <${include.query}>`);
			}
			if (included.command === ":exec") {
				throw fail(
					`includes <${included.command}> query <${included.name}>, which doesn't return rows`,
				);
			}
			if (chain.includes(included.name)) {
				const cycle = chain.slice(chain.indexOf(included.name));
				throw fail(
					`closes an include cycle (${[...cycle, included.name].join(" → ")})`,
				);
			}
			const cte = include.cte.toLowerCase();
			if (seen.has(cte)) {
				throw fail(`includes more than one query as <${include.cte}>`);
			}
			if (own.includes(cte)) {
				throw fail(
					`includes <${included.name}> as <${include.cte}>, which it already defines`,
				);
			}
			seen.add(cte);

			const body = expand(included, [...chain, included.name]);
			ctes.push(
				text(
					`${ctes.length === 0 ? "" : ", "}${include.cte} as ${typeof include.materialized === "undefined" ? "" : `${include.materialized} `}(\n`,
					include.start,
				),
				...body,
				text("\n)", include.start),
			);
		}

		const start = query.tokens[0]?.start ?? 0;
		let tokens: Token[];
		if (isWord(query.tokens[0], "with")) {
			const next = query.tokens.findIndex((t, j) => j > 0 && !isTrivia(t));
			const keyword = isWord(query.tokens[next], "recursive") ? next : 0;
			tokens = [
				...query.tokens.slice(0, keyword + 1),
				text(" ", start),
				...ctes,
				text(",", start),
				...query.tokens.slice(keyword + 1),
			];
		} else {
			tokens = [
				text("with ", start),
				...ctes,
				text("\n", start),
				...query.tokens,
			];
		}
		expanded.set(query.name, tokens);
		return tokens;
	};

	return parsed.map((query) => {
		const tokens = expand(query, [query.name]);

		const parameters = new Map<string, SourceParameter>();
		let statement = "";
		for (const t of tokens) {
			if (t.kind === "parameter-named") {
				const parameterName = t.text.slice(1);
				let parameter = parameters.get(parameterName);
				if (typeof parameter === "undefined") {
					parameter = { name: parameterName, index: parameters.size + 1 };
					parameters.set(parameterName, parameter);
				}
				statement += `?${parameter.index}`;
				continue;
			}

			statement += t.text;
		}

		return {
			name: query.name,
			command: query.command,
			original: tokens.map((t) => t.text).join(""),
			statement,
			parameters: [...parameters.values()],
			columns: query.columns,
			comments: query.comments,
			line: query.line,
		};
	});
};
