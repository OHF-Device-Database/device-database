import type {
	CallHandler,
	ExecutionContext,
	NestInterceptor,
} from "@nestjs/common";
import { Inject, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { type Observable, of } from "rxjs";
import { map } from "rxjs/operators";

import { BUILD } from "../../../build";
import { ServiceIndexQuery } from "./query.service";

/**
 * weak entity tag of every index response, readable as `<history commit>.<dcl ledger height>.<build>`
 *
 * derived data (e.g. ordering by device counts, facts of derived devices) isn't part of it, responses may lag behind it until the next change of either
 */
export const indexQueryEtag = ({
	history,
	dcl,
	build,
}: {
	history: string | null;
	dcl: number | null;
	build: string;
}): string => `W/"${history ?? "none"}.${dcl ?? "none"}.${build}"`;

/** whether `If-None-Match` matches `etag`, compared weakly */
export const indexQueryEtagMatches = (
	header: string | undefined,
	etag: string,
): boolean => {
	if (typeof header === "undefined") {
		return false;
	}

	const opaque = (tag: string) => tag.trim().replace(/^W\//, "");
	return header
		.split(",")
		.some((tag) => tag.trim() === "*" || opaque(tag) === opaque(etag));
};

/**
 * tags successful responses of the index, answers requests already holding the current version with `304` before the handler runs
 *
 * the version is read before the handler's reads, so that a response is never tagged newer than its content
 */
@Injectable()
export class InterceptorIndexQueryEtag implements NestInterceptor {
	constructor(
		@Inject(ServiceIndexQuery) private readonly service: ServiceIndexQuery,
	) {}

	async intercept(
		context: ExecutionContext,
		next: CallHandler<unknown>,
	): Promise<Observable<unknown>> {
		if (context.getType() !== "http") {
			return next.handle();
		}

		const etag = indexQueryEtag({
			...(await this.service.version()),
			build: BUILD,
		});

		const request = context.switchToHttp().getRequest<Request>();
		if (indexQueryEtagMatches(request.headers["if-none-match"], etag)) {
			// unwrapped by `InterceptorEndpointResponse`, as handlers' responses are, along with what a `200` would have carried for caches to update
			return of({
				code: 304,
				headers: {
					etag,
					"access-control-allow-origin": "*",
					"cache-control": "no-cache",
				},
			});
		}

		return next.handle().pipe(
			map((result) => {
				if (
					typeof result !== "object" ||
					result === null ||
					!("code" in result) ||
					typeof result.code !== "number" ||
					result.code < 200 ||
					result.code >= 300
				) {
					return result;
				}

				const headers =
					"headers" in result && typeof result.headers === "object"
						? result.headers
						: {};
				return { ...result, headers: { ...headers, etag } };
			}),
		);
	}
}
