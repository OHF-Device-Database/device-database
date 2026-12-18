import { Inject, Injectable } from "@nestjs/common";

import { BUILD } from "../../../../build.ts";
import { InterceptorEtag } from "../../../etag.interceptor.ts";
import { ServiceSchedulerScheduledDeriveDeviceIndexed } from "./device-indexed.service.ts";

/**
 * weak entity tag of derived device responses, readable as `<derivation time>.<history commit>.<build>`
 *
 * history is part of it as long as responses carry values of index counterparts
 */
export const deriveDeviceEtag = ({
	derived,
	history,
	build,
}: {
	derived: number | null;
	history: string | null;
	build: string;
}): string => `W/"${derived ?? "none"}.${history ?? "none"}.${build}"`;

/** tags successful responses of derived devices, answers requests already holding the current version with `304` before the handler runs */
@Injectable()
export class InterceptorSchedulerScheduledDeriveDeviceEtag extends InterceptorEtag {
	constructor(
		@Inject(ServiceSchedulerScheduledDeriveDeviceIndexed)
		private readonly service: ServiceSchedulerScheduledDeriveDeviceIndexed,
	) {
		super();
	}

	protected async etag(): Promise<string> {
		return deriveDeviceEtag({
			...(await this.service.version()),
			build: BUILD,
		});
	}
}
