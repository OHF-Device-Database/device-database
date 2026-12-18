import { Module } from "@nestjs/common";

import { ModuleIntrospection } from "../introspection/introspection.module.ts";
import { ModuleSchedulerScheduledCompactionOptimize } from "./scheduled/compaction/optimize.module.ts";
import { ServiceSchedulerScheduledCompactionOptimize } from "./scheduled/compaction/optimize.service.ts";
import { ModuleSchedulerScheduledCompactionOrphanedAttached } from "./scheduled/compaction/orphaned/attached.module.ts";
import { ServiceSchedulerScheduledCompactionOrphanedAttached } from "./scheduled/compaction/orphaned/attached.service.ts";
import { ModuleSchedulerScheduledCompactionOrphanedSubmission } from "./scheduled/compaction/orphaned/submission.module.ts";
import { ServiceSchedulerScheduledCompactionOrphanedSubmission } from "./scheduled/compaction/orphaned/submission.service.ts";
import { ModuleSchedulerScheduledDatabaseClone } from "./scheduled/database-clone.module.ts";
import { ServiceSchedulerScheduledDatabaseClone } from "./scheduled/database-clone.service.ts";
import { ModuleSchedulerScheduledDeriveDevice } from "./scheduled/derive/device.module.ts";
import { ServiceSchedulerScheduledDeriveDevice } from "./scheduled/derive/device.service.ts";
import { ModuleSchedulerScheduledDeriveSubject } from "./scheduled/derive/subject.module.ts";
import { ServiceSchedulerScheduledDeriveSubject } from "./scheduled/derive/subject.service.ts";
import { ModuleSchedulerScheduledIndexExternalDcl } from "./scheduled/index/external-dcl.module.ts";
import { ServiceSchedulerScheduledIndexExternalDcl } from "./scheduled/index/external-dcl.service.ts";
import { ModuleSchedulerScheduledRetentionRevocation } from "./scheduled/retention/revocation.module.ts";
import { ServiceSchedulerScheduledRetentionRevocation } from "./scheduled/retention/revocation.service.ts";
import { SchedulerScheduled } from "./scheduler.registry.ts";
import { ServiceScheduler } from "./scheduler.service.ts";

import type { SchedulerScheduledInstance } from "../../service/scheduler/base.ts";

@Module({
	imports: [
		ModuleIntrospection,
		ModuleSchedulerScheduledDeriveDevice,
		ModuleSchedulerScheduledDeriveSubject,
		ModuleSchedulerScheduledRetentionRevocation,
		ModuleSchedulerScheduledCompactionOrphanedSubmission,
		ModuleSchedulerScheduledCompactionOrphanedAttached,
		ModuleSchedulerScheduledCompactionOptimize,
		ModuleSchedulerScheduledDatabaseClone,
		ModuleSchedulerScheduledIndexExternalDcl,
	],
	providers: [
		{
			provide: SchedulerScheduled,
			useFactory: (
				...units: SchedulerScheduledInstance[]
			): SchedulerScheduled => units,
			inject: [
				ServiceSchedulerScheduledDeriveDevice,
				ServiceSchedulerScheduledDeriveSubject,
				ServiceSchedulerScheduledRetentionRevocation,
				ServiceSchedulerScheduledCompactionOrphanedSubmission,
				ServiceSchedulerScheduledCompactionOrphanedAttached,
				ServiceSchedulerScheduledCompactionOptimize,
				ServiceSchedulerScheduledDatabaseClone,
				ServiceSchedulerScheduledIndexExternalDcl,
			],
		},
		ServiceScheduler,
	],
	exports: [ServiceScheduler],
})
export class ModuleScheduler {}
