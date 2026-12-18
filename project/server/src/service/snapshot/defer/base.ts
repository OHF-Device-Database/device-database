import type { Uuid } from "../../../type/codec/uuid.ts";
import type { Maybe } from "../../../type/maybe.ts";
import type { SnapshotHash, SnapshotVoucher } from "../index.ts";
import type {
	SnapshotRequestTransform,
	SnapshotRequestTransformOut,
} from "../stream.ts";

/** body of a deferred snapshot
 *
 * must be disposed, whether iterated or not, to release the handle backing it */
export type SnapshotDeferTargetDeferredSnapshot =
	AsyncIterable<SnapshotRequestTransformOut> & AsyncDisposable;

/** metadata of a deferred snapshot, obtainable without touching its body */
export type SnapshotDeferTargetDeferred = {
	voucher: SnapshotVoucher;
	hassVersion: string;
	hash: SnapshotHash;
	createdAt: Date;
	/** the result must be disposed, see {@link SnapshotDeferTargetDeferredSnapshot} */
	open(): Promise<SnapshotDeferTargetDeferredSnapshot>;
};

export type ISnapshotDeferTarget = {
	put(
		voucher: SnapshotVoucher,
		hassVersion: string,
		snapshot: SnapshotRequestTransform,
	): Promise<void>;
	deferred(): Promise<Maybe<SnapshotDeferTargetDeferred>>;
	/** should be called after successful ingestion */
	complete(id: Uuid): Promise<void>;
	/** should be called after ingestion error */
	archive(id: Uuid): Promise<void>;
	pending(): Promise<number>;
	archived(): Promise<number>;
};
