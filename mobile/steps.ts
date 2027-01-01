// Where each view belongs on a phone: five groups in the bar at the bottom, the steps of one as tabs above it.
import type { TileName } from "../contract.ts";
import type { Shown } from "../table-route.ts";

export const GROUPS = {
	prepare: ["lights", "calibration", "parameters"],
	run: ["monitor", "protocol", "runs"],
	result: ["statistics", "editor", "tools"],
	ai: ["ai"],
} as const satisfies Readonly<Record<string, readonly TileName[]>>;
export type Group = keyof typeof GROUPS;
// Cast: the names of `GROUPS`.
export const GROUP_NAMES = Object.keys(GROUPS) as readonly Group[];

export const stepsOf = (group: Group): readonly TileName[] => GROUPS[group];

/** The group `shown` is of; what is no tile's belongs to the run it is of. Undefined for the overview. */
export function groupOf(shown: Shown): Group | undefined {
	if (shown === "table") return undefined;
	return GROUP_NAMES.find((group) => stepsOf(group).some((step) => step === shown)) ?? "run";
}

/** The step a press on `group` opens: the one used last, as `last` has it, if it is one of the group's. */
export const stepIn = (group: Group, last: Readonly<Record<string, string>>): TileName =>
	stepsOf(group).find((step) => step === last[group]) ?? stepsOf(group)[0]!;
