import type { SchedulerScheduledInstance } from "../../service/scheduler/base.ts";

export const SchedulerScheduled = Symbol("SchedulerScheduled");
export type SchedulerScheduled = readonly SchedulerScheduledInstance[];
