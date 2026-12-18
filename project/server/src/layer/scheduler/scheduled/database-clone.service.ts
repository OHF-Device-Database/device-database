import { Inject, Injectable } from "@nestjs/common";

import { DatabaseStaging } from "../../database/database.module.ts";

import type {
	DatabaseSwappableGeneration,
	IDatabaseSwappable,
} from "../../../service/database/index.ts";
import type {
	SchedulerScheduled,
	SchedulerScheduledDescriptor,
} from "../../../service/scheduler/base.ts";

@Injectable()
export class ServiceSchedulerScheduledDatabaseClone
	implements
		SchedulerScheduled<
			typeof ServiceSchedulerScheduledDatabaseClone,
			ServiceSchedulerScheduledDatabaseCloneDescriptor
		>
{
	static readonly id = Symbol("ServiceSchedulerScheduledDatabaseClone");

	static readonly prerequisites = [];

	constructor(
		@Inject(DatabaseStaging) private db: IDatabaseSwappable<"staging">,
	) {}

	async run(): Promise<DatabaseSwappableGeneration<"staging">> {
		const clone = await this.db.copy({
			pragmas: {
				foreign_keys: "on",
				journal_mode: "off",
				synchronous: "off",
			},
			// defensive mode disallows "off" journal mode
			defensive: false,
		});
		await clone.spawn();

		return clone;
	}
}
export type ServiceSchedulerScheduledDatabaseCloneDescriptor =
	SchedulerScheduledDescriptor<
		typeof ServiceSchedulerScheduledDatabaseClone.id,
		DatabaseSwappableGeneration<"staging">
	>;
