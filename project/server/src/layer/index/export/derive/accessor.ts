import { Schema } from "effect";

import { isSome, type Maybe } from "../../../../type/maybe.ts";
import { IndexExportTraitValueLookupEntity } from "../lookup.ts";
import {
	CONNECTIVITY,
	type IndexExportableDevice,
	LOCAL_OPERATION,
} from "./base.ts";
import { IndexExportDeriveDevice } from "./device.ts";

/**
 * device as either derived from telemetry or present in a tree, traits of the former are derived as by {@link IndexExportDeriveDevice.traits}
 *
 * only what both can tell is provided, e.g. not the model as reported, nor categories
 */
export class IndexExportDeviceAccessor {
	constructor(
		private readonly source:
			| IndexExportableDevice
			| IndexExportTraitValueLookupEntity<"device">,
	) {}

	get id(): string {
		return this.source.id;
	}

	/** `v1-name` */
	get name(): Maybe<string> {
		const source = this.source;
		return source instanceof IndexExportTraitValueLookupEntity
			? (source.value("v1-name", Schema.String)?.value ?? null)
			: IndexExportDeriveDevice.name(source.model, source.model_id);
	}

	/** model, of devices in a tree as encoded in `v1-name` */
	get model(): Maybe<string> {
		const source = this.source;
		if (source instanceof IndexExportTraitValueLookupEntity) {
			const name = this.name;
			return isSome(name)
				? IndexExportDeriveDevice.parseName(name).model
				: null;
		}

		return source.model;
	}

	/** model id, of devices in a tree as encoded in `v1-name`, i.e. absent when equal to the model */
	get modelId(): Maybe<string> {
		const source = this.source;
		if (source instanceof IndexExportTraitValueLookupEntity) {
			const name = this.name;
			return isSome(name)
				? IndexExportDeriveDevice.parseName(name).modelId
				: null;
		}

		return source.model_id;
	}

	/** identifier of the brand linked by `v1-brand`, of derived devices that of the manufacturer as reported, see {@link IndexExportDeriveDevice.brand} */
	get brandId(): Maybe<string> {
		const source = this.source;
		return source instanceof IndexExportTraitValueLookupEntity
			? (source.linked("v1-brand", "brand")?.id ?? null)
			: IndexExportDeriveDevice.brand(source.manufacturer);
	}

	/** `v1-name` of the brand linked by `v1-brand`, of derived devices the manufacturer as reported */
	get brandName(): Maybe<string> {
		const source = this.source;
		return source instanceof IndexExportTraitValueLookupEntity
			? (source.linked("v1-brand", "brand")?.value("v1-name", Schema.String)
					?.value ?? null)
			: source.manufacturer.trim();
	}

	/** identifier of the device linked by `v1-duplicate-of` */
	get duplicateOf(): Maybe<string> {
		const source = this.source;
		return source instanceof IndexExportTraitValueLookupEntity
			? (source.linked("v1-duplicate-of", "device")?.id ?? null)
			: source.derived_device_id_canonical;
	}

	/** options of `v1-connectivity`, of derived devices only those their integration states */
	get connectivity(): readonly string[] {
		const source = this.source;
		if (source instanceof IndexExportTraitValueLookupEntity) {
			return source.values("v1-connectivity", Schema.String)?.value ?? [];
		}

		const inferred = CONNECTIVITY.get(source.integration);
		return typeof inferred === "undefined" ? [] : [inferred];
	}

	/** `v1-local-operation`, of derived devices as their integration states */
	get localOperation(): Maybe<boolean> {
		const source = this.source;
		return source instanceof IndexExportTraitValueLookupEntity
			? (source.value("v1-local-operation", Schema.Boolean)?.value ?? null)
			: (LOCAL_OPERATION.get(source.integration) ?? null);
	}
}
