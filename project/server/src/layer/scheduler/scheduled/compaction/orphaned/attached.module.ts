import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../../database/database.module.ts";
import { ServiceSchedulerScheduledCompactionOrphanedAttached } from "./attached.service.ts";

@Module({
	imports: [ModuleDatabase],
	providers: [ServiceSchedulerScheduledCompactionOrphanedAttached],
	exports: [ServiceSchedulerScheduledCompactionOrphanedAttached],
})
export class ModuleSchedulerScheduledCompactionOrphanedAttached {}
