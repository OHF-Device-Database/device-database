import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../database/database.module.ts";
import { ServiceSchedulerScheduledDatabaseClone } from "./database-clone.service.ts";

@Module({
	imports: [ModuleDatabase],
	providers: [ServiceSchedulerScheduledDatabaseClone],
	exports: [ServiceSchedulerScheduledDatabaseClone],
})
export class ModuleSchedulerScheduledDatabaseClone {}
