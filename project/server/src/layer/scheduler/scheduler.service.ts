import { Inject, Injectable } from "@nestjs/common";

import { Scheduler } from "../../service/scheduler/index.ts";
import { ServiceIntrospection } from "../introspection/introspection.service.ts";
import { SchedulerScheduled } from "./scheduler.registry.ts";

@Injectable()
export class ServiceScheduler extends Scheduler {
	constructor(
		@Inject(SchedulerScheduled) scheduled: SchedulerScheduled,
		@Inject(ServiceIntrospection) introspection: ServiceIntrospection,
	) {
		super(scheduled, introspection);
	}
}
