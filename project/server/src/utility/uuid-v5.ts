import { createHash } from "node:crypto";

/** name-based uuid (rfc 9562, version 5) */
export const uuidV5 = (namespace: Buffer, name: string): string => {
	const hash = createHash("sha1").update(namespace).update(name).digest();
	// version
	hash[6] = (hash[6] & 0x0f) | 0x50;
	// variant
	hash[8] = (hash[8] & 0x3f) | 0x80;

	const hex = hash.toString("hex");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};
