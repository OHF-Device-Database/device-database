import { type TestContext, test } from "node:test";

import { unroll } from "../../utility/iterable.ts";
import { testDatabase } from "../database/utility.ts";
import { StubIntrospection } from "../introspect/stub.ts";
import { Scheduler, SchedulerWaitLateError } from "./index.ts";

import type {
	SchedulerScheduled,
	SchedulerScheduledContext,
	SchedulerScheduledDescriptor,
} from "./base.ts";

test("plan", (t: TestContext) => {
	// unscheduled scheduled units are not included in plan unless they are a prerequisite of another scheduled unit
	t.test("unscheduled", (t: TestContext) => {
		class A implements SchedulerScheduled<typeof A> {
			static id = Symbol("A");

			static prerequisites = [];

			async run(): Promise<void> {}
		}

		class B implements SchedulerScheduled<typeof B> {
			static id = Symbol("B");
			static schedule = { minute: "30" } as const;

			static prerequisites = [A.id];

			async run(): Promise<void> {}
		}

		{
			const scheduler = new Scheduler([new A()], new StubIntrospection());

			const epoch = scheduler.next(
				Scheduler.epoch(new Date("2026-03-03T17:29:00.000Z")),
			);
			const plan = scheduler.plan(epoch);
			t.assert.ok(Scheduler.viable(plan));
			t.assert.deepStrictEqual(
				Scheduler.peek(plan).pending.map((item) => item.id),
				[],
			);
		}

		{
			const scheduler = new Scheduler(
				[new A(), new B()],
				new StubIntrospection(),
			);

			const epoch = scheduler.next(
				Scheduler.epoch(new Date("2026-03-03T17:29:00.000Z")),
			);
			t.assert.deepStrictEqual(Scheduler.peek(epoch), {
				next: new Date("2026-03-03T17:30:00.000Z"),
			});
			const plan = scheduler.plan(epoch);
			t.assert.ok(Scheduler.viable(plan));
			t.assert.deepStrictEqual(
				Scheduler.peek(plan).pending.map((item) => item.id),
				[A.id, B.id],
			);
		}
	});

	t.test("satisfiable", (t: TestContext) => {
		class A implements SchedulerScheduled<typeof A> {
			static id = Symbol("A");

			static prerequisites = [];

			async run(): Promise<void> {}
		}

		class B implements SchedulerScheduled<typeof B> {
			static id = Symbol("B");
			static schedule = { minute: "30" } as const;

			static prerequisites = [A.id];

			async run(): Promise<void> {}
		}

		class C implements SchedulerScheduled<typeof C> {
			static id = Symbol("C");
			static schedule = {} as const;

			static prerequisites = [A.id];

			async run(): Promise<void> {}
		}

		class D implements SchedulerScheduled<typeof D> {
			static id = Symbol("D");
			static schedule = { minute: "*/2" } as const;

			static prerequisites = [C.id];

			async run(): Promise<void> {}
		}

		const scheduler = new Scheduler(
			[new A(), new B(), new C(), new D()],
			new StubIntrospection(),
		);

		let epoch = scheduler.next(
			Scheduler.epoch(new Date("2026-03-03T17:29:00.000Z")),
		);
		t.assert.deepStrictEqual(Scheduler.peek(epoch), {
			next: new Date("2026-03-03T17:30:00.000Z"),
		});
		let plan = scheduler.plan(epoch);
		t.assert.ok(Scheduler.viable(plan));
		t.assert.deepStrictEqual(
			Scheduler.peek(plan).pending.map((item) => item.id),
			[A.id, C.id, B.id, D.id],
		);
		t.assert.deepStrictEqual(
			Scheduler.peek(plan).reasons,
			new Map([
				[A.id, new Set(["dependency"])],
				[B.id, new Set(["schedule"])],
				[C.id, new Set(["schedule", "dependency"])],
				[D.id, new Set(["schedule"])],
			]),
		);

		epoch = scheduler.next(epoch);
		t.assert.deepStrictEqual(Scheduler.peek(epoch), {
			next: new Date("2026-03-03T17:31:00.000Z"),
		});
		plan = scheduler.plan(epoch);
		t.assert.ok(Scheduler.viable(plan));
		t.assert.deepStrictEqual(
			Scheduler.peek(plan).pending.map((item) => item.id),
			[A.id, C.id],
		);
		t.assert.deepStrictEqual(
			Scheduler.peek(plan).reasons,
			new Map([
				[A.id, new Set(["dependency"])],
				[C.id, new Set(["schedule"])],
			]),
		);

		epoch = scheduler.next(epoch);
		t.assert.deepStrictEqual(Scheduler.peek(epoch), {
			next: new Date("2026-03-03T17:32:00.000Z"),
		});
		plan = scheduler.plan(epoch);
		t.assert.ok(Scheduler.viable(plan));
		t.assert.deepStrictEqual(
			Scheduler.peek(plan).pending.map((item) => item.id),
			[A.id, C.id, D.id],
		);
		t.assert.deepStrictEqual(
			Scheduler.peek(plan).reasons,
			new Map([
				[A.id, new Set(["dependency"])],
				[C.id, new Set(["schedule", "dependency"])],
				[D.id, new Set(["schedule"])],
			]),
		);

		epoch = scheduler.next(epoch);
		t.assert.deepStrictEqual(Scheduler.peek(epoch), {
			next: new Date("2026-03-03T17:33:00.000Z"),
		});
		plan = scheduler.plan(epoch);
		t.assert.ok(Scheduler.viable(plan));
		t.assert.deepStrictEqual(
			Scheduler.peek(plan).pending.map((item) => item.id),
			[A.id, C.id],
		);
		t.assert.deepStrictEqual(
			Scheduler.peek(plan).reasons,
			new Map([
				[A.id, new Set(["dependency"])],
				[C.id, new Set(["schedule"])],
			]),
		);
	});

	test("wait", async (t: TestContext) => {
		t.test("not late", async (t: TestContext) => {
			t.mock.timers.enable({
				apis: ["setTimeout", "Date"],
				now: new Date("2026-03-03T17:29:00.000Z"),
			});

			class A implements SchedulerScheduled<typeof A> {
				static id = Symbol("A");
				static schedule = {} as const;

				static prerequisites = [];

				async run(): Promise<void> {}
			}

			const scheduler = new Scheduler([new A()], new StubIntrospection());

			const waiting = scheduler.wait(Scheduler.epoch(), { late: "throw" });
			t.mock.timers.tick(60_000);
			t.assert.deepStrictEqual(
				await Promise.race([waiting, "sentinel"]),
				"sentinel",
			);

			const raced = await Promise.race([waiting, "sentinel"] as const);
			t.assert.ok(raced !== "sentinel");
			t.assert.deepStrictEqual(Scheduler.peek(raced), {
				next: new Date("2026-03-03T17:30:00.000Z"),
			});
		});

		t.test("late", async (t: TestContext) => {
			t.mock.timers.enable({
				apis: ["setTimeout", "Date"],
				now: new Date("2026-03-03T17:29:00.000Z"),
			});

			class A implements SchedulerScheduled<typeof A> {
				static id = Symbol("A");
				static schedule = {} as const;

				static prerequisites = [];

				async run(): Promise<void> {}
			}

			const scheduler = new Scheduler([new A()], new StubIntrospection());

			const epoch = Scheduler.epoch();
			t.mock.timers.tick(60_000);
			await t.assert.rejects(
				scheduler.wait(epoch, { late: "throw" }),
				SchedulerWaitLateError,
			);
		});
	});

	t.test("missing prerequisite", (t: TestContext) => {
		class A implements SchedulerScheduled<typeof A> {
			static id = Symbol("A");
			static schedule = {} as const;

			static prerequisites = [];

			async run(): Promise<void> {}
		}

		class B implements SchedulerScheduled<typeof B> {
			static id = Symbol("B");
			static schedule = {} as const;

			static prerequisites = [A.id];

			async run(): Promise<void> {}
		}

		const scheduler = new Scheduler([new B()], new StubIntrospection());

		const epoch = Scheduler.epoch();
		const next = scheduler.next(epoch);
		const plan = scheduler.plan(next);

		t.assert.ok("kind" in plan && plan.kind === "missing-prerequisite");
	});

	t.test("circular prerequisites", (t: TestContext) => {
		const bId = Symbol("B");

		class A implements SchedulerScheduled<typeof A> {
			static id = Symbol("A");
			static schedule = {} as const;

			static prerequisites = [bId];

			async run(): Promise<void> {}
		}

		class B implements SchedulerScheduled<typeof B> {
			static id = bId;
			static schedule = {} as const;

			static prerequisites = [A.id];

			async run(): Promise<void> {}
		}

		const scheduler = new Scheduler(
			[new A(), new B()],
			new StubIntrospection(),
		);

		const epoch = Scheduler.epoch();
		const next = scheduler.next(epoch);
		const plan = scheduler.plan(next);
		t.assert.ok("kind" in plan && plan.kind === "circular-prerequisites");
	});
});

