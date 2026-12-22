import "reflect-metadata";

import type { IncomingMessage, ServerResponse } from "node:http";
import { open } from "node:inspector";

import { NestFactory } from "@nestjs/core";
import { assignToObject } from "@nestjs/core/repl/assign-to-object.util.js";
import { ReplContext } from "@nestjs/core/repl/repl-context.js";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { globals } from "./inspectable.ts";
import { ModuleApp } from "./layer/app.module.ts";
import {
	isJsonContentType,
	isJsoncContentType,
	REQUEST_BODY_LIMIT,
	streamedRouteMatcher,
	streamedRoutes,
} from "./layer/body.ts";
import { Config } from "./layer/config/config.module.ts";
import { AdapterLogger } from "./layer/logging.ts";
import { logger } from "./logger.ts";

void (async () => {
	const app = await NestFactory.create<NestExpressApplication>(ModuleApp, {
		logger: new AdapterLogger(),
		rawBody: true,
		// registered below, so that `@StreamedBody` routes can opt out of parsing
		bodyParser: false,
	});

	const config: Config = await app.resolve(Config);

	logger.level = config.logLevel;

	if (config.inspect) {
		open();
	}

	// for node inspection protocol, same scope as nest's repl
	assignToObject(globalThis, new ReplContext(app).globalScope);
	Object.assign(globalThis, globals);

	// bodies the parser is kept away from are capped by `InterceptorRouteBody` instead
	const streamed = streamedRouteMatcher(streamedRoutes(app));
	// overriding `type` replaces the parser's own matching, so the urlencoded
	// route has to be kept out of it → matched by media type, parameters aside
	app.useBodyParser("json", {
		limit: REQUEST_BODY_LIMIT,
		type: (request: IncomingMessage) =>
			!streamed(request) && isJsonContentType(request.headers["content-type"]),
	});
	// held as text, parsed by `InterceptorRouteRequest`
	app.useBodyParser("text", {
		limit: REQUEST_BODY_LIMIT,
		type: (request: IncomingMessage) =>
			!streamed(request) && isJsoncContentType(request.headers["content-type"]),
	});
	app.useBodyParser("urlencoded", {
		extended: true,
		limit: REQUEST_BODY_LIMIT,
	});

	// adapters may advertise themselves (e.g. express sends `x-powered-by`)
	// → platform-neutral way of stripping header
	app.use((_: unknown, response: ServerResponse, next: () => void) => {
		response.removeHeader("x-powered-by");
		next();
	});
	app.enableShutdownHooks();
	await app.listen(config.port, config.host);
})();
