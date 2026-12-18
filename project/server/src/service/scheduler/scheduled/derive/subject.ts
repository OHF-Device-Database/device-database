import { deleteDerivedSubjects } from "../../../database/query/derived/subject-delete.ts";
import { insertDerivedSubjects } from "../../../database/query/derived/subject-insert.ts";

import type { IDatabase } from "../../../database/index.ts";
import type { SchedulerScheduled } from "../../base.ts";

export class SchedulerScheduledDeriveSubject
	implements SchedulerScheduled<typeof SchedulerScheduledDeriveSubject>
{
	static readonly id = Symbol("SchedulerScheduledDeriveSubject");

	static readonly prerequisites = [];

	constructor(private db: IDatabase<"derived">) {}

	async run(): Promise<void> {
		await this.db.begin(
			"w",
			async (t) => {
				await t.run(deleteDerivedSubjects.bind.anonymous([]));
				await t.run(insertDerivedSubjects.bind.named({ window: 60 * 60 * 25 }));
			},
			"RefreshDerivedSubjects",
		);
	}
}
