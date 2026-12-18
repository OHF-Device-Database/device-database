import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../../database/database.module.ts";
import { ServiceSchedulerScheduledCompactionOrphanedSubmission } from "./submission.service.ts";

@Module({
	imports: [ModuleDatabase],
	providers: [ServiceSchedulerScheduledCompactionOrphanedSubmission],
	exports: [ServiceSchedulerScheduledCompactionOrphanedSubmission],
})
export class ModuleSchedulerScheduledCompactionOrphanedSubmission {}
