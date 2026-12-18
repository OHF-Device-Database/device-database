import { createHash } from "node:crypto";

import {
	Inject,
	Injectable,
	InternalServerErrorException,
	type RawBodyRequest,
} from "@nestjs/common";
import type { Request } from "express";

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

/** digest of a request body as sent */
const digest = (request: RawBodyRequest<Request>): string => {
	if (typeof request.rawBody === "undefined") {
		throw new InternalServerErrorException("raw request body not retained");
	}

	return createHash("sha256")
		.update(request.rawBody)
		.digest("base64url")
		.slice(0, 22);
};

/** as {@link InterceptorIndexQueryEtag}, responses differing by request body rather than derived devices */
@Injectable()
export class InterceptorIndexQueryValidationEtag extends InterceptorEtag {
	constructor(
		@Inject(ServiceIndexQuery) private readonly service: ServiceIndexQuery,
	) {
		super();
	}

	protected async etag(request: RawBodyRequest<Request>) {
		const { history, dcl } = await this.service.version();
		return { history, dcl, build: BUILD, body: digest(request) };
	}
}
