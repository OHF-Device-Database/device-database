import type {
	CallHandler,
	ExecutionContext,
	NestInterceptor,
} from "@nestjs/common";
import {
	BadRequestException,
	Inject,
	Injectable,
	UnsupportedMediaTypeException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Schema } from "effect";
import { isLeft } from "effect/Either";
import type { Observable } from "rxjs";

import schema from "../schema.json" with { type: "json" };
import {
	isJsoncContentType,
	mediaType,
	parseJsonc,
	ROUTE_BODY_JSONC,
} from "./body.ts";
import {
	ROUTE_DECODED,
	RouteCodecMetadata,
	RouteSchemaMetadata,
} from "./route.ts";

import type { RouteCodec, RouteSchema } from "./schema.ts";

const Operation = Schema.Struct({
	requestBody: Schema.Struct({
		content: Schema.Record({ key: Schema.String, value: Schema.Unknown }),
	}),
});
const isOperation = Schema.is(Operation);

/** media types the schema declares request bodies of operations in, `<method> <path>` → media types */
const REQUEST_MEDIA_TYPES: ReadonlyMap<string, ReadonlySet<string>> = new Map(
	Object.entries(
		schema.paths as Record<string, Record<string, unknown>>,
	).flatMap(([path, item]) =>
		Object.entries(item).flatMap(([method, operation]) =>
			isOperation(operation)
				? [
						[
							`${method} ${path}`,
							new Set(Object.keys(operation.requestBody.content)),
						] as const,
					]
				: [],
		),
	),
);

/** the parts of the platform request a codec is applied to */
type RequestLike = {
	readonly params?: unknown;
	readonly query?: unknown;
	readonly headers?: Readonly<Record<string, unknown>>;
	readonly body?: unknown;
};

const requestParameters = (
	request: RequestLike,
): Readonly<Record<string, unknown>> => ({
	path: request.params ?? {},
	query: request.query ?? {},
	header: request.headers ?? {},
});

const decode = (
	schema: Schema.Schema.AnyNoContext,
	section: string,
	value: unknown,
): unknown => {
	const decoded = Schema.decodeUnknownEither(schema)(value);
	if (isLeft(decoded)) {
		throw new BadRequestException(
			`invalid ${section}: ${decoded.left.message}`,
		);
	}

	return decoded.right;
};

/** decodes what a `@Route` declares a codec for, before the handler is entered */
@Injectable()
export class InterceptorRouteRequest implements NestInterceptor {
	constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

	intercept(
		context: ExecutionContext,
		next: CallHandler<unknown>,
	): Observable<unknown> {
		if (context.getType() !== "http") {
			return next.handle();
		}

		const request = context.switchToHttp().getRequest();
		const contentType = request.headers?.["content-type"];

		// held as text by the platform as no json parser takes comments, deserialized for everything after, the text retained for `@RequestBodyJsonc`
		if (isJsoncContentType(contentType) && typeof request.body === "string") {
			const text: string = request.body;
			try {
				request.body = parseJsonc(text);
			} catch (e) {
				throw new BadRequestException(
					`malformed request body: ${(e as Error).message}`,
				);
			}
			request[ROUTE_BODY_JSONC] = text;
		}

		// absent on any handler that is not a `@Route`, and ones that don't declares schemas
		const codec: RouteCodec | undefined = this.reflector.get(
			RouteCodecMetadata,
			context.getHandler(),
		);
		if (typeof codec === "undefined") {
			return next.handle();
		}

		if (codec.requestBody !== undefined && typeof contentType === "string") {
			// only of routes the schema describes
			const route: RouteSchema | undefined = this.reflector.get(
				RouteSchemaMetadata,
				context.getHandler(),
			);
			const declared =
				typeof route === "undefined"
					? undefined
					: REQUEST_MEDIA_TYPES.get(`${route.method} ${route.path}`);
			// no parser took the body on, as none handles its content type
			if (
				request.body === undefined ||
				(typeof declared !== "undefined" &&
					!declared.has(mediaType(contentType)))
			) {
				throw new UnsupportedMediaTypeException(
					`unsupported content type <${contentType}>`,
				);
			}
		}

		request[ROUTE_DECODED] = {
			parameters:
				codec.parameters === undefined
					? undefined
					: decode(codec.parameters, "parameters", requestParameters(request)),
			requestBody:
				codec.requestBody === undefined
					? undefined
					: decode(codec.requestBody, "request body", request.body),
		};

		return next.handle();
	}
}
