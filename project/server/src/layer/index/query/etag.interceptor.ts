import { Inject, Injectable } from "@nestjs/common";

import { BUILD } from "../../../build.ts";
import { InterceptorEtag } from "../../etag.interceptor.ts";
import { ServiceIndexQuery } from "./query.service.ts";

/**
 * tags successful responses of the index, answers requests already holding the current version with `304` before the handler runs
 *
 * derivation time is part of it, as responses draw on derived devices (e.g. ordering by device counts, facts of derived devices)
 */
@Injectable()
export class InterceptorIndexQueryEtag extends InterceptorEtag {
	constructor(
		@Inject(ServiceIndexQuery) private readonly service: ServiceIndexQuery,
	) {
		super();
	}

	protected async etag() {
		return { ...(await this.service.version()), build: BUILD };
	}
}
