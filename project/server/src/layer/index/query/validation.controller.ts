import {
	Controller,
	Header,
	HttpCode,
	Inject,
	Options,
	UseInterceptors,
} from "@nestjs/common";
import { Schema } from "effect";

import { Uuid } from "../../../type/codec/uuid.ts";
import { isNone } from "../../../type/maybe.ts";
import { Route } from "../../route.ts";
import { EntityKind } from "../locate.ts";
import { InterceptorIndexQueryValidationEtag } from "./etag.interceptor.ts";
import { ServiceIndexQueryValidation } from "./validation.service.ts";

// kebab-case, as identifiers of categories and traits are
const Kebab = Schema.String.pipe(Schema.pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/u));

const parameters = <I extends string, A extends string>(
	id: Schema.Schema<A, I>,
) => Schema.Struct({ path: Schema.Struct({ id, trait: Schema.String }) });

const ParametersUuid = parameters(Uuid);
type ParametersUuid = typeof ParametersUuid.Type;

// categories are laid out flat by id
const ParametersCategory = parameters(Kebab);
type ParametersCategory = typeof ParametersCategory.Type;

const RequestBody = Schema.Struct({
	language: Schema.optional(Schema.String),
	content: Schema.Record({ key: Schema.String, value: Schema.Unknown }),
});
type RequestBody = typeof RequestBody.Type;

const ParametersTrait = Schema.Struct({
	path: Schema.Struct({ entity: EntityKind, trait: Kebab }),
});
type ParametersTrait = typeof ParametersTrait.Type;

const Json = Schema.Record({ key: Schema.String, value: Schema.Unknown });

const RequestBodyTrait = Schema.Struct({
	definition: Json,
	translations: Schema.Record({ key: Schema.String, value: Json }),
});
type RequestBodyTrait = typeof RequestBodyTrait.Type;

const PATHS = {
	device: "/api/unstable/index/entities/devices/{id}/traits/{trait}/validation",
	brand: "/api/unstable/index/entities/brands/{id}/traits/{trait}/validation",
	category:
		"/api/unstable/index/entities/categories/{id}/traits/{trait}/validation",
	trait: "/api/unstable/index/traits/{entity}/{trait}/validation",
} as const;

const NOT_FOUND = {
	code: 404,
	contentType: "text/plain",
	body: "not found",
	headers: { "access-control-allow-origin": "*" },
} as const;

const HEADERS = {
	"access-control-allow-origin": "*",
	// `etag` set by `InterceptorIndexQueryValidationEtag`, revalidated through it before reuse
	"access-control-expose-headers": "etag",
	"cache-control": "no-cache",
	"accept-query": "application/json",
} as const;

@Controller()
export class ControllerIndexQueryValidation {
	constructor(
		@Inject(ServiceIndexQueryValidation)
		private readonly service: ServiceIndexQueryValidation,
	) {}

	// `query` isn't safelisted, and json bodies aren't either → browsers ask ahead
	@Options(
		Object.values(PATHS).map((path) => path.replace(/\{(\w+)\}/gu, ":$1")),
	)
	@HttpCode(204)
	@Header("access-control-allow-origin", "*")
	@Header("access-control-allow-methods", "QUERY")
	@Header("access-control-allow-headers", "content-type, if-none-match")
	@Header("access-control-max-age", "86400")
	@Header("accept-query", "application/json")
	preflight(): void {}

	@Route("query", PATHS.device, {
		parameters: ParametersUuid,
		requestBody: RequestBody,
	})
	@UseInterceptors(InterceptorIndexQueryValidationEtag)
	async device(parameters: ParametersUuid, body: RequestBody) {
		return await this.validate("device", parameters, body);
	}

	@Route("query", PATHS.brand, {
		parameters: ParametersUuid,
		requestBody: RequestBody,
	})
	@UseInterceptors(InterceptorIndexQueryValidationEtag)
	async brand(parameters: ParametersUuid, body: RequestBody) {
		return await this.validate("brand", parameters, body);
	}

	@Route("query", PATHS.category, {
		parameters: ParametersCategory,
		requestBody: RequestBody,
	})
	@UseInterceptors(InterceptorIndexQueryValidationEtag)
	async category(parameters: ParametersCategory, body: RequestBody) {
		return await this.validate("category", parameters, body);
	}

	@Route("query", PATHS.trait, {
		parameters: ParametersTrait,
		requestBody: RequestBodyTrait,
	})
	@UseInterceptors(InterceptorIndexQueryValidationEtag)
	async trait(
		{ path: { entity, trait } }: ParametersTrait,
		{ definition, translations }: RequestBodyTrait,
	) {
		return {
			code: 200,
			contentType: "application/json",
			body: await this.service.trait({
				kind: entity,
				trait,
				definition,
				translations,
			}),
			headers: HEADERS,
		} as const;
	}

	private async validate(
		kind: EntityKind,
		{ path: { id, trait } }: ParametersUuid | ParametersCategory,
		{ language, content }: RequestBody,
	) {
		const result = await this.service.validate({
			kind,
			id,
			trait,
			language,
			content,
		});
		if (isNone(result)) {
			return NOT_FOUND;
		}

		return {
			code: 200,
			contentType: "application/json",
			body: result,
			headers: HEADERS,
		} as const;
	}
}
