import { type DynamicModule, Module } from "@nestjs/common";
import type { PickDeep } from "type-fest";

import { isNone } from "../../../../type/maybe.ts";
import { Config, ModuleConfig } from "../../../config/config.module.ts";
import {
	DatabaseDerived,
	DatabaseStaging,
	ModuleDatabase,
} from "../../../database/database.module.ts";
import { ModuleSchedulerCoordinator } from "../../../scheduler/scheduler-coordinator.module.ts";
import { ServiceSchedulerCoordinator } from "../../../scheduler/scheduler-coordinator.service.ts";
import { ModuleSnapshotDeferIngest } from "../../../snapshot/defer/ingest.module.ts";
import { ServiceSnapshotDeferIngest } from "../../../snapshot/defer/ingest.service.ts";
import { ControllerCallbackVendorSlack } from "./slack.controller.ts";
import { CallbackVendorSlack } from "./slack.interface.ts";
import { ServiceCallbackVendorSlack } from "./slack.service.ts";

import type { IDatabase } from "../../../../service/database/index.ts";

@Module({})
export class ModuleCallbackVendorSlack {
	static forRoot(config: PickDeep<Config, "vendor.slack">): DynamicModule {
		if (isNone(config.vendor.slack)) {
			// route stays registered so that it can report the callback as unconfigured
			return {
				module: ModuleCallbackVendorSlack,
				controllers: [ControllerCallbackVendorSlack],
			};
		}

		return {
			global: true,
			module: ModuleCallbackVendorSlack,
			imports: [
				ModuleConfig,
				ModuleSnapshotDeferIngest,
				ModuleSchedulerCoordinator,
				ModuleDatabase,
			],
			controllers: [ControllerCallbackVendorSlack],
			providers: [
				{
					provide: CallbackVendorSlack,
					inject: [
						Config,
						ServiceSnapshotDeferIngest,
						ServiceSchedulerCoordinator,
						DatabaseDerived,
						DatabaseStaging,
					],
					useFactory: (
						config: PickDeep<Config, "vendor.slack">,
						ingest: ServiceSnapshotDeferIngest,
						scheduler: ServiceSchedulerCoordinator,
						derived: IDatabase<"derived">,
						staging: IDatabase<"staging">,
					) => {
						// guarded by `forRoot`
						if (isNone(config.vendor.slack)) {
							throw new Error("unreachable");
						}

						return new ServiceCallbackVendorSlack(
							{
								signingKey: config.vendor.slack.callback.signingKey,
								botToken: config.vendor.slack.botToken,
							},
							ingest,
							scheduler,
							{ derived, staging },
						);
					},
				},
			],
			exports: [CallbackVendorSlack],
		};
	}
}
