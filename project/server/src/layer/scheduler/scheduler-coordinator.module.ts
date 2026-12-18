import { Module } from "@nestjs/common";

import { ModuleLockfileCoordinator } from "../database/lockfile-corrdinator.module.ts";
import { ModuleSnapshotDeferIngest } from "../snapshot/defer/ingest.module.ts";
import { ModuleScheduler } from "./scheduler.module.ts";
import { ServiceSchedulerCoordinator } from "./scheduler-coordinator.service.ts";

@Module({
	imports: [
		ModuleLockfileCoordinator,
		ModuleScheduler,
		ModuleSnapshotDeferIngest,
	],
	providers: [ServiceSchedulerCoordinator],
	exports: [ServiceSchedulerCoordinator],
})
export class ModuleSchedulerCoordinator {}
