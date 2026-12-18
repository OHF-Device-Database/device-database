import type { IDispatchReporter } from "./base.ts";

type BoundPromise = () => Promise<unknown>;

export type IDispatch = {
	now(bound: BoundPromise): void;
};

export const coerceError = (error: unknown): Error => {
	if (error instanceof Error) {
		return error;
	}
	return new Error(String(error));
};

export class Dispatch implements IDispatch {
	constructor(private reporter: IDispatchReporter) {}

	now(bound: BoundPromise): void {
		bound().catch((e) => this.reporter.error(coerceError(e)));
	}
}
