import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../database/database.module";
import { ModuleIngress } from "../../../ingress/ingress.module";
import { ControllerSchedulerScheduledDeriveDevice } from "./device.controller";
import { ServiceSchedulerScheduledDeriveDevice } from "./device.service";
import { ServiceSchedulerScheduledDeriveDeviceIndexed } from "./device-indexed.service";

@Module({
	imports: [ModuleDatabase, ModuleIngress],
	providers: [
		ServiceSchedulerScheduledDeriveDevice,
		ServiceSchedulerScheduledDeriveDeviceIndexed,
	],
	controllers: [ControllerSchedulerScheduledDeriveDevice],
	exports: [ServiceSchedulerScheduledDeriveDevice],
})
export class ModuleSchedulerScheduledDeriveDevice {}
