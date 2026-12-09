// matter device types of the latest data model of connectedhomeip, those describing what a device is
//
// data_model/
// ├── 1.4
// ├── 1.4.1
// ├── ...
// ├── 1.5
// │   └── device_types
// │       ├── BaseDeviceType.xml
// │       ├── OnOffLight.xml
// │       ├── RootNodeDeviceType.xml
// │       └── ...
// ├── README.md
// └── errata_future.yaml
//
// OnOffLight.xml (abridged), simple endpoint type → retained
//   <deviceType id="0x0100" name="On/Off Light" revision="4">
//     <classification class="simple" scope="endpoint"/>
//     ...
//   </deviceType>
//
// RootNodeDeviceType.xml (abridged), node type → skipped
//   <deviceType id="0x0016" name="Root Node" revision="5">
//     <classification class="node" scope="node"/>
//     ...
//   </deviceType>
//
// BaseDeviceType.xml (abridged), abstract without id and classification → skipped
//   <deviceType name="Base Device Type" revision="3">
//     ...
//   </deviceType>

import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const {
	values: { "connectedhomeip-directory": connectedhomeipDirectory, out },
} = parseArgs({
	options: {
		"connectedhomeip-directory": { type: "string", default: "connectedhomeip" },
		out: { type: "string", default: "out/matter-device-types.json" },
	},
});

const dataModel = join(connectedhomeipDirectory, "data_model");

const version = (await readdir(dataModel))
	.filter((name) => /^[0-9]+(\.[0-9]+)*$/.test(name))
	.toSorted((a, b) => {
		const [x, y] = [a, b].map((name) => name.split(".").map(Number));
		for (let i = 0; i < Math.max(x.length, y.length); i++) {
			const difference = (x[i] ?? 0) - (y[i] ?? 0);
			if (difference !== 0) {
				return difference;
			}
		}
		return 0;
	})
	.at(-1);
if (typeof version === "undefined") {
	console.error(`[!] no data model version in <${dataModel}>`);
	process.exit(1);
}

const directory = join(dataModel, version, "device_types");

/** zero-padded, lower-case hex as written in the matter specification, e.g. `0x0100` */
const result: Record<string, { name: string }> = {};
for (const name of (await readdir(directory)).toSorted()) {
	if (!name.endsWith(".xml")) {
		continue;
	}

	const xml = await readFile(join(directory, name), "utf-8");
	const attribute = (tag: string | undefined, key: string) =>
		tag?.match(new RegExp(`\\s${key}="([^"]*)"`))?.[1];
	const root = xml.match(/<deviceType\s[^>]*>/)?.[0];
	const classification = xml.match(/<classification\s[^>]*>/)?.[0];

	// utility (e.g. root node, bridged node), node scoped and abstract (base device type) types don't describe what a device is
	if (
		attribute(classification, "class") !== "simple" ||
		attribute(classification, "scope") !== "endpoint"
	) {
		continue;
	}

	const id = attribute(root, "id");
	const title = attribute(root, "name");
	if (typeof id === "undefined" || typeof title === "undefined") {
		console.error(`[!] malformed <${name}>`);
		process.exit(1);
	}

	result[`0x${Number.parseInt(id, 16).toString(16).padStart(4, "0")}`] = {
		name: title
			.replaceAll("&quot;", '"')
			.replaceAll("&apos;", "'")
			.replaceAll("&lt;", "<")
			.replaceAll("&gt;", ">")
			.replaceAll("&amp;", "&"),
	};
}

await writeFile(
	out,
	`${JSON.stringify(
		Object.fromEntries(
			Object.entries(result).toSorted(([a], [b]) => (a < b ? -1 : 1)),
		),
		null,
		2,
	)}\n`,
);

console.error(
	`${Object.keys(result).length} device types of data model <${version}>`,
);
