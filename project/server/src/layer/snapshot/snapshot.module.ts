import { Module } from "@nestjs/common";

import { ModuleConfig } from "../config/config.module.ts";
import { ModuleDatabase } from "../database/database.module.ts";
import { ModuleIntrospection } from "../introspection/introspection.module.ts";
import { ModuleVoucher } from "../voucher/voucher.module.ts";
import { ControllerSnapshot } from "./snapshot.controller.ts";
import { ServiceSnapshot } from "./snapshot.service.ts";

@Module({
	imports: [ModuleConfig, ModuleDatabase, ModuleIntrospection, ModuleVoucher],
	controllers: [ControllerSnapshot],
	providers: [ServiceSnapshot],
	exports: [ServiceSnapshot],
})
export class ModuleSnapshot {}
