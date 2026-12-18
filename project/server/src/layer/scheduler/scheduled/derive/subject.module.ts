import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../database/database.module.ts";
import { ServiceSchedulerScheduledDeriveSubject } from "./subject.service.ts";

@Module({
	imports: [ModuleDatabase],
	providers: [ServiceSchedulerScheduledDeriveSubject],
	exports: [ServiceSchedulerScheduledDeriveSubject],
})
export class ModuleSchedulerScheduledDeriveSubject {}
