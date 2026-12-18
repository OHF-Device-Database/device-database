import { Schema } from "effect";

import { Category } from "./categories.ts";
import categorizedIntegrations from "./categorized-integrations.json" with {
	type: "json",
};

export const DeviceCategoryId = Category;

export const DeviceCategoryIdValue = Schema.Enums(DeviceCategoryId);
export type DeviceCategoryIdValue = typeof DeviceCategoryIdValue.Type;

export const isDeviceCategoryIdValue = Schema.is(DeviceCategoryIdValue);

export type DeviceCategory = {
	id: DeviceCategoryIdValue;
	source: "integration-manual" | "integration-inferred";
};

export enum DeviceConnectivity {
	Offline = "offline",
	Online = "online",
}

export const DeviceConnectivityValue = Schema.Enums(DeviceConnectivity);
export type DeviceConnectivityValue = typeof DeviceConnectivityValue.Type;

const isDeviceConnectivityValue = Schema.is(DeviceConnectivityValue);

/** integration → categories */
export const integrationCategories: ReadonlyMap<
	string,
	readonly DeviceCategory[]
> = new Map(
	Object.entries(categorizedIntegrations).flatMap(
		([integration, manifest]): [string, DeviceCategory[]][] => {
			if (!("category" in manifest)) {
				return [];
			}

			const source = manifest.category.inferred
				? "integration-inferred"
				: ("integration-manual" as const);

			return [
				[
					integration,
					manifest.category.classified.flatMap((category) =>
						isDeviceCategoryIdValue(category) ? [{ id: category, source }] : [],
					),
				],
			];
		},
	),
);

/** integration → connectivity */
export const integrationConnectivity: ReadonlyMap<
	string,
	DeviceConnectivityValue
> = new Map(
	Object.entries(categorizedIntegrations).flatMap(
		([integration, manifest]): [string, DeviceConnectivityValue][] =>
			"connectivity" in manifest &&
			isDeviceConnectivityValue(manifest.connectivity)
				? [[integration, manifest.connectivity]]
				: [],
	),
);

/** category identifier → integrations */
export const categoryIntegrations: ReadonlyMap<
	DeviceCategoryIdValue,
	readonly string[]
> = (() => {
	const buckets = new Map<DeviceCategoryIdValue, string[]>();
	for (const [integration, categories] of integrationCategories) {
		for (const { id } of categories) {
			const bucket = buckets.get(id);
			if (typeof bucket === "undefined") {
				buckets.set(id, [integration]);
			} else {
				bucket.push(integration);
			}
		}
	}

	return buckets;
})();

/** connectivity → integrations */
export const connectivityIntegrations: ReadonlyMap<
	DeviceConnectivityValue,
	readonly string[]
> = (() => {
	const buckets = new Map<DeviceConnectivityValue, string[]>();
	for (const [integration, connectivity] of integrationConnectivity) {
		const bucket = buckets.get(connectivity);
		if (typeof bucket === "undefined") {
			buckets.set(connectivity, [integration]);
		} else {
			bucket.push(integration);
		}
	}

	return buckets;
})();
