import { Module } from "@nestjs/common";

import { ModuleConfig } from "../config/config.module.ts";
import { ServiceIngress } from "./ingress.service.ts";

@Module({
	imports: [ModuleConfig],
	providers: [ServiceIngress],
	exports: [ServiceIngress],
})
export class ModuleIngress {}
