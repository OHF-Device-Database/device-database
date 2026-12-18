import { isNone, isSome, type Maybe } from "../../../../type/maybe.ts";
import { uuidV5 } from "../../../../utility/uuid-v5.ts";
import { shard } from "../../locate.ts";
import { IndexExportTree } from "../tree.ts";
import { linked, valued, valuedAll } from "./base.ts";

import type { IndexExportDeviceAccessor } from "./accessor.ts";

/**
 * used to synthesize identifiers of brands (uuid v5 of name)
 *
 * **don't modify**
 */
export const BRAND_NAMESPACE = Buffer.from(
	"ceb12c4d3b6f4beeab7ba191ac3b4a91",
	"hex",
);

/** traits of devices as reported by telemetry and their integration */
export class IndexExportDeriveDevice {
	/** name of a device, model id in brackets unless equal to model, stripped from the model when trailing it */
	static name(model: Maybe<string>, modelId: Maybe<string>): Maybe<string> {
		const [first, second] = [model, modelId].flatMap((part) =>
			isSome(part) && part.trim() !== "" ? [part.trim()] : [],
		);
		if (typeof first === "undefined") {
			return null;
		}

		if (
			typeof second === "undefined" ||
			first.toLowerCase() === second.toLowerCase()
		) {
			return first;
		}

		// when postfix of model is equivalent to model identifier
		// e.g. `Bulb X1` / `x1` (on word boundary so `Hue1` / `1` is left as is)
		const prefix = first.slice(0, -second.length);
		const stripped =
			first.toLowerCase().endsWith(second.toLowerCase()) &&
			/[^\p{L}\p{N}]$/u.test(prefix)
				? prefix.replace(/[\s\-_/,:|]+$/u, "")
				: first;

		return `${stripped === "" ? first : stripped} (${second})`;
	}

	/** model and model id a name was derived from, inverse of {@link IndexExportDeriveDevice.name} as far as it goes: a lone model id reads as model */
	static parseName(name: string): { model: string; modelId: Maybe<string> } {
		const [, model, modelId] = /^(.*\S) \(([^()]+)\)$/.exec(name) ?? [];
		return typeof model === "undefined" || typeof modelId === "undefined"
			? { model: name, modelId: null }
			: { model, modelId };
	}

	/** identifier of a manufacturer's brand, uuid v5 of its trimmed, lower-cased name */
	static brand(manufacturer: string): string {
		return uuidV5(BRAND_NAMESPACE, manufacturer.trim().toLowerCase());
	}

	/** nodes of a device's traits, along with the `v1-name` of its brand, `null` for devices without a name, categories are derived by `IndexExportDeriveIntegration` */
	static traits(device: IndexExportDeviceAccessor): Maybe<IndexExportTree> {
		// nothing to tell devices apart by
		const name = device.name;
		if (isNone(name)) {
			return null;
		}

		const entries = new IndexExportTree();

		const root = shard("devices", device.id);

		entries.set(...valued(`${root}/v1-name`, name, { kind: "ha-telemetry" }));

		{
			const id = device.brandId;
			const brandName = device.brandName;
			if (isSome(id) && isSome(brandName)) {
				entries.set(
					...valued(`${shard("brands", id)}/v1-name`, brandName, {
						kind: "ha-telemetry",
					}),
				);

				entries.set(
					...linked(`${root}/v1-brand`, "entity-brand", id, {
						kind: "ha-telemetry",
					}),
				);
			}
		}

		// as canonicalized by derivation
		{
			const canonical = device.duplicateOf;
			if (isSome(canonical)) {
				entries.set(
					...linked(`${root}/v1-duplicate-of`, "entity-device", canonical, {
						kind: "inferred",
					}),
				);
			}
		}

		{
			const connectivity = device.connectivity;
			if (connectivity.length > 0) {
				entries.set(
					...valuedAll(`${root}/v1-connectivity`, connectivity, {
						kind: "inferred",
					}),
				);
			}
		}

		{
			const inferred = device.localOperation;
			if (isSome(inferred)) {
				entries.set(
					...valued(`${root}/v1-local-operation`, inferred, {
						kind: "inferred",
					}),
				);
			}
		}

		return entries;
	}
}
