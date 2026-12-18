import { Controller, Inject, UseInterceptors } from "@nestjs/common";
import { Schema } from "effect";

import integrations from "../../../data/categorized-integrations.json" with {
	type: "json",
};
import { floor, Integer } from "../../../type/codec/integer.ts";
import { Uuid } from "../../../type/codec/uuid.ts";
import { isNone, type Maybe } from "../../../type/maybe.ts";
import { RequestPath } from "../../http.ts";
import { ServiceIngress } from "../../ingress/ingress.service.ts";
import { Route } from "../../route.ts";
import { ServiceSchedulerScheduledDeriveDevice } from "../../scheduler/scheduled/derive/device.service.ts";
import { EntityKind } from "../locate.ts";
import { InterceptorIndexQueryEtag } from "./etag.interceptor.ts";
import {
	type IndexQueryTraitFilter,
	parseIndexQueryTraitFilters,
} from "./filter.ts";
import {
	INDEX_QUERY_VALUES_SIZE,
	type IndexQueryDefinition,
	type IndexQueryDefinitions,
	type IndexQueryTitle,
	type IndexQueryValues,
	indexQueryTerms,
	ServiceIndexQuery,
} from "./query.service.ts";
import { IndexQueryRender } from "./render.ts";

const Page = Schema.compose(Schema.NumberFromString, Integer);
const Size = Schema.compose(
	Schema.NumberFromString.pipe(Schema.between(10, 50)),
	Integer,
);
const TraitFilters = Schema.Union(Schema.Array(Schema.String), Schema.String);

const ParametersDistribution = Schema.Struct({
	path: Schema.Struct({ entity: EntityKind }),
	query: Schema.Struct({
		term: Schema.optional(Schema.String),
		trait: Schema.optional(TraitFilters),
	}),
});
type ParametersDistribution = typeof ParametersDistribution.Type;

const ParametersTraits = Schema.Struct({
	path: Schema.Struct({ entity: EntityKind }),
	query: Schema.partial(Schema.Struct({ page: Page, size: Size })),
});
type ParametersTraits = typeof ParametersTraits.Type;

const ParametersTrait = Schema.Struct({
	path: Schema.Struct({ entity: EntityKind, trait: Schema.String }),
});
type ParametersTrait = typeof ParametersTrait.Type;

const ParametersTraitOptions = Schema.Struct({
	path: Schema.Struct({ entity: EntityKind, trait: Schema.String }),
	query: Schema.partial(
		Schema.Struct({ page: Page, size: Size, term: Schema.String }),
	),
});
type ParametersTraitOptions = typeof ParametersTraitOptions.Type;

const ParametersEntities = Schema.Struct({
	query: Schema.partial(
		Schema.Struct({
			page: Page,
			size: Size,
			term: Schema.String,
			trait: TraitFilters,
		}),
	),
});
type ParametersEntities = typeof ParametersEntities.Type;

const ParametersCategories = Schema.Struct({
	query: Schema.partial(
		Schema.Struct({
			page: Page,
			size: Size,
			term: Schema.String,
			parent: Schema.String,
			trait: TraitFilters,
		}),
	),
});
type ParametersCategories = typeof ParametersCategories.Type;

const ParametersEntity = Schema.Struct({
	path: Schema.Struct({ id: Schema.String }),
});
type ParametersEntity = typeof ParametersEntity.Type;

const ParametersEntityTrait = Schema.Struct({
	path: Schema.Struct({ id: Schema.String, trait: Schema.String }),
	query: Schema.partial(Schema.Struct({ page: Page, size: Size })),
});
type ParametersEntityTrait = typeof ParametersEntityTrait.Type;

const isUuid = Schema.is(Uuid);

const CORS_HEADERS = {
	"access-control-allow-origin": "*",
} as const;

const NOT_FOUND = {
	code: 404,
	contentType: "text/plain",
	body: "not found",
	headers: CORS_HEADERS,
} as const;

const INVALID_TRAIT_FILTER = {
	code: 400,
	contentType: "text/plain",
	body: "invalid trait filter",
	headers: CORS_HEADERS,
} as const;

// `etag` set by `InterceptorIndexQueryEtag`, revalidated through it before reuse
const RESOURCE_HEADERS = {
	...CORS_HEADERS,
	"access-control-expose-headers": "etag",
	"cache-control": "no-cache",
} as const;

const COLLECTION_HEADERS = {
	...CORS_HEADERS,
	"access-control-expose-headers": "content-range, link, etag",
	"cache-control": "no-cache",
} as const;

