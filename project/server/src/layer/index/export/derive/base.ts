import categorizedIntegrations from "../../../../data/categorized-integrations.json" with {
	type: "json",
};
import { parseIndexJsonTree } from "../../json.ts";
import { type LinkResource, linkUri } from "../../locate.ts";

import type { IndexExportNode } from "../tree.ts";

/** derived device as read by the export */
export type IndexExportableDevice = {
	id: string;
	integration: string;
	manufacturer: string;
	model: string | null;
	model_id: string | null;
	derived_device_id_canonical: string | null;
};

/** `ha_connectivity` entries that map to "v1-connectivity" trait options */
const HA_CONNECTIVITY: ReadonlyMap<string, string> = new Map([
	["zigbee", "zigbee"],
	["zwave", "zwave"],
	["bluetooth", "bluetooth"],
	["infrared", "infrared"],
	["knx", "knx"],
	["modbus", "modbus"],
	["dali", "dali"],
	["lorawan", "lorawan"],
]);

/** integrations that only state a single transport */
export const CONNECTIVITY: ReadonlyMap<string, string> = new Map(
	Object.entries(categorizedIntegrations).flatMap(([integration, manifest]) => {
		const connectivity =
			"ha_connectivity" in manifest ? manifest.ha_connectivity : undefined;

		if (typeof connectivity === "undefined") {
			return [];
		}
		if (connectivity.length !== 1) {
			return [];
		}

		const first = connectivity[0];

		const option = HA_CONNECTIVITY.get(first);
		return typeof option === "undefined"
			? []
			: [[integration, option] as const];
	}),
);

/**
 * integrations whose devices operate locally ("v1-local-operation")
 *
 * ruled out by a `cloud` path in `ha_connectivity` or a `cloud_*` `ha_iot_class`, implied by any other path (e.g. `network`, `zigbee`, `bluetooth`)
 */
export const LOCAL_OPERATION: ReadonlyMap<string, boolean> = new Map(
	Object.entries(categorizedIntegrations).flatMap(
		([integration, manifest]): [string, boolean][] => {
			const connectivity: readonly string[] =
				"ha_connectivity" in manifest ? manifest.ha_connectivity : [];

			const iotClass =
				"ha_iot_class" in manifest ? manifest.ha_iot_class : undefined;

			if (
				connectivity.includes("cloud") ||
				iotClass === "cloud_push" ||
				iotClass === "cloud_polling"
			) {
				return [[integration, false]];
			}
			if (connectivity.length > 0) {
				return [[integration, true]];
			}

			return [];
		},
	),
);

type DerivedSource =
	| { kind: "ha-telemetry" | "inferred" }
	| { kind: "database"; value: "csa" };

/** file `<path>.json` holding `contents` */
const file = (
	path: string,
	contents: unknown,
): readonly [string, IndexExportNode] => [
	`${path}.json`,
	{
		content: parseIndexJsonTree(
			`${path}.json`,
			`${JSON.stringify(contents, null, 2)}\n`,
		),
	},
];

/** node of a `value` encoding trait, `path` being that of the trait */
export const valued = (
	path: string,
	value: unknown,
	source: DerivedSource,
): readonly [string, IndexExportNode] => file(path, { value, source });

/** node of a `value` encoding trait of `pattern.multiple`, `path` being that of the trait, `values` in order */
export const valuedAll = (
	path: string,
	values: readonly unknown[],
	source: DerivedSource,
): readonly [string, IndexExportNode] => file(path, { values, source });

/** node of a `link` encoding trait, `path` being that of the trait */
export const linked = (
	path: string,
	resource: LinkResource,
	identifier: string,
	source: DerivedSource,
): readonly [string, IndexExportNode] =>
	file(path, { link: linkUri(resource, identifier), source });

/** node of a `link` encoding trait of `pattern.multiple`, `path` being that of the trait, `identifiers` in order */
export const linkedAll = (
	path: string,
	resource: LinkResource,
	identifiers: readonly string[],
	source: DerivedSource,
): readonly [string, IndexExportNode] =>
	file(path, { links: identifiers.map((id) => linkUri(resource, id)), source });
