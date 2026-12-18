import { Inject, Injectable } from "@nestjs/common";

import { BUILD } from "../../../../build.ts";
import { InterceptorEtag } from "../../../etag.interceptor.ts";
import { ServiceSchedulerScheduledDeriveDeviceIndexed } from "./device-indexed.service.ts";

/**
 * tags successful responses of derived devices, answers requests already holding the current version with `304` before the handler runs
 *
 * history is part of it as long as responses carry values of index counterparts
 */
@Injectable()
export class InterceptorSchedulerScheduledDeriveDeviceEtag extends InterceptorEtag {
	constructor(
		@Inject(ServiceSchedulerScheduledDeriveDeviceIndexed)
		private readonly service: ServiceSchedulerScheduledDeriveDeviceIndexed,
	) {
		super();
	}

	protected async etag() {
		return { ...(await this.service.version()), build: BUILD };
	}
}
