import { Module } from "@nestjs/common";

import { ModuleConfig } from "../config/config.module.ts";
import { ModuleDatabase } from "./database.module.ts";
import { ServiceDatabaseCoordinator } from "./database-coordinator.service.ts";

@Module({
	imports: [ModuleConfig, ModuleDatabase],
	providers: [ServiceDatabaseCoordinator],
})
export class ModuleDatabaseCoordinator {}
