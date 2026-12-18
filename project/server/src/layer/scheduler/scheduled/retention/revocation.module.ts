import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../database/database.module.ts";
import { ServiceSchedulerScheduledRetentionRevocation } from "./revocation.service.ts";

@Module({
	imports: [ModuleDatabase],
	providers: [ServiceSchedulerScheduledRetentionRevocation],
	exports: [ServiceSchedulerScheduledRetentionRevocation],
})
export class ModuleSchedulerScheduledRetentionRevocation {}
