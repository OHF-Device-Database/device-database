import { parseStrict, parseToValueStrict, type RootNode } from "jsonc-morph";

/** comments and trailing commas, remaining json5 extensions are rejected */
const JSONC = { allowComments: true, allowTrailingCommas: true };

/** `.json` strictly, `.jsonc` additionally allowing comments and trailing commas, throws when malformed */
export const parseIndexJson = (path: string, text: string): unknown =>
	parseToValueStrict(text, path.endsWith(".jsonc") ? JSONC : undefined);

/** as {@link parseIndexJson}, retaining comments and formatting */
export const parseIndexJsonTree = (path: string, text: string): RootNode => {
	// tree parsing doesn't reject comments when disallowed
	parseIndexJson(path, text);
	return parseStrict(text, path.endsWith(".jsonc") ? JSONC : undefined);
};
