import { Module } from "@nestjs/common";
import type { PickDeep } from "type-fest";

import { logger as parentLogger } from "../../logger.ts";
import { isNone } from "../../type/maybe.ts";
import { Config, ModuleConfig } from "../config/config.module.ts";
import { ModuleDatabase } from "../database/database.module.ts";
import { ModuleIndexExportCorrelateDcl } from "./export/correlate/dcl.module.ts";
import { ServiceIndexExport } from "./export/export.service.ts";
import { IndexForge } from "./forge/base.ts";
import { ControllerIndexVendorGitHub } from "./forge/github/github.controller.ts";
import { IndexForgeGitHub } from "./forge/github/github.service.ts";
import { ServiceIndex } from "./index.service.ts";
import { paced } from "./paced.ts";

const logger = parentLogger.child({ label: "index" });

@Module({
	imports: [ModuleConfig, ModuleDatabase, ModuleIndexExportCorrelateDcl],
	controllers: [ControllerIndexVendorGitHub],
	providers: [
		{
			provide: IndexForgeGitHub,
			inject: [Config],
			useFactory: (c: PickDeep<Config, "index.github">) => {
				if (isNone(c.index.github)) {
					return null;
				}

				if (isNone(c.index.github.app) && isNone(c.index.github.oauth)) {
					logger.warn(
						"neither github app nor oauth app credentials supplied, rate-limiting likely",
					);
				}

				return new IndexForgeGitHub(
					c.index.github,
					// serialized and spaced out, bursts (e.g. listing a tree level by level) trip secondary rate limits
					// 100ms → at most 600 requests per minute, below the 900 points per minute allowed
					paced((input, init) => globalThis.fetch(input, init), {
						interval: 100,
					}),
				);
			},
		},
		{ provide: IndexForge, useExisting: IndexForgeGitHub },
		ServiceIndex,
		ServiceIndexExport,
	],
	exports: [ServiceIndex, ServiceIndexExport],
})
export class ModuleIndex {}
