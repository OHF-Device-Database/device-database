import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../database/database.module";
import { ModuleIngress } from "../../ingress/ingress.module";
import { ModuleSchedulerScheduledDeriveDevice } from "../../scheduler/scheduled/derive/device.module";
import { ControllerIndexQuery } from "./query.controller";
import { ServiceIndexQuery } from "./query.service";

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
