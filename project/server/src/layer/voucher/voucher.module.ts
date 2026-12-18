import { Module } from "@nestjs/common";

import { ModuleConfig } from "../config/config.module.ts";
import { ServiceVoucher } from "./voucher.service.ts";

@Module({
	imports: [ModuleConfig],
	providers: [ServiceVoucher],
	exports: [ServiceVoucher],
})
export class ModuleVoucher {}