@Controller()
@UseInterceptors(InterceptorIndexQueryEtag)
export class ControllerIndexQuery {
	constructor(
		@Inject(ServiceIndexQuery) private readonly service: ServiceIndexQuery,
		@Inject(ServiceIngress) private readonly ingress: ServiceIngress,
		@Inject(ServiceSchedulerScheduledDeriveDevice)
		private readonly derive: ServiceSchedulerScheduledDeriveDevice,
	) {}

	/** `null` when invalid for entities of `kind` */
	private static filters(
		definitions: IndexQueryDefinitions,
		kind: EntityKind,
		raw: string | readonly string[] | undefined,
	): Maybe<IndexQueryTraitFilter[]> {
		return parseIndexQueryTraitFilters(
			typeof raw === "string" ? [raw] : (raw ?? []),
			new Map(
				[...(definitions.get(kind) ?? [])].map(([trait, { type }]) => [
					trait,
					type,
				]),
			),
		);
	}

	/** definition, along with the first page of a picker's options */
	private async definition(
		render: IndexQueryRender,
		definition: IndexQueryDefinition,
	) {
		if (definition.type !== "picker") {
			return render.definition(definition);
		}

		const paginated = await this.ingress.paged(({ offset, limit }) =>
			this.service.options(definition, {
				terms: [],
				offset,
				limit,
			}),
		)({
			path: render.optionsUrl(definition.kind, definition.trait),
			page: floor(0),
			size: undefined,
		});
		return render.definition(definition, {
			items: paginated.items.map((ref) => render.option(definition, ref)),
			total: paginated.total,
			next: paginated.links.next?.toString(),
		});
	}

	/** page of served entities of a kind, `null` when filters are invalid */
	private async entities(
		kind: EntityKind,
		{
			page,
			size,
			term,
			trait,
			parent,
		}: {
			page?: Integer | undefined;
			size?: Integer | undefined;
			term?: string | undefined;
			trait?: string | readonly string[] | undefined;
			parent?: string | undefined;
		},
		path: string,
	) {
		const definitions = await this.service.definitions();
		const filters = ControllerIndexQuery.filters(definitions, kind, trait);
		if (isNone(filters)) {
			return null;
		}

		const paginated = await this.ingress.paged(({ offset, limit }) =>
			this.service.entities(kind, {
				terms: indexQueryTerms(term),
				filters,
				parent,
				offset,
				limit,
			}),
		)({ path, page, size });
		const render = new IndexQueryRender(
			this.ingress.origin,
			definitions,
			await this.service.page(definitions, kind, paginated.items),
		);

		return { paginated, render };
	}

	/** served entity of a kind along with what it links to, `null` when absent */
	private async entity(
		kind: EntityKind,
		id: string,
	): Promise<IndexQueryRender> {
		const definitions = await this.service.definitions();
		return new IndexQueryRender(
			this.ingress.origin,
			definitions,
			await this.service.page(definitions, kind, [id]),
		);
	}

	/** trait of a served entity, values / links of traits holding multiple paged */
	private async entityTrait(
		kind: EntityKind,
		{ path: { id, trait }, query: { page, size } }: ParametersEntityTrait,
	) {
		const definitions = await this.service.definitions();
		const window = {
			page: page ?? floor(0),
			size: size ?? INDEX_QUERY_VALUES_SIZE,
		};
		const rendered = new IndexQueryRender(
			this.ingress.origin,
			definitions,
			await this.service.page(definitions, kind, [id], {
				trait,
				offset: window.page * window.size,
				limit: window.size,
			}),
			window,
		).entityTrait(kind, id, trait);
		if (isNone(rendered)) {
			return NOT_FOUND;
		}

		return {
			code: 200,
			contentType: "application/json",
			body: rendered,
			headers: RESOURCE_HEADERS,
		} as const;
	}

