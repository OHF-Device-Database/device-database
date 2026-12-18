import { Inject, Injectable } from "@nestjs/common";
import type { PickDeep } from "type-fest";

import { SnapshotDeferTargetObjectStore } from "../../../service/snapshot/defer/object-store.ts";
import { Config } from "../../config/config.module.ts";
import { ServiceSnapshot } from "../snapshot.service.ts";

@Injectable()
export class ServiceSnapshotDeferTargetObjectStore extends SnapshotDeferTargetObjectStore {
	constructor(
		@Inject(Config) config: PickDeep<Config, "snapshot.defer.objectStore">,
		@Inject(ServiceSnapshot) snapshot: ServiceSnapshot,
	) {
		super(snapshot, config.snapshot.defer.objectStore);
	}
}
