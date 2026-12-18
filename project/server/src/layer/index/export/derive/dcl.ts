import { isNone, isSome } from "../../../../type/maybe.ts";
import { shard } from "../../locate.ts";
import {
	type IndexExportCorrelateDcl,
	IndexExportCorrelateDclVid,
	ServiceIndexExportCorrelateDcl,
} from "../correlate/dcl.service.ts";
import { IndexExportTree } from "../tree.ts";
import { valued, valuedAll } from "./base.ts";
import { IndexExportDeriveDevice } from "./device.ts";

import type { IndexExportTraitValueLookup } from "../lookup.ts";
import type { IndexExportDeviceAccessor } from "./accessor.ts";

const DCL_SOURCE = { kind: "database", value: "csa" } as const;

/** traits of devices as stated by dcl models matched by name */
export class IndexExportDeriveDcl {
	/** brand id → vids, whether inferred rather than curated */
	private readonly vendors = new Map<
		string,
		{ vids: readonly IndexExportCorrelateDclVid[]; inferred: boolean }
	>();

	/**
	 * @param lookup curated `v1-csa-vendor-ids` of brands are read from, aliases inherit those of the brand aliased to, brands without are matched against dcl vendors by name
	 */
	constructor(
		private readonly lookup: IndexExportTraitValueLookup,
		private readonly dcl: IndexExportCorrelateDcl,
	) {}

	/** vids of a brand, curated or inferred by its name, resolved once per brand */
	private vendorsOf(
		id: string,
		name: string,
	): { vids: readonly IndexExportCorrelateDclVid[]; inferred: boolean } {
		const known = this.vendors.get(id);
		if (typeof known !== "undefined") {
			return known;
		}

		const brand = this.lookup.entity("brand", id);
		const curated =
			brand.values("v1-csa-vendor-ids", IndexExportCorrelateDclVid) ??
			brand
				.linked("v1-alias-of", "brand")
				?.values("v1-csa-vendor-ids", IndexExportCorrelateDclVid) ??
			null;
		const resolved = isSome(curated)
			? { vids: curated.value, inferred: false }
			: { vids: this.dcl.inferVendors(name), inferred: true };

		this.vendors.set(id, resolved);
		return resolved;
	}

	/**
	 * nodes of a device's traits, meant to be applied on top of {@link IndexExportDeriveDevice.traits} trait by trait
	 *
	 * inferred `v1-csa-vendor-ids` and `v1-landing-page-url` of its brand emitted alongside
	 * */
	traits(device: IndexExportDeviceAccessor): IndexExportTree {
		const entries = new IndexExportTree();
		const root = shard("devices", device.id);

		// devices without a brand aren't matched
		const brandName = device.brandName;
		if (isNone(brandName)) {
			return entries;
		}

		const id = IndexExportDeriveDevice.brand(brandName);
		const { vids, inferred } = this.vendorsOf(id, brandName);
		if (inferred && vids.length > 0) {
			entries.set(
				...valuedAll(`${shard("brands", id)}/v1-csa-vendor-ids`, vids, {
					kind: "inferred",
				}),
			);
		}

		{
			const landingPage = this.dcl.landingPage(vids);
			if (isSome(landingPage)) {
				entries.set(
					...valued(
						`${shard("brands", id)}/v1-landing-page-url`,
						landingPage,
						// stated by the ledger, attributed to the brand through vids that may have been inferred
						inferred ? { kind: "inferred" } : DCL_SOURCE,
					),
				);
			}
		}

		// model and model id, separately and joined
		const names: string[] = [];
		{
			const model = device.model;
			const modelId = device.modelId;
			for (const name of [
				model,
				modelId,
				isSome(model) && isSome(modelId) ? `${model} ${modelId}` : null,
			]) {
				if (isSome(name)) {
					names.push(name);
				}
			}
		}

		const matched = ServiceIndexExportCorrelateDcl.commonTraits(
			this.dcl.matchModels(vids, { manufacturer: brandName, names }),
		);

		// merged with what the device states otherwise, replacing its trait
		if (typeof matched["v1-connectivity"] !== "undefined") {
			const stated = device.connectivity;
			entries.set(
				...valuedAll(
					`${root}/v1-connectivity`,
					[...new Set([...stated, ...matched["v1-connectivity"]])],
					// the weaker claim of both
					stated.length === 0 ? DCL_SOURCE : { kind: "inferred" },
				),
			);
		}

		for (const trait of [
			"v1-matter-certificate-id",
			"v1-setup-requires-vendor-app",
			"v1-user-manual-url",
			"v1-support-url",
			"v1-product-url",
		] as const) {
			const value = matched[trait];
			if (typeof value !== "undefined") {
				entries.set(...valued(`${root}/${trait}`, value, DCL_SOURCE));
			}
		}

		return entries;
	}
}
