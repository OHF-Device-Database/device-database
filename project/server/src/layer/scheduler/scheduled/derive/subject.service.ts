import { Inject, Injectable } from "@nestjs/common";

import { SchedulerScheduledDeriveSubject } from "../../../../service/scheduler/scheduled/derive/subject.ts";
import { DatabaseDerived } from "../../../database/database.module.ts";

import type { IDatabase } from "../../../../service/database/index.ts";

@Injectable()
export class ServiceSchedulerScheduledDeriveSubject extends SchedulerScheduledDeriveSubject {
	constructor(@Inject(DatabaseDerived) db: IDatabase<"derived">) {
		super(db);
	}
}
