import { Module } from "@nestjs/common";

import { ModuleDatabase } from "../../../database/database.module";
import { ServiceIndexExportCorrelateDcl } from "./dcl.service";

@Module({
	imports: [ModuleDatabase],
	providers: [ServiceIndexExportCorrelateDcl],
	exports: [ServiceIndexExportCorrelateDcl],
})
export class ModuleIndexExportCorrelateDcl {}