	@Route("get", "/api/unstable/index/distribution/{entity}", {
		parameters: ParametersDistribution,
	})
	async distribution({
		path: { entity },
		query: { term, trait },
	}: ParametersDistribution) {
		// of every kind, options of link traits titled by what they link to
		const definitions = await this.service.definitions();
		const filters = ControllerIndexQuery.filters(definitions, entity, trait);
		if (isNone(filters)) {
			return INVALID_TRAIT_FILTER;
		}

		const distributions = await this.service.distribution(definitions, entity, {
			terms: indexQueryTerms(term),
			filters,
		});

		// kind → identifiers of entities, resource → identifiers of external resources options refer to
		const linked = new Map<EntityKind, Set<string>>();
		const picked = new Map<string, Set<string>>();
		for (const [trait, distribution] of distributions) {
			const resource = definitions.get(entity)?.get(trait)?.resource;
			if (distribution.kind !== "options") {
				continue;
			}

			// entities and titles looked up by id as text
			const identifiers = distribution.options.map(({ value }) =>
				String(value),
			);
			if (resource?.type === "internal" && resource.id.startsWith("entity-")) {
				const kind = resource.id.slice("entity-".length) as EntityKind;
				const bucket = linked.get(kind);
				if (typeof bucket === "undefined") {
					linked.set(kind, new Set(identifiers));
				} else {
					for (const id of identifiers) {
						bucket.add(id);
					}
				}
			} else if (resource?.type === "external") {
				const bucket = picked.get(resource.id);
				if (typeof bucket === "undefined") {
					picked.set(resource.id, new Set(identifiers));
				} else {
					for (const id of identifiers) {
						bucket.add(id);
					}
				}
			}
		}

		// pages of each kind merged, kinds they link to overlapping
		const entities = new Map<
			EntityKind,
			Map<string, ReadonlyMap<string, IndexQueryValues>>
		>();
		for (const [kind, identifiers] of linked) {
			const page = await this.service.page(definitions, kind, [...identifiers]);
			for (const [linkedKind, byId] of page.entities) {
				const bucket = entities.get(linkedKind);
				if (typeof bucket === "undefined") {
					entities.set(linkedKind, new Map(byId));
				} else {
					for (const [id, traits] of byId) {
						bucket.set(id, traits);
					}
				}
			}
		}
		const titles = new Map<string, ReadonlyMap<string, IndexQueryTitle>>();
		for (const [resource, identifiers] of picked) {
			titles.set(resource, await this.service.titles(resource, identifiers));
		}
		const render = new IndexQueryRender(this.ingress.origin, definitions, {
			entities,
			titles,
		});

		return {
			code: 200,
			contentType: "application/json",
			// ordered by trait as distributions are, definitions without options of their own
			body: [...distributions].flatMap(([trait, distribution]) => {
				const definition = definitions.get(entity)?.get(trait);
				if (typeof definition === "undefined") {
					return [];
				}

				return [
					{
						...render.definition(definition),
						distribution:
							distribution.kind === "options"
								? {
										kind: distribution.kind,
										options: distribution.options.map(({ value, count }) =>
											// toggles unlabeled
											definition.type === "toggle"
												? { value: value === "true", count }
												: { ...render.picked(definition, value), count },
										),
									}
								: distribution,
					},
				];
			}),
			headers: RESOURCE_HEADERS,
		} as const;
	}

	@Route("get", "/api/unstable/index/traits/{entity}", {
		parameters: ParametersTraits,
	})
	async traits(
		{ path: { entity }, query: { page, size } }: ParametersTraits,
		@RequestPath() path: string,
	) {
		const paginated = await this.ingress.paged(({ offset, limit }) =>
			this.service.definitionsPage(entity, { offset, limit }),
		)({ path, page, size });
		// definitions are rendered on their own
		const render = new IndexQueryRender(this.ingress.origin, new Map());

		return {
			code: 200,
			contentType: "application/json",
			body: await Promise.all(
				paginated.items.map((definition) =>
					this.definition(render, definition),
				),
			),
			headers: { ...COLLECTION_HEADERS, ...paginated.headers },
		} as const;
	}

	@Route("get", "/api/unstable/index/traits/{entity}/{trait}", {
		parameters: ParametersTrait,
	})
	async trait({ path: { entity, trait } }: ParametersTrait) {
		const definitions = await this.service.definitions({
			kind: entity,
			trait,
		});
		const definition = definitions.get(entity)?.get(trait);
		if (typeof definition === "undefined") {
			return NOT_FOUND;
		}

		return {
			code: 200,
			contentType: "application/json",
			body: await this.definition(
				new IndexQueryRender(this.ingress.origin, definitions),
				definition,
			),
			headers: RESOURCE_HEADERS,
		} as const;
	}

	@Route("get", "/api/unstable/index/traits/{entity}/{trait}/options", {
		parameters: ParametersTraitOptions,
	})
	async traitOptions(
		{
			path: { entity, trait },
			query: { page, size, term },
		}: ParametersTraitOptions,
		@RequestPath() path: string,
	) {
		const definitions = await this.service.definitions({
			kind: entity,
			trait,
		});
		const definition = definitions.get(entity)?.get(trait);
		if (definition?.type !== "picker") {
			return NOT_FOUND;
		}

		const render = new IndexQueryRender(this.ingress.origin, definitions);
		const paginated = await this.ingress.paged(({ offset, limit }) =>
			this.service.options(definition, {
				terms: indexQueryTerms(term),
				offset,
				limit,
			}),
		)({ path, page, size });
		return {
			code: 200,
			contentType: "application/json",
			body: paginated.items.map((ref) => render.option(definition, ref)),
			headers: { ...COLLECTION_HEADERS, ...paginated.headers },
		} as const;
	}

