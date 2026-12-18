import { Inject, Injectable } from "@nestjs/common";
import { Schema } from "effect";

import {
	getExportDclModels,
	getExportDclVendors,
} from "../../../../service/database/query/index/export-get.ts";
import { Url } from "../../../../type/codec/url.ts";
import { isNone, isSome, type Maybe } from "../../../../type/maybe.ts";
import { agreed } from "../../../../utility/agreed.ts";
import { corporateDesignator } from "../../../../utility/corporate-designator.ts";
import { DatabaseIndex } from "../../../database/database.module.ts";

import type { IDatabase } from "../../../../service/database/index.ts";

/** csa vendor id */
export const IndexExportCorrelateDclVid = Schema.Number.pipe(
	Schema.int(),
	Schema.brand("IndexExportDclVid"),
);
export type IndexExportCorrelateDclVid = typeof IndexExportCorrelateDclVid.Type;

/** `http(s)` url as url traits accept it */
const isUrl = Schema.is(Url);

/** model of the dcl, along with what its certifications state */
export type IndexExportCorrelateDclModel = {
	vid: number;
	pid: number;
	product_name: string | null;
	product_label: string | null;
	part_number: string | null;
	commissioning_custom_flow: number | null;
	/** of the latest matter certification */
	cd_certificate_id: string | null;
	/** comma-separated across matter certifications, e.g. `wi-fi,bluetooth,thread` */
	transport: string | null;
	user_manual_url: string | null;
	support_url: string | null;
	product_url: string | null;
};

export type IndexExportCorrelateDclVendor = {
	vid: number;
	name: string | null;
	company_legal_name: string | null;
	company_preferred_name: string | null;
	landing_page_url: string | null;
};

// shorter condensed names collide across unrelated models, e.g. part number `1`, or name `Plug` / `Light` when lacking digits
const CONDENSED_LENGTH_MIN = 3;
const CONDENSED_LENGTH_MIN_WORDS = 6;

/** dcl transport → `connectivity` option, bluetooth only commissions matter devices */
const TRANSPORTS = {
	thread: "matter-over-thread",
	"wi-fi": "matter-over-wifi",
	ethernet: "matter-over-ethernet",
	bluetooth: "bluetooth-le",
} as const;

/** dcl model column → trait */
const URLS = {
	user_manual_url: "v1-user-manual-url",
	support_url: "v1-support-url",
	product_url: "v1-product-url",
} as const;

/** traits all given models agree on */
export type IndexExportCorrelateDclTraits = {
	"v1-matter-certificate-id"?: string;
	"v1-connectivity"?: string[];
	"v1-setup-requires-vendor-app"?: true;
} & { [K in (typeof URLS)[keyof typeof URLS]]?: string };

/** dcl vendors and models indexed by condensed names, built through {@link ServiceIndexExportCorrelateDcl.index} or {@link ServiceIndexExportCorrelateDcl.load} */
class IndexExportCorrelateDcl {
	constructor(
		private readonly condensedVendorToVendorIdentifiers: ReadonlyMap<
			string,
			readonly IndexExportCorrelateDclVid[]
		>,
		private readonly vendorIdentifierToCondensedModelToModels: ReadonlyMap<
			IndexExportCorrelateDclVid,
			ReadonlyMap<string, readonly IndexExportCorrelateDclModel[]>
		>,
		/** of vendors stating a `http(s)` url */
		private readonly vendorIdentifierToLandingPage: ReadonlyMap<
			IndexExportCorrelateDclVid,
			Url
		>,
	) {}

	/** landing page the given vendors agree on, of those stating one */
	landingPage(vids: readonly IndexExportCorrelateDclVid[]): Maybe<Url> {
		return (
			agreed(
				vids.flatMap((vid) => {
					const url = this.vendorIdentifierToLandingPage.get(vid);
					return typeof url === "undefined" ? [] : [url];
				}),
			) ?? null
		);
	}

