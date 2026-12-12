/**
 * the value all values are structurally equal to (object key order matters)
 *
 * `undefined` when they disagree or there are none
 */
export const agreed = <T>(values: readonly T[]): T | undefined => {
	const distinct = new Set(values.map((value) => JSON.stringify(value)));
	return distinct.size === 1 ? values[0] : undefined;
};
