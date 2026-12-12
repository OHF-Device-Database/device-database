import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { haCategoryFilter } from "./ha-category-filter.ts";

const {
	values: { "core-directory": coreDirectory, out },
} = parseArgs({
	options: {
		"core-directory": { type: "string", default: "core" },
		out: { type: "string", default: "out/ha-categories.json" },
	},
});

type HaCategory = {
	slug: string;
	name: string;
	description?: string;
	icon?: string;
	subcategories?: { slug: string; name: string; icon?: string }[];
};
const parsed: HaCategory[] = JSON.parse(
	await readFile(
		join(
			coreDirectory,
			"homeassistant",
			"generated",
			"integration_categories.json",
		),
		"utf-8",
	),
);

/** ids as referenced by manifests, subcategories prefixed with their parent (`<parent>.<sub>`) */
const result: Record<
	string,
	{ name: string; description?: string; icon?: string; parent?: string }
> = {};
for (const { slug, name, description, icon, subcategories } of parsed) {
	result[slug] = { name, description, icon };
	for (const subcategory of subcategories ?? []) {
		result[`${slug}.${subcategory.slug}`] = {
			name: subcategory.name,
			icon: subcategory.icon,
			parent: slug,
		};
	}
}

{
	let valid = true;
	for (const haCategory of haCategoryFilter) {
		if (typeof result[haCategory] === "undefined") {
			console.error(
				`[!] filter references non-existent ha category <${haCategory}>`,
			);
			valid = false;
		}
	}

	const excluded = new Set(haCategoryFilter);
	for (const [id, { parent }] of Object.entries(result)) {
		if (excluded.has(id)) {
			delete result[id];
		} else if (typeof parent !== "undefined" && excluded.has(parent)) {
			console.error(
				`[!] ha category <${id}> is retained while its parent <${parent}> is filtered`,
			);
			valid = false;
		}
	}

	if (!valid) {
		process.exit(1);
	}
}

await writeFile(out, `${JSON.stringify(result, null, 2)}\n`);