test("act", async (t: TestContext) => {
	await using db = await testDatabase(undefined, false);
	db.raw.exec(
		"create table a (value text primary key not null) strict, without rowid",
	);
	db.raw.exec(
		"create table b (value text primary key not null) strict, without rowid",
	);

	const runA = t.mock.fn<() => Promise<void>>(async () => {
		await db.begin("w", async (t) => {
			await t.run({
				database: undefined,
				name: "InsertA",
				query: "insert into a values ('foo')",
				connectionMode: "w",
				parameters: [],
				rowMode: "tuple",
				resultMode: "none",
				integerMode: "number",
			});
		});
	});
	class A implements SchedulerScheduled<typeof A> {
		static id = Symbol("A");
		static schedule = {} as const;

		static prerequisites = [];

		run = runA;
	}

	const runB = t.mock.fn<() => Promise<void>>(async () => {
		await db.begin("w", async (t) => {
			await t.run({
				database: undefined,
				name: "InsertB",
				query: "insert into b select value from a",
				connectionMode: "w",
				parameters: [],
				rowMode: "tuple",
				resultMode: "none",
				integerMode: "number",
			});
		});
	});
	class B implements SchedulerScheduled<typeof B> {
		static id = Symbol("B");
		static schedule = {} as const;

		static prerequisites = [A.id];

		run = runB;
	}

	const scheduler = new Scheduler([new A(), new B()], new StubIntrospection());

	const next = scheduler.next(Scheduler.epoch());
	const plan = scheduler.plan(next);
	t.assert.ok(Scheduler.viable(plan));

	t.assert.partialDeepStrictEqual(await unroll(scheduler.act(plan)), [
		{ id: A.id },
		{ id: B.id },
	]);

	t.assert.deepStrictEqual(runA.mock.callCount(), 1);
	t.assert.deepStrictEqual(runB.mock.callCount(), 1);

	t.assert.deepStrictEqual(
		[...db.raw.query("select value from b", { returnArray: true }, {})],
		[["foo"]],
	);
});

