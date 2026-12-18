import { Inject, Injectable } from "@nestjs/common";

import { SchedulerScheduledDeriveDevice } from "../../../../service/scheduler/scheduled/derive/device/index.ts";
import { DatabaseDerived } from "../../../database/database.module.ts";

import type { IDatabase } from "../../../../service/database/index.ts";

@Injectable()
export class ServiceSchedulerScheduledDeriveDevice extends SchedulerScheduledDeriveDevice {
	constructor(@Inject(DatabaseDerived) db: IDatabase<"derived">) {
		super(db);
	}
}
