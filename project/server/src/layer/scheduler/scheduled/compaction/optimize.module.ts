import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../database/database.module.ts";
import { ServiceSchedulerScheduledCompactionOptimize } from "./optimize.service.ts";

@Module({
	imports: [ModuleDatabase],
	providers: [ServiceSchedulerScheduledCompactionOptimize],
	exports: [ServiceSchedulerScheduledCompactionOptimize],
})
export class ModuleSchedulerScheduledCompactionOptimize {}
