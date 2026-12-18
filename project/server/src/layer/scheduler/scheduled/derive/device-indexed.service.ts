import { Inject, Injectable } from "@nestjs/common";
import { Schema } from "effect";
import { isLeft } from "effect/Either";
import { parseJson } from "effect/Schema";

import {
	categoryIntegrations,
	connectivityIntegrations,
	type DeviceCategory,
	type DeviceCategoryIdValue,
	DeviceConnectivity,
	type DeviceConnectivityValue,
	integrationCategories,
	integrationConnectivity,
	isDeviceCategoryIdValue,
} from "../../../../data/integration.ts";
import {
	getDerivedDeviceIndexed,
	getDerivedDevicesIndexed,
	getDerivedDevicesIndexedCount,
	getDerivedDevicesIndexedFiltersCounted,
	getDerivedDevicesIndexedVersion,
} from "../../../../service/database/query/index/derived-device-get.ts";
import {
	categoryDescendants,
	categoryTree,
	DeviceCodec,
	type Filters,
	type QueryPolyDevice,
	type SchedulerScheduledDeriveDeviceDeviceMono,
} from "../../../../service/scheduler/scheduled/derive/device/index.ts";
import { floor, type Integer } from "../../../../type/codec/integer.ts";
import { isNone, isSome, type Maybe } from "../../../../type/maybe.ts";
import { DatabaseIndex } from "../../../database/database.module.ts";

import type { IDatabase } from "../../../../service/database/index.ts";
import type { Uuid } from "../../../../type/codec/uuid.ts";

/**
 * derived device, values of its index counterpart in place of derived ones where present
 *
 * * model: `v1-name`, with the model id omitted
 * * categories: `v1-categories`
 * * connectivity: `v1-local-operation`, operating locally as `offline`
 */
export type SchedulerScheduledDeriveDeviceIndexed = Omit<
	SchedulerScheduledDeriveDeviceDeviceMono,
	"categories"
> & {
	id: Uuid;
	categories?:
		| readonly {
				id: DeviceCategoryIdValue;
				source: DeviceCategory["source"] | "index";
		  }[]
		| undefined;
};

/** connectivity of `v1-local-operation` */
const connectivityOf = (localOperation: boolean): DeviceConnectivityValue =>
	localOperation ? DeviceConnectivity.Offline : DeviceConnectivity.Online;

const CategoryIds = parseJson(Schema.Array(Schema.String));

const decodeDevice = Schema.decodeUnknownEither(
	Schema.extend(
		DeviceCodec,
		Schema.Struct({
			name: Schema.NullOr(Schema.String),
			categories: Schema.NullOr(CategoryIds),
			localOperation: Schema.NullOr(Schema.Number),
		}),
	),
);

const decodeCategoryIds = Schema.decodeUnknownEither(CategoryIds);

/**
 * stopgap until `/api/unstable/derived` is retired: derived devices read through the index database, which attaches derived, so that what is filtered, searched and counted by agrees with what is shown
 *
 * manufacturer is the name of the brand linked by `v1-brand` where present
 */
@Injectable()
export class ServiceSchedulerScheduledDeriveDeviceIndexed {
	constructor(@Inject(DatabaseIndex) private readonly db: IDatabase<"index">) {}

	/** time devices were derived at and latest commit of index history, absent until derived / applied */
	async version(): Promise<{
		derived: Maybe<number>;
		history: Maybe<string>;
	}> {
		const row = await this.db.run(
			getDerivedDevicesIndexedVersion.bind.named({}),
		);
		return { derived: row?.derived ?? null, history: row?.history ?? null };
	}

	private static parameters({
		term,
		canonical,
		include,
		exclude,
	}: QueryPolyDevice) {
		const categories = (selected: Set<DeviceCategoryIdValue> | undefined) => {
			if (typeof selected === "undefined" || selected.size === 0) {
				return { ids: null, integrations: null };
			}

			// descendants included
			const ids = new Set(selected);
			for (const id of selected) {
				for (const descendant of categoryDescendants.get(id) ?? []) {
					ids.add(descendant);
				}
			}

			const integrations = new Set<string>();
			for (const id of ids) {
				for (const integration of categoryIntegrations.get(id) ?? []) {
					integrations.add(integration);
				}
			}

			return {
				ids: JSON.stringify([...ids]),
				integrations: JSON.stringify([...integrations]),
			};
		};

		const connectivities = (
			selected: Set<DeviceConnectivityValue> | undefined,
		) => {
			if (typeof selected === "undefined" || selected.size === 0) {
				return { values: null, integrations: null };
			}

			const integrations = new Set<string>();
			for (const connectivity of selected) {
				for (const integration of connectivityIntegrations.get(connectivity) ??
					[]) {
					integrations.add(integration);
				}
			}

			return {
				values: JSON.stringify([...selected]),
				integrations: JSON.stringify([...integrations]),
			};
		};

		const manufacturers = (selected: Set<string> | undefined) =>
			typeof selected !== "undefined" && selected.size > 0
				? JSON.stringify([...selected])
				: null;

		const included = categories(include?.categories);
		const excluded = categories(exclude?.categories);
		const includedConnectivities = connectivities(include?.connectivities);
		const excludedConnectivities = connectivities(exclude?.connectivities);

		return {
			canonical:
				canonical instanceof Set
					? JSON.stringify([...canonical])
					: isSome(canonical)
						? // sqlite doesn't like booleans → convert to 0 / 1
							Number(canonical)
						: null,
			includeManufacturers: manufacturers(include?.manufacturers),
			excludeManufacturers: manufacturers(exclude?.manufacturers),
			includeCategories: included.ids,
			includeCategoryIntegrations: included.integrations,
			excludeCategories: excluded.ids,
			excludeCategoryIntegrations: excluded.integrations,
			includeConnectivities: includedConnectivities.values,
			includeConnectivityIntegrations: includedConnectivities.integrations,
			excludeConnectivities: excludedConnectivities.values,
			excludeConnectivityIntegrations: excludedConnectivities.integrations,
			// nothing to search for, matching any without evaluating patterns against every device
			term:
				typeof term === "undefined" || term === ""
					? null
					: `%${term
							// "%" and "_" characters have special meaning
							.replaceAll("%", "\\%")
							.replaceAll("_", "\\_")}%`,
		};
	}

