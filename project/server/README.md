# server

## decisions

### libraries

- data validation: [`effect` schema](https://effect.website/docs/schema/introduction/)

  spiritual successor to [`io-ts`](https://gcanti.github.io/io-ts/). like [`io-ts`](https://gcanti.github.io/io-ts/) before it, [`effect`](https://effect.website/)'s schema seperates validation from decoding. it exposes [type guards](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#using-type-predicates), which are cheap to run in hot loops. none of the examined alternatives ([Zod](https://zod.dev/), [ArkType](https://arktype.io/)) support these

- web framework: [`nest`](https://nestjs.com/) on [`express`](https://expressjs.com/) (`@nestjs/platform-express`)

  replaced [`hono`](https://hono.dev). entrypoint is `src/entrypoint-nest.ts`, root module `src/layer/app.module.ts`, repl through `make repl`

  routes are declared through `@Route` (`src/layer/route.ts`), which type-checks handlers against openapi `paths` (`src/schema.ts`). request / response codecs are [`effect`](https://effect.website/) schemas applied by interceptors, not nest pipes or `class-validator`

- testing: node.js's built-in test runner

  `tap` was used previously, but was replaced because the built-in alternative is good enough

- dependency injection: nest's container

  `src/layer` wraps framework-agnostic classes from `src/service` as nest providers. legacy decorators (`experimentalDecorators`) and `reflect-metadata` are required by nest. dependencies are declared through explicit `@Inject(...)`, as [`esbuild`](https://esbuild.github.io/) doesn't emit decorator metadata

- building: [`esbuild`](https://esbuild.github.io/)

  nest's cli (`nest-cli.json`) is only used for generating code, not for building
