import { Module } from "@nestjs/common";
import type { PickDeep } from "type-fest";

import { Config, ModuleConfig } from "../../../config/config.module";
import { ModuleDatabase } from "../../../database/database.module";
import { IndexExternalDclClient } from "./client";
import { ServiceIndexExternalDcl } from "./dcl.service";

@Module({
	imports: [ModuleConfig, ModuleDatabase],
	providers: [
		{
			provide: IndexExternalDclClient,
			inject: [Config],
			useFactory: (c: PickDeep<Config, "index.dcl">) =>
				c.index.dcl.enable ? new IndexExternalDclClient(c.index.dcl) : null,
		},
		ServiceIndexExternalDcl,
	],
	exports: [ServiceIndexExternalDcl],
})
export class ModuleIndexExternalDcl {}
