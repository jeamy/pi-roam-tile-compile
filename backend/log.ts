// What only the run's log tells of the colour calibration.

import { fieldsAt, numberOf, phaseOf } from "./parse.ts";

type Pcc = { readonly residual: number | null; readonly stars: number | null; readonly matched: number | null };

/** The colour calibration's remaining error, the stars it used and found, from the last PCC if that ended well. */
export function pccOf(events: readonly unknown[]): Pcc {
	const ended = events
		.map((item) => fieldsAt(item))
		.findLast((event) => event.type === "phase_end" && phaseOf(event) === "PCC");
	if (ended?.status !== "ok") return { residual: null, stars: null, matched: null };
	return {
		residual: numberOf(ended.residual_rms),
		stars: numberOf(ended.stars_used),
		matched: numberOf(ended.stars_matched),
	};
}
