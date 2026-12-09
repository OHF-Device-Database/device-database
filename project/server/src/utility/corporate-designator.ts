/**
 * trailing legal forms and other generic tokens not telling vendors apart, e.g. ` Technology Co., Ltd.` of `Lumi United Technology Co., Ltd.`
 *
 * requires a leading separator, so a designator alone (e.g. `Group`) stays
 */
export const corporateDesignator =
	/,?(?:(?: +| ?& ?|, ?| \+ )(?:a\.?b|a\.?g|ap\.?s|a\/?s|b\.?v|co|company|corp|corporation|electronics|gmbh|group|inc|incorporated|kg|limited|llc|ltd|n\.?v|oy|plc|pte|s\.?a|sas|s\.?p\.?a|s\.?r\.?[lo]|systems|technolog(?:y|ies))\.?)+$/i;
