import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../database/database.module.ts";
import { ModuleIngress } from "../../../ingress/ingress.module.ts";
import { ControllerSchedulerScheduledDeriveDevice } from "./device.controller.ts";
import { ServiceSchedulerScheduledDeriveDevice } from "./device.service.ts";
import { ServiceSchedulerScheduledDeriveDeviceIndexed } from "./device-indexed.service.ts";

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
