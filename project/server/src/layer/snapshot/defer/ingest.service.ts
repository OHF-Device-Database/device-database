import { Inject, Injectable, Optional } from "@nestjs/common";

import { SnapshotDeferIngest } from "../../../service/snapshot/defer/ingest.ts";
import { ServiceIntrospection } from "../../introspection/introspection.service.ts";
import { ServiceSnapshot } from "../snapshot.service.ts";
import { SnapshotDeferTarget } from "./target.interface.ts";

@Injectable()
export class ServiceSnapshotDeferIngest extends SnapshotDeferIngest {
	constructor(
		@Inject(ServiceSnapshot) snapshot: ServiceSnapshot,
		@Optional()
		@Inject(SnapshotDeferTarget)
		target: SnapshotDeferTarget | undefined,
		@Inject(ServiceIntrospection) introspection: ServiceIntrospection,
	) {
		super(snapshot, target, introspection);
	}
}
