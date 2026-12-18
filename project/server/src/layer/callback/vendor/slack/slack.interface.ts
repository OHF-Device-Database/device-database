import type { ICallbackVendorSlack } from "../../../../service/callback/vendor/slack/index.ts";

export const CallbackVendorSlack = Symbol("CallbackVendorSlack");
export type CallbackVendorSlack = ICallbackVendorSlack;
