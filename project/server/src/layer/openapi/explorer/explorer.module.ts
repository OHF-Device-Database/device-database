import { Module } from "@nestjs/common";

import { ControllerOpenapiExplorer } from "./explorer.controller.ts";
import { ServiceOpenapiExplorer } from "./explorer.service.ts";

@Module({
	controllers: [ControllerOpenapiExplorer],
	providers: [ServiceOpenapiExplorer],
})
export class ModuleOpenapiExplorer {}
