import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";

import { ModuleConfig } from "../config/config.module.ts";
import { ControllerIntrospection } from "./introspection.controller.ts";
import { InterceptorIntrospection } from "./introspection.interceptor.ts";
import { ServiceIntrospection } from "./introspection.service.ts";

@Module({
	imports: [ModuleConfig],
	controllers: [ControllerIntrospection],
	providers: [
		ServiceIntrospection,
		{ provide: APP_INTERCEPTOR, useClass: InterceptorIntrospection },
	],
	exports: [ServiceIntrospection],
})
export class ModuleIntrospection {}
