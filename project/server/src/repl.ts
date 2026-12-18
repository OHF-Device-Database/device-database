import { repl } from "@nestjs/core";

import { globals } from "./inspectable.ts";
import { ModuleApp } from "./layer/app.module.ts";

void (async () => {
	const r = await repl(ModuleApp);
	Object.assign(r.context, globals);
	r.setupHistory(".nestjs_repl_history", () => {});
})();