	/** vids of a manufacturer by name */
	inferVendors(name: string): IndexExportCorrelateDclVid[] {
		return [
			...new Set(
				this.condensedVendorToVendorIdentifiers.get(
					ServiceIndexExportCorrelateDcl.condenseVendor(name),
				) ?? [],
			),
		].toSorted((a, b) => a - b);
	}

	/** models of the given vendors, names of which equal one of the device's model names */
	matchModels(
		vids: readonly IndexExportCorrelateDclVid[],
		device: {
			manufacturer: string;
			/** e.g. model and model id, separately and joined */
			names: readonly string[];
		},
	): IndexExportCorrelateDclModel[] {
		const matched = new Map<string, IndexExportCorrelateDclModel>();
		const searched = ServiceIndexExportCorrelateDcl.condensed(device.names, [
			ServiceIndexExportCorrelateDcl.condenseVendor(device.manufacturer),
		]);
		for (const vid of vids) {
			const condensedModelToModels =
				this.vendorIdentifierToCondensedModelToModels.get(vid);
			for (const condensed of searched) {
				for (const model of condensedModelToModels?.get(condensed) ?? []) {
					matched.set(`${model.vid}/${model.pid}`, model);
				}
			}
		}

		return [...matched.values()];
	}
}

// type only, instances are built by the service
export type { IndexExportCorrelateDcl };

@Injectable()
export class ServiceIndexExportCorrelateDcl {
	constructor(@Inject(DatabaseIndex) private readonly db: IDatabase<"index">) {}

	/** lower-cased, diacritics and anything but letters and digits dropped */
	private static condense(value: string): string {
		return value
			.normalize("NFKD")
			.replace(/\p{M}/gu, "")
			.toLowerCase()
			.replace(/[^\p{L}\p{N}]/gu, "");
	}

	/** as {@link ServiceIndexExportCorrelateDcl.condense}, corporate designators dropped */
	static condenseVendor(value: string): string {
		return ServiceIndexExportCorrelateDcl.condense(
			value.trim().replace(corporateDesignator, ""),
		);
	}

	/** condensed values, also with leading vendor names dropped, e.g. `Aqara Smart Lock U200` → `smartlocku200` */
	static condensed(
		values: readonly string[],
		vendors: readonly string[],
	): Set<string> {
		const condensed = new Set<string>();
		for (const value of values) {
			const full = ServiceIndexExportCorrelateDcl.condense(value);
			for (const candidate of [
				full,
				...vendors
					.filter((vendor) => vendor !== "" && full.startsWith(vendor))
					.map((vendor) => full.slice(vendor.length)),
			]) {
				if (
					candidate.length >=
					// containing any digit (`\p{N}`), e.g. `x1`, distinguishes models at shorter lengths than words alone
					(/\p{N}/u.test(candidate)
						? CONDENSED_LENGTH_MIN
						: CONDENSED_LENGTH_MIN_WORDS)
				) {
					condensed.add(candidate);
				}
			}
		}

		return condensed;
	}

	/** indexes vendors and models of the dcl as mirrored into the database */
	async load(): Promise<IndexExportCorrelateDcl> {
		return ServiceIndexExportCorrelateDcl.index(
			await Array.fromAsync(this.db.run(getExportDclVendors.bind.named({}))),
			await Array.fromAsync(this.db.run(getExportDclModels.bind.named({}))),
		);
	}

