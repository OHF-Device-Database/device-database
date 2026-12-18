import type {
	CallHandler,
	ExecutionContext,
	NestInterceptor,
} from "@nestjs/common";
import type { Request } from "express";
import { type Observable, of } from "rxjs";
import { map } from "rxjs/operators";

/** whether `If-None-Match` matches `etag`, compared weakly */
export const etagMatches = (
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
 * tags successful responses with {@link etag}, answers requests already holding it with `304` before the handler runs
 *
 * the tag is read before the handler's reads, so that a response is never tagged newer than its content
 */
export abstract class InterceptorEtag implements NestInterceptor {
	/** constituents of the entity tag, what responses to `request` are currently derived from, cheap to read, absent ones `null` */
	protected abstract etag(
		request: Request,
	): Promise<Readonly<Record<string, string | number | null>>>;

	/** weak entity tag of {@link etag}, ordered by key so that their declaration order doesn't matter */
	private async concatenated(request: Request): Promise<string> {
		const constituents = await this.etag(request);
		const joined = Object.keys(constituents)
			.toSorted()
			.map((key) => constituents[key] ?? "none")
			.join(".");
		return `W/"${joined}"`;
	}

	async intercept(
		context: ExecutionContext,
		next: CallHandler<unknown>,
	): Promise<Observable<unknown>> {
		if (context.getType() !== "http") {
			return next.handle();
		}

		const request = context.switchToHttp().getRequest<Request>();
		const etag = await this.concatenated(request);

		if (etagMatches(request.headers["if-none-match"], etag)) {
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
