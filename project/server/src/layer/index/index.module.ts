import { Module } from "@nestjs/common";
import type { PickDeep } from "type-fest";

import { isSome } from "../../type/maybe";
import { Config, ModuleConfig } from "../config/config.module";
import { ModuleDatabase } from "../database/database.module";
import { ModuleIndexExportCorrelateDcl } from "./export/correlate/dcl.module";
import { ServiceIndexExport } from "./export/export.service";
import { IndexForge } from "./forge/base";
import { ControllerIndexVendorGitHub } from "./forge/github/github.controller";
import { IndexForgeGitHub } from "./forge/github/github.service";
import { ServiceIndex } from "./index.service";
import { paced } from "./paced";

@Module({
	imports: [ModuleConfig, ModuleDatabase, ModuleIndexExportCorrelateDcl],
	controllers: [ControllerIndexVendorGitHub],
	providers: [
		{
			provide: IndexForgeGitHub,
			inject: [Config],
			useFactory: (c: PickDeep<Config, "index.github">) =>
				isSome(c.index.github)
					? new IndexForgeGitHub(
							c.index.github,
							// serialized and spaced out, bursts (e.g. listing a tree level by level) trip secondary rate limits
							// 100ms → at most 600 requests per minute, below the 900 points per minute allowed
							paced((input, init) => globalThis.fetch(input, init), {
								interval: 100,
							}),
						)
					: null,
		},
		{ provide: IndexForge, useExisting: IndexForgeGitHub },
		ServiceIndex,
		ServiceIndexExport,
	],
	exports: [ServiceIndex, ServiceIndexExport],
})
export class ModuleIndex {}
