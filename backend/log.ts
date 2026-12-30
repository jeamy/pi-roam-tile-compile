// What only the run's log tells of the colour calibration.

import { fieldsAt, numberOf, phaseOf } from "./parse.ts";

/** The colour calibration's remaining error and the stars it used, from the last PCC that ended well. */
export function pccOf(events: readonly unknown[]): { residual: number | null; stars: number | null } {
	const ended = events
		.map((item) => fieldsAt(item))
		.findLast((event) => event.type === "phase_end" && phaseOf(event) === "PCC");
	return ended?.status === "ok"
		? { residual: numberOf(ended.residual_rms), stars: numberOf(ended.stars_used) }
		: { residual: null, stars: null };
}
