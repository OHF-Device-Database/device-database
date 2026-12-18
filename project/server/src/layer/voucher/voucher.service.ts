import { Inject, Injectable } from "@nestjs/common";
import type { PickDeep } from "type-fest";

import { Voucher } from "../../service/voucher/index.ts";
import { Config } from "../config/config.module.ts";

@Injectable()
export class ServiceVoucher extends Voucher {
	constructor(@Inject(Config) config: PickDeep<Config, "signing.voucher">) {
		super(config.signing.voucher);
	}
}
