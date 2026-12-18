import { Module } from "@nestjs/common";

import { ModuleConfig } from "../config/config.module.ts";
import { ModuleDatabase } from "./database.module.ts";
import { ServiceLockfileCoordinator } from "./lockfile-coordinator.service.ts";

@Module({
	imports: [ModuleConfig, ModuleDatabase],
	providers: [ServiceLockfileCoordinator],
	exports: [ServiceLockfileCoordinator],
})
export class ModuleLockfileCoordinator {}