test("context", async (t: TestContext) => {
	// scheduled units consume what their prerequisites provided
	await t.test("provided", async (t: TestContext) => {
		const seen: unknown[] = [];

		class ProviderA implements SchedulerScheduled<typeof ProviderA, A> {
			static readonly id = Symbol("A");
			static readonly schedule = {} as const;

			static readonly prerequisites = [];

			async run(): Promise<number> {
				return 42;
			}
		}
		type A = SchedulerScheduledDescriptor<typeof ProviderA.id, number>;

		class ConsumerB implements SchedulerScheduled<typeof ConsumerB, B, [A]> {
			static readonly id = Symbol("B");
			static readonly schedule = {} as const;

			static readonly prerequisites = [ProviderA.id] as const;

			run(context: SchedulerScheduledContext<[A]>) {
				seen.push(context[ProviderA.id]);
			}
		}
		type B = SchedulerScheduledDescriptor<typeof ConsumerB.id>;

		const scheduler = new Scheduler(
			[new ProviderA(), new ConsumerB()],
			new StubIntrospection(),
		);

		const plan = scheduler.plan(scheduler.next(Scheduler.epoch()));
		t.assert.ok(Scheduler.viable(plan));

		t.assert.partialDeepStrictEqual(await unroll(scheduler.act(plan)), [
			{ kind: "pending", id: ProviderA.id },
			{ kind: "success", id: ProviderA.id },
			{ kind: "pending", id: ConsumerB.id },
			{ kind: "success", id: ConsumerB.id },
		]);

		t.assert.deepStrictEqual(seen, [42]);
	});

	// dependents of a scheduled unit that errors are skipped, independent ones still run
	await t.test("errored", async (t: TestContext) => {
		const runB = t.mock.fn(() => "");
		const runC = t.mock.fn(() => {});
		const runD = t.mock.fn(() => {});

		class FaultyA implements SchedulerScheduled<typeof FaultyA, A> {
			static readonly id = Symbol("A");
			static readonly schedule = {} as const;

			static readonly prerequisites = [];

			async run(): Promise<number> {
				throw new Error("boom");
			}
		}
		type A = SchedulerScheduledDescriptor<typeof FaultyA.id, number>;

		class ConsumerB implements SchedulerScheduled<typeof ConsumerB, B, [A]> {
			static readonly id = Symbol("B");
			static readonly schedule = {} as const;

			static readonly prerequisites = [FaultyA.id] as const;

			run = runB;
		}
		type B = SchedulerScheduledDescriptor<typeof ConsumerB.id, string>;

		class ConsumerC implements SchedulerScheduled<typeof ConsumerC, C, [B]> {
			static readonly id = Symbol("C");
			static readonly schedule = {} as const;

			static readonly prerequisites = [ConsumerB.id] as const;

			run = runC;
		}
		type C = SchedulerScheduledDescriptor<typeof ConsumerC.id>;

		class IndependentD implements SchedulerScheduled<typeof IndependentD, D> {
			static readonly id = Symbol("D");
			static readonly schedule = {} as const;

			static readonly prerequisites = [];

			run = runD;
		}
		type D = SchedulerScheduledDescriptor<typeof IndependentD.id>;

		const scheduler = new Scheduler(
			[new FaultyA(), new ConsumerB(), new ConsumerC(), new IndependentD()],
			new StubIntrospection(),
		);

		const plan = scheduler.plan(scheduler.next(Scheduler.epoch()));
		t.assert.ok(Scheduler.viable(plan));

		const statuses = (await unroll(scheduler.act(plan))).filter(
			(status) => status.kind !== "pending",
		);
		t.assert.deepStrictEqual(
			new Map(
				statuses.map((status) => [
					status.id,
					status.kind === "unmet-dependency"
						? [status.kind, status.prerequisite]
						: [status.kind],
				]),
			),
			new Map([
				[FaultyA.id, ["error"]],
				[ConsumerB.id, ["unmet-dependency", FaultyA.id]],
				[ConsumerC.id, ["unmet-dependency", ConsumerB.id]],
				[IndependentD.id, ["success"]],
			]),
		);

		t.assert.deepStrictEqual(runB.mock.callCount(), 0);
		t.assert.deepStrictEqual(runC.mock.callCount(), 0);
		t.assert.deepStrictEqual(runD.mock.callCount(), 1);
	});
});
