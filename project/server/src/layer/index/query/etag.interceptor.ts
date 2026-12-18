import { Inject, Injectable } from "@nestjs/common";

import { BUILD } from "../../../build.ts";
import { InterceptorEtag } from "../../etag.interceptor.ts";
import { ServiceIndexQuery } from "./query.service.ts";

/** weak entity tag of every index response, readable as `<history commit>.<dcl ledger height>.<derivation time>.<build>` */
export const indexQueryEtag = ({
	history,
	dcl,
	derived,
	build,
}: {
	history: string | null;
	dcl: number | null;
	/** of derived devices, which responses draw on (e.g. ordering by device counts, facts of derived devices) */
	derived: number | null;
	build: string;
}): string =>
	`W/"${history ?? "none"}.${dcl ?? "none"}.${derived ?? "none"}.${build}"`;

/** tags successful responses of the index, answers requests already holding the current version with `304` before the handler runs */
@Injectable()
export class InterceptorIndexQueryEtag extends InterceptorEtag {
	constructor(
		@Inject(ServiceIndexQuery) private readonly service: ServiceIndexQuery,
	) {
		super();
	}

	protected async etag(): Promise<string> {
		return indexQueryEtag({ ...(await this.service.version()), build: BUILD });
	}
}
