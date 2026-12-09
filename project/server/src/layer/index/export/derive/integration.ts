import { shard } from "../../locate";
import { IndexExportTree } from "../tree";
import { linkedAll } from "./base";

import type { IndexExportCorrelateCategory } from "../correlate/category";

/** traits of devices as implied by the integration reporting them */
export class IndexExportDeriveIntegration {
	constructor(private readonly categories: IndexExportCorrelateCategory) {}

	/** nodes of traits `integration` implies for the device of `id`, to be merged into those of `IndexExportDeriveDevice.traits` */
	traits(id: string, integration: string): IndexExportTree {
		const entries = new IndexExportTree();

		const identifiers = this.categories.categorize(integration);
		if (identifiers.length > 0) {
			entries.set(
				...linkedAll(
					`${shard("devices", id)}/v1-categories`,
					"entity-category",
					identifiers,
					{ kind: "inferred" },
				),
			);
		}

		return entries;
	}
}
