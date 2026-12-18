import { Module } from "@nestjs/common";

import { ModuleConfig } from "../../config/config.module.ts";
import { ModuleSnapshot } from "../snapshot.module.ts";
import {
	_ModuleSnapshotDeferTarget,
	SnapshotDeferTarget,
} from "./target.interface.ts";
import { ServiceSnapshotDeferTargetObjectStore } from "./target-object-store.service.ts";

@Module({
	imports: [ModuleConfig, ModuleSnapshot],
	providers: [
		{
			provide: SnapshotDeferTarget,
			useClass: ServiceSnapshotDeferTargetObjectStore,
		},
	],
	exports: [SnapshotDeferTarget],
})
export class ModuleSnapshotDeferTargetObjectStore extends _ModuleSnapshotDeferTarget {}
