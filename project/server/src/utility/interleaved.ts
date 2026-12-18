import race from "./race-as-promised.js";

/** values of `iterables` as they are produced, each source is only pulled from again once its last value was consumed */
export async function* interleaved<I extends AsyncIterable<unknown>>(
	iterables: Iterable<I>,
): AsyncIterable<I extends AsyncIterable<infer T> ? T : never> {
	type T = I extends AsyncIterable<infer T> ? T : never;

	const iterators = [...iterables].map(
		(iterable) => iterable[Symbol.asyncIterator]() as AsyncIterator<T>,
	);
	const active = new Set(iterators.keys());

	const pending = new Map<number, Promise<[IteratorResult<T>, number]>>();
	const pull = (idx: number) =>
		pending.set(
			idx,
			iterators[idx].next().then((result) => [result, idx] as const),
		);

	for (const idx of active) {
		pull(idx);
	}

	try {
		while (pending.size > 0) {
			const contenders = [...pending.values()];
			const [result, idx] = await (contenders.length > 1
				? race(contenders)
				: contenders[0]);

			pending.delete(idx);
			if (result.done === true) {
				active.delete(idx);
				continue;
			}

			yield result.value;
			pull(idx);
		}
	} finally {
		// consumer stopped early, or a source threw
		await Promise.allSettled(
			[...active].map((idx) => iterators[idx].return?.()),
		);
	}
}
