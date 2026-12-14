const queues = new WeakMap<object, Promise<unknown>>();

/**
 * runs `fn` once everything previously run for `key` settled, in call order
 *
 * a failure doesn't hold up what's queued behind it
 */
export const exclusively = <T>(
	key: object,
	fn: () => Promise<T>,
): Promise<T> => {
	const run = (queues.get(key) ?? Promise.resolve()).then(fn);
	queues.set(
		key,
		run.catch(() => undefined),
	);
	return run;
};