	/** indexes the given vendors and models, see {@link ServiceIndexExportCorrelateDcl.load} for those of the database */
	static index(
		vendors: Iterable<IndexExportCorrelateDclVendor>,
		models: Iterable<IndexExportCorrelateDclModel>,
	): IndexExportCorrelateDcl {
		const condensedVendorToVendorIdentifiers = new Map<
			string,
			IndexExportCorrelateDclVid[]
		>();
		const vendorIdentifierToCondensedModelToModels = new Map<
			IndexExportCorrelateDclVid,
			Map<string, IndexExportCorrelateDclModel[]>
		>();
		const vendorIdentifierToCondensedVendors = new Map<
			IndexExportCorrelateDclVid,
			string[]
		>();
		const vendorIdentifierToLandingPage = new Map<
			IndexExportCorrelateDclVid,
			Url
		>();

		for (const vendor of vendors) {
			const vid = vendor.vid as IndexExportCorrelateDclVid;
			if (isSome(vendor.landing_page_url) && isUrl(vendor.landing_page_url)) {
				vendorIdentifierToLandingPage.set(vid, vendor.landing_page_url);
			}

			const condensed = new Set(
				[
					vendor.name,
					vendor.company_legal_name,
					vendor.company_preferred_name,
				].flatMap((name) => {
					if (isNone(name)) {
						return [];
					}
					const condensed = ServiceIndexExportCorrelateDcl.condenseVendor(name);
					return condensed !== "" ? [condensed] : [];
				}),
			);
			vendorIdentifierToCondensedVendors.set(vid, [...condensed]);

			for (const name of condensed) {
				const bucket = condensedVendorToVendorIdentifiers.get(name);
				if (typeof bucket === "undefined") {
					condensedVendorToVendorIdentifiers.set(name, [vid]);
				} else {
					bucket.push(vid);
				}
			}
		}

		for (const model of models) {
			// some test products are certified, naively filter them out
			if (
				[model.product_name, model.product_label].some(
					(name) => name !== null && /\btest\b/i.test(name),
				)
			) {
				continue;
			}

			const vid = model.vid as IndexExportCorrelateDclVid;
			let condensedModelToModels =
				vendorIdentifierToCondensedModelToModels.get(vid);
			if (typeof condensedModelToModels === "undefined") {
				condensedModelToModels = new Map();
				vendorIdentifierToCondensedModelToModels.set(
					vid,
					condensedModelToModels,
				);
			}

			for (const condensed of ServiceIndexExportCorrelateDcl.condensed(
				[model.product_name, model.product_label, model.part_number].flatMap(
					(item) => (isSome(item) ? [item] : []),
				),
				vendorIdentifierToCondensedVendors.get(vid) ?? [],
			)) {
				const bucket = condensedModelToModels.get(condensed);
				if (typeof bucket === "undefined") {
					condensedModelToModels.set(condensed, [model]);
				} else {
					bucket.push(model);
				}
			}
		}

		return new IndexExportCorrelateDcl(
			condensedVendorToVendorIdentifiers,
			vendorIdentifierToCondensedModelToModels,
			vendorIdentifierToLandingPage,
		);
	}

	/** traits all matched models agree on, models disagreeing are e.g. regional variants sharing a name */
	static commonTraits(
		models: readonly IndexExportCorrelateDclModel[],
	): IndexExportCorrelateDclTraits {
		if (models.length === 0) {
			return {};
		}

		const certificate = agreed(models.map((model) => model.cd_certificate_id));
		const connectivity = agreed(
			models.map((model) => {
				const transports = new Set(
					isSome(model.transport)
						? model.transport
								.split(",")
								.map((part) => part.trim().toLowerCase())
						: [],
				);
				return Object.entries(TRANSPORTS)
					.filter(([transport]) => transports.has(transport))
					.map(([, option]) => option);
			}),
		);

		return {
			...(typeof certificate !== "undefined" && isSome(certificate)
				? { "v1-matter-certificate-id": certificate }
				: {}),
			...(typeof connectivity !== "undefined" && connectivity.length > 0
				? { "v1-connectivity": connectivity }
				: {}),
			// 2 → custom flow, commissioning through the vendor's app
			...(models.every((model) => model.commissioning_custom_flow === 2)
				? { "v1-setup-requires-vendor-app": true as const }
				: {}),
			...Object.fromEntries(
				Object.entries(URLS).flatMap(([column, trait]) => {
					const url = agreed(
						models.map((model) => model[column as keyof typeof URLS]),
					);
					return typeof url !== "undefined" && isSome(url) && isUrl(url)
						? [[trait, url]]
						: [];
				}),
			),
		};
	}
}
