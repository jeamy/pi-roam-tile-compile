// A run's frames one by one: what was measured of each, and whether and why it was left out of the picture.
//
// A frame counts as used when the sampling plan calls it valid. A frame the registration rejected can still be used:
// the runner then predicts its position from its neighbours, and leaves it out only when the stars don't confirm that.

import { createHash } from "node:crypto";
import { LIMITS } from "../checks.ts";
import type { FrameGroup, FrameStats, FrameValues } from "../contract.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, positiveOf, textOf } from "./parse.ts";

export type Frames = { readonly stats: FrameStats | null; readonly values: FrameValues };

export const NO_FRAMES: FrameValues = {
	key: "",
	groups: [],
	group: [],
	fwhm: [],
	background: [],
	stars: [],
	correlation: [],
	weight: [],
};

/** Joins the three files by the frame's place in them; undefined as long as none of them tells of a frame. */
export function framesOf(metricsFile: unknown, registrationFile: unknown, samplingFile: unknown): Frames | undefined {
	const metrics = listOf(fieldsAt(metricsFile).metrics).map((one) => fieldsAt(one));
	const sampling = listOf(fieldsAt(samplingFile).frames).map((one) => fieldsAt(one));
	const cc = listOf(fieldsAt(registrationFile).cc);
	const total = sampling.length || metrics.length || cc.length;
	if (total === 0) return undefined;
	const { groups, group } = grouped(sampling, rejectedIn(registrationFile));
	// Files of different lengths are of different runs over the lights: their frames can't be told to be the same.
	const measured = <T>(list: readonly T[], value: (one: T) => number | null) =>
		list.length === total ? list.map((one) => rounded(value(one))) : new Array<null>(total).fill(null);
	const columns = {
		groups,
		group,
		fwhm: measured(metrics, ({ fwhm }) => positiveOf(fwhm)),
		background: measured(metrics, ({ background }) => numberOf(background)),
		// The runner looks for stars in every frame: here 0 says that it found none.
		stars: measured(metrics, ({ star_count }) => numberOf(star_count)),
		// The runner writes 0 for a frame it could not register.
		correlation: measured(cc, positiveOf),
		weight: measured(metrics, ({ global_weight }) => numberOf(global_weight)),
	};
	const key = createHash("sha256").update(JSON.stringify(columns)).digest("hex").slice(0, 24);
	const values = { key, ...columns };
	return { stats: sampling.length === 0 ? null : statsOf(values), values };
}

const rounded = (value: number | null) => (value === null ? null : Number(value.toPrecision(5)));

/** The registration's reasons by the frame's place, joined by `+`. */
function rejectedIn(registration: unknown): Map<number, string> {
	const rejected = listOf(fieldsAt(registration, "extra", "diag").reg_rejected_frames).filter(isFields);
	return new Map(
		rejected.flatMap((one): [number, string][] => {
			const at = numberOf(one.frame_index);
			const reasons = listOf(one.reasons)
				.map((reason) => textOf(reason, 80))
				.filter(Boolean);
			return at === null || reasons.length === 0 ? [] : [[at, reasons.join("+")]];
		}),
	);
}

/** What became of a frame: the registration's reason, or what the sampling plan says of its position. */
function codeOf(frame: Fields, rejected: string | undefined): string {
	const predicted = frame.model_predicted === true;
	if (frame.valid === true) return predicted ? "usedPredicted" : "used";
	if (rejected !== undefined) return rejected;
	// Left out though it has a predicted position: its stars were off by more than the limit, or could not be measured.
	if (predicted) return frame.residual_applicable === true ? "residualAbove" : "unconfirmed";
	return "noTransform";
}

function grouped(sampling: readonly Fields[], rejected: ReadonlyMap<number, string>) {
	const groups: FrameGroup[] = [];
	const group = sampling.map((frame, at) => {
		const code = codeOf(frame, rejected.get(at));
		const found = groups.findIndex((one) => one.code === code);
		if (found === -1)
			return groups.push({ code, used: frame.valid === true, count: 1, first: at + 1, last: at + 1 }) - 1;
		const { count, ...one } = groups[found]!;
		groups[found] = { ...one, count: count + 1, last: at + 1 };
		return found;
	});
	return { groups, group };
}

function statsOf({ groups, group, fwhm, background, weight }: FrameValues): FrameStats {
	const used = group.map((of) => groups[of]!.used);
	const split = (values: readonly (number | null)[]) => ({
		used: median(values.filter((_, at) => used[at])),
		lost: median(values.filter((_, at) => !used[at])),
	});
	const count = used.filter(Boolean).length;
	const known = fwhm.some((value) => value !== null);
	const blurred = used.flatMap((is, at) => (is && (fwhm[at] ?? 0) > LIMITS.blurredPx ? [at] : []));
	const weights = used.flatMap((is, at) => (is ? [weight[at] ?? null] : []));
	const sum = (list: readonly (number | null)[]) => list.reduce<number>((all, one) => all + (one ?? 0), 0);
	const whole = weights.includes(null) ? 0 : sum(weights);
	return {
		used: count,
		total: used.length,
		groups,
		fwhm: split(fwhm),
		background: split(background),
		blurred: known
			? { frames: blurred.length, share: whole > 0 ? sum(blurred.map((at) => weight[at] ?? null)) / whole : null }
			: null,
	};
}

export function median(values: readonly (number | null)[]): number | null {
	const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
	const middle = sorted.length >> 1;
	if (sorted.length === 0) return null;
	return rounded(sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2);
}
