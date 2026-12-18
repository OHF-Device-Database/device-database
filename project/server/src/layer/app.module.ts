import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR, DiscoveryModule } from "@nestjs/core";

import { config, SnapshotDeferTarget } from "../config/index.ts";
import { InterceptorRouteBody } from "./body.interceptor.ts";
import { ModuleCallbackVendorSlack } from "./callback/vendor/slack/slack.module.ts";
import { ModuleDatabaseCoordinator } from "./database/database-coordinator.module.ts";
import { ModuleLockfileCoordinator } from "./database/lockfile-corrdinator.module.ts";
import { ModuleHealth } from "./health/health.module.ts";
import { ModuleIndex } from "./index/index.module.ts";
import { ModuleIndexQuery } from "./index/query/query.module.ts";
import { ModuleIntrospection } from "./introspection/introspection.module.ts";
import { ModuleOpenapiExplorer } from "./openapi/explorer/explorer.module.ts";
import { InterceptorRouteRequest } from "./request.interceptor.ts";
import { InterceptorEndpointResponse } from "./response.interceptor.ts";
import { ModuleSchedulerCoordinator } from "./scheduler/scheduler-coordinator.module.ts";
import { ModuleSnapshotDeferIngestCoordinator } from "./snapshot/defer/ingest-coordinator.module.ts";
import { ModuleSnapshotDeferTarget } from "./snapshot/defer/target.module.ts";
import { ModuleSnapshotDeferTargetObjectStore } from "./snapshot/defer/target-object-store.module.ts";
import { ModuleSnapshot } from "./snapshot/snapshot.module.ts";

// resolved eagerly because module metadata is evaluated before the injector exists
const c = config();

@Module({
	imports: [
		// intentionally first so it's interceptor wraps all succeeding imports
		ModuleIntrospection,
		// lets `streamedRoutes` find what handlers declared before routes are mapped
		DiscoveryModule,
		// needs to be explicitly imported for lifecycle hooks to fire
		ModuleDatabaseCoordinator,
		ModuleLockfileCoordinator,
		ModuleSchedulerCoordinator,
		...(c.snapshot.defer.target === SnapshotDeferTarget.ObjectStore
			? [
					ModuleSnapshotDeferTarget.forRoot(
						ModuleSnapshotDeferTargetObjectStore,
					),
				]
			: []),
		ModuleSnapshotDeferIngestCoordinator,
		ModuleSnapshot,
		ModuleCallbackVendorSlack.forRoot(c),
		ModuleIndex,
		ModuleIndexQuery,
		ModuleHealth,
		ModuleOpenapiExplorer,
	],
	providers: [
		{ provide: APP_INTERCEPTOR, useClass: InterceptorRouteBody },
		{ provide: APP_INTERCEPTOR, useClass: InterceptorRouteRequest },
		{ provide: APP_INTERCEPTOR, useClass: InterceptorEndpointResponse },
	],
})
export class ModuleApp {}
