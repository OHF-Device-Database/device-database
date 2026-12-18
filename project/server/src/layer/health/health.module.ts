import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../database/database.module.ts";
import { ControllerHealth } from "./health.controller.ts";
import { ServiceHealth } from "./health.service.ts";

@Module({
	imports: [ModuleDatabase],
	controllers: [ControllerHealth],
	providers: [ServiceHealth],
})
export class ModuleHealth {}
