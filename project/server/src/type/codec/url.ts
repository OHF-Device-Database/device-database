import { Schema } from "effect";

/** `regex` of url trait definitions, anchored by consumers */
export const URL_PATTERN =
	"https?://[A-Za-z0-9\\-]+(\\.[A-Za-z0-9\\-]+)+(:[0-9]+)?([\\/?#]\\S*)?";

/** `http(s)` url as url traits accept it */
export const Url = Schema.String.pipe(
	Schema.pattern(new RegExp(`^(?:${URL_PATTERN})$`, "u")),
	Schema.brand("Url"),
);
export type Url = typeof Url.Type;
