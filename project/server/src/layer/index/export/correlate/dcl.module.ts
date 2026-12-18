import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../database/database.module.ts";
import { ServiceIndexExportCorrelateDcl } from "./dcl.service.ts";

@Module({
	imports: [ModuleDatabase],
	providers: [ServiceIndexExportCorrelateDcl],
	exports: [ServiceIndexExportCorrelateDcl],
})
export class ModuleIndexExportCorrelateDcl {}
