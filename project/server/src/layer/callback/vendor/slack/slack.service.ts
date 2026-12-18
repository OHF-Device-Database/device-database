import { Injectable } from "@nestjs/common";

import { CallbackVendorSlack } from "../../../../service/callback/vendor/slack/index.ts";

@Injectable()
export class ServiceCallbackVendorSlack extends CallbackVendorSlack {}