	@Route("get", "/api/unstable/index/entities/devices", {
		parameters: ParametersEntities,
	})
	async devices({ query }: ParametersEntities, @RequestPath() path: string) {
		const entities = await this.entities("device", query, path);
		if (isNone(entities)) {
			return INVALID_TRAIT_FILTER;
		}

		const { paginated, render } = entities;
		return {
			code: 200,
			contentType: "application/json",
			body: paginated.items.flatMap((id) => render.device(id) ?? []),
			headers: { ...COLLECTION_HEADERS, ...paginated.headers },
		} as const;
	}

	@Route("get", "/api/unstable/index/entities/devices/{id}", {
		parameters: ParametersEntity,
	})
	async device({ path: { id } }: ParametersEntity) {
		const device = (await this.entity("device", id)).device(id);
		// facts of the derived device are required alongside
		const derived =
			isNone(device) || !isUuid(id) ? null : await this.derive.device({ id });
		if (isNone(device) || isNone(derived)) {
			return NOT_FOUND;
		}

		const integration =
			derived.integration in integrations
				? integrations[derived.integration as keyof typeof integrations]
				: undefined;

		return {
			code: 200,
			contentType: "application/json",
			body: {
				...device,
				derived: {
					integration: {
						domain: derived.integration,
						name: integration?.title ?? derived.integration,
					},
					first_encountered: derived.firstEncounteredAt.toISOString(),
					versions: {
						software: derived.versions.software.map((item) => ({
							version: item.version,
							active: item.active,
							first_encountered: item.firstEncounteredAt.toISOString(),
						})),
						hardware: derived.versions.hardware.map((item) => ({
							version: item.version,
							first_encountered: item.firstEncounteredAt.toISOString(),
						})),
					},
					entities: derived.entities.map((item) => ({
						domain: item.domain,
						original_device_class: item.originalDeviceClass,
					})),
				},
			},
			headers: RESOURCE_HEADERS,
		} as const;
	}

	@Route(
		"get",
		"/api/unstable/index/entities/devices/{id}/traits/{trait}/value",
		{
			parameters: ParametersEntityTrait,
		},
	)
	async deviceTrait(parameters: ParametersEntityTrait) {
		return await this.entityTrait("device", parameters);
	}

	@Route("get", "/api/unstable/index/entities/brands", {
		parameters: ParametersEntities,
	})
	async brands({ query }: ParametersEntities, @RequestPath() path: string) {
		const entities = await this.entities("brand", query, path);
		if (isNone(entities)) {
			return INVALID_TRAIT_FILTER;
		}

		const { paginated, render } = entities;
		return {
			code: 200,
			contentType: "application/json",
			body: paginated.items.flatMap((id) => render.brand(id) ?? []),
			headers: { ...COLLECTION_HEADERS, ...paginated.headers },
		} as const;
	}

	@Route("get", "/api/unstable/index/entities/brands/{id}", {
		parameters: ParametersEntity,
	})
	async brand({ path: { id } }: ParametersEntity) {
		const brand = (await this.entity("brand", id)).brand(id);
		if (isNone(brand)) {
			return NOT_FOUND;
		}

		return {
			code: 200,
			contentType: "application/json",
			body: brand,
			headers: RESOURCE_HEADERS,
		} as const;
	}

	@Route(
		"get",
		"/api/unstable/index/entities/brands/{id}/traits/{trait}/value",
		{
			parameters: ParametersEntityTrait,
		},
	)
	async brandTrait(parameters: ParametersEntityTrait) {
		return await this.entityTrait("brand", parameters);
	}

	@Route("get", "/api/unstable/index/entities/categories", {
		parameters: ParametersCategories,
	})
	async categories(
		{ query }: ParametersCategories,
		@RequestPath() path: string,
	) {
		const entities = await this.entities("category", query, path);
		if (isNone(entities)) {
			return INVALID_TRAIT_FILTER;
		}

		const { paginated, render } = entities;
		return {
			code: 200,
			contentType: "application/json",
			body: paginated.items.flatMap((id) => render.category(id) ?? []),
			headers: { ...COLLECTION_HEADERS, ...paginated.headers },
		} as const;
	}

	@Route("get", "/api/unstable/index/entities/categories/{id}", {
		parameters: ParametersEntity,
	})
	async category({ path: { id } }: ParametersEntity) {
		const category = (await this.entity("category", id)).category(id);
		if (isNone(category)) {
			return NOT_FOUND;
		}

		return {
			code: 200,
			contentType: "application/json",
			body: category,
			headers: RESOURCE_HEADERS,
		} as const;
	}

	@Route(
		"get",
		"/api/unstable/index/entities/categories/{id}/traits/{trait}/value",
		{
			parameters: ParametersEntityTrait,
		},
	)
	async categoryTrait(parameters: ParametersEntityTrait) {
		return await this.entityTrait("category", parameters);
	}
}