	/** `null` for rows that don't decode, or devices with neither model nor model id */
	private static device(
		row: unknown,
	): Maybe<SchedulerScheduledDeriveDeviceIndexed> {
		const decoded = decodeDevice(row);
		if (isLeft(decoded)) {
			return null;
		}

		const d = decoded.right;
		if (isNone(d.model) && isNone(d.modelId)) {
			return null;
		}

		return {
			id: d.id,
			integration: d.integration,
			manufacturer: d.manufacturer,
			// model id is part of the name
			...(isSome(d.name)
				? { model: d.name }
				: {
						...(isSome(d.model) ? { model: d.model } : {}),
						...(isSome(d.modelId) ? { modelId: d.modelId } : {}),
					}),
			firstEncounteredAt: d.firstEncounteredAt,
			categories: isSome(d.categories)
				? d.categories
						.filter(isDeviceCategoryIdValue)
						.map((id) => ({ id, source: "index" as const }))
				: integrationCategories.get(d.integration),
			connectivity: isSome(d.localOperation)
				? connectivityOf(d.localOperation === 1)
				: integrationConnectivity.get(d.integration),
			versions: {
				software: d.versionsSoftware,
				hardware: d.versionsHardware,
			},
			entities: d.entities.map((item) => ({
				domain: item.domain,
				originalDeviceClass: item.originalDeviceClass ?? undefined,
			})),
			count: d.count,
			duplicates: d.duplicates,
		};
	}

	private async *devicesSlice(
		query: QueryPolyDevice,
		{ offset, limit }: { offset: Integer; limit: Integer },
	): AsyncIterable<SchedulerScheduledDeriveDeviceIndexed> {
		for await (const row of this.db.run(
			getDerivedDevicesIndexed.bind.named({
				...ServiceSchedulerScheduledDeriveDeviceIndexed.parameters(query),
				offset,
				limit,
			}),
		)) {
			const device = ServiceSchedulerScheduledDeriveDeviceIndexed.device(row);
			if (isSome(device)) {
				yield device;
			}
		}
	}

	private async devicesCount(query: QueryPolyDevice): Promise<Integer> {
		const counted = await this.db.run(
			getDerivedDevicesIndexedCount.bind.named(
				ServiceSchedulerScheduledDeriveDeviceIndexed.parameters(query),
			),
		);

		return floor(counted?.count ?? 0);
	}

	devices = {
		slice: this.devicesSlice.bind(this),
		count: this.devicesCount.bind(this),
	};

	async device({
		id,
	}: {
		id: Uuid;
	}): Promise<Maybe<SchedulerScheduledDeriveDeviceIndexed>> {
		return ServiceSchedulerScheduledDeriveDeviceIndexed.device(
			await this.db.run(getDerivedDeviceIndexed.bind.named({ id })),
		);
	}

	async filters(query: QueryPolyDevice): Promise<Filters> {
		const countedManufacturer = new Map<string, number>();
		const countedCategory = new Map<DeviceCategoryIdValue, number>();
		const countedConnectivity = new Map<DeviceConnectivityValue, number>();

		for await (const {
			manufacturer,
			integration,
			categories,
			localOperation,
			count,
		} of this.db.run(
			getDerivedDevicesIndexedFiltersCounted.bind.named(
				ServiceSchedulerScheduledDeriveDeviceIndexed.parameters(query),
			),
		)) {
			countedManufacturer.set(
				manufacturer,
				(countedManufacturer.get(manufacturer) ?? 0) + count,
			);

			const connectivity = isSome(localOperation)
				? connectivityOf(localOperation === 1)
				: integrationConnectivity.get(integration);
			if (typeof connectivity !== "undefined") {
				countedConnectivity.set(
					connectivity,
					(countedConnectivity.get(connectivity) ?? 0) + count,
				);
			}

			let ids: readonly DeviceCategoryIdValue[] = (
				integrationCategories.get(integration) ?? []
			).map(({ id }) => id);
			if (isSome(categories)) {
				const decoded = decodeCategoryIds(categories);
				ids = isLeft(decoded)
					? []
					: decoded.right.filter(isDeviceCategoryIdValue);
			}
			for (const id of ids) {
				countedCategory.set(id, (countedCategory.get(id) ?? 0) + count);
			}
		}

		return {
			manufacturers: [
				...countedManufacturer
					.entries()
					.map(([name, count]) => ({ name, count })),
			].sort((a, b) => b.count - a.count),
			categories: categoryTree(countedCategory),
			connectivity: Object.fromEntries(
				countedConnectivity
					.entries()
					.map(([connectivity, count]) => [connectivity, { count }]),
			),
		};
	}
}
