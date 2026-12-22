import { stringifyYaml } from "@redocly/openapi-core";

// top-level keys of an openapi 3 document, in the order they're conventionally laid out in
const ORDER = [
	"openapi",
	"info",
	"jsonSchemaDialect",
	"servers",
	"security",
	"tags",
	"externalDocs",
	"paths",
	"webhooks",
	"components",
];

/** serializes a bundled document, top-level keys in conventional order, others (e.g. extensions) last */
export const dump = (document: unknown, format: "yaml" | "json"): string => {
	if (
		typeof document !== "object" ||
		document === null ||
		Array.isArray(document)
	) {
		throw new Error("bundled document isn't an object");
	}

	const entries = Object.entries(document);
	const sorted = Object.fromEntries([
		...ORDER.flatMap((key) => entries.filter(([other]) => other === key)),
		...entries.filter(([key]) => !ORDER.includes(key)),
	]);

	return format === "json"
		? JSON.stringify(sorted, null, 2)
		: stringifyYaml(sorted, { noRefs: true, lineWidth: -1 });
};
