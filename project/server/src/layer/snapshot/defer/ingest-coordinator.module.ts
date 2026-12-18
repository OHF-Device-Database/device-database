import { Module } from "@nestjs/common";

import { ModuleConfig } from "../../config/config.module.ts";
import { ModuleLockfileCoordinator } from "../../database/lockfile-corrdinator.module.ts";
import { ModuleSnapshotDeferIngest } from "./ingest.module.ts";
import { ServiceSnapshotDeferIngestCoordinator } from "./ingest-coordinator.service.ts";

@Module({
	imports: [ModuleConfig, ModuleSnapshotDeferIngest, ModuleLockfileCoordinator],
	providers: [ServiceSnapshotDeferIngestCoordinator],
	exports: [ServiceSnapshotDeferIngestCoordinator],
})
export class ModuleSnapshotDeferIngestCoordinator {}
