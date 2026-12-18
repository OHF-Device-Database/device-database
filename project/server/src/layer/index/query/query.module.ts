import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../database/database.module.ts";
import { ModuleIngress } from "../../ingress/ingress.module.ts";
import { ModuleSchedulerScheduledDeriveDevice } from "../../scheduler/scheduled/derive/device.module.ts";
import { ControllerIndexQuery } from "./query.controller.ts";
import { ServiceIndexQuery } from "./query.service.ts";

@Module({
	imports: [
		ModuleDatabase,
		ModuleIngress,
		ModuleSchedulerScheduledDeriveDevice,
	],
	controllers: [ControllerIndexQuery],
	providers: [ServiceIndexQuery],
})
export class ModuleIndexQuery {}
