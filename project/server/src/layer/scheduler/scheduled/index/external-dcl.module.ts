import { Module } from "@nestjs/common";

import { ModuleIndexExternalDcl } from "../../../index/external/dcl/dcl.module.ts";
import { ServiceSchedulerScheduledIndexExternalDcl } from "./external-dcl.service.ts";

@Module({
	imports: [ModuleIndexExternalDcl],
	providers: [ServiceSchedulerScheduledIndexExternalDcl],
	exports: [ServiceSchedulerScheduledIndexExternalDcl],
})
export class ModuleSchedulerScheduledIndexExternalDcl {}
