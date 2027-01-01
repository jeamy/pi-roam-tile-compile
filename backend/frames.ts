// A run's frames one by one: what was measured of each, and whether and why it was left out of the picture.
//
// A frame counts as used when the sampling plan calls it valid. That the registration rejected it is no reason to leave it
// out: the runner then predicts its position from the other frames, and leaves it out only when its stars are off that
// position by more than the config's limit, or can't be measured.

import { atCeiling, FWHM_UNSURE, LIMITS } from "../checks.ts";
import type { FrameGroup, FrameStats, FrameValues } from "../contract.ts";
import { createHash } from "../shell/runtime.ts";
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

/** The runner's files that tell of single frames. */
type FrameFiles = {
	readonly metrics?: unknown;
	readonly registration?: unknown;
	readonly sampling?: unknown;
	/** The weights the picture is made with. */
	readonly weights?: unknown;
};

/** Joins the files by the frame's place in them, the weights by its id; undefined while none tells of a frame. */
export function framesOf(files: FrameFiles): Frames | undefined {
	const metrics = listOf(fieldsAt(files.metrics).metrics).map((one) => fieldsAt(one));
	const sampling = listOf(fieldsAt(files.sampling).frames).map((one) => fieldsAt(one));
	const cc = listOf(fieldsAt(files.registration).cc);
	const total = sampling.length || metrics.length || cc.length;
	if (total === 0) return undefined;
	const { groups, group } = grouped(sampling, rejectedIn(files.registration));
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
		weight: weightsOf(files.weights, sampling, total),
	};
	const key = createHash("sha256").update(JSON.stringify(columns)).digest("hex").slice(0, 24);
	const values = { key, ...columns };
	return { stats: sampling.length === 0 ? null : statsOf(values), values };
}

/**
 * Each frame's `g_eff`: the factor its pixels go into the picture with. The `global_weight` beside the metrics is none
 * in its place: the runner only chooses its reference frames by it.
 */
function weightsOf(file: unknown, sampling: readonly Fields[], total: number): (number | null)[] {
	const plan = listOf(fieldsAt(file, "quality_plan").frames).map((one) => fieldsAt(one));
	const byId = new Map(plan.map((one) => [textOf(one.frame_id, 300), numberOf(one.g_eff)]));
	if (sampling.length === 0) return new Array<null>(total).fill(null);
	return sampling.map((frame) => {
		const id = textOf(frame.frame_id, 300);
		return rounded(id === "" ? null : (byId.get(id) ?? null));
	});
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

/** What became of a frame, by the sampling plan alone. */
function codeOf(frame: Fields): string {
	const predicted = frame.model_predicted === true;
	if (frame.valid === true) return predicted ? "usedPredicted" : "used";
	if (predicted) return frame.residual_applicable === true ? "residualAbove" : "unconfirmed";
	return "noTransform";
}

function grouped(sampling: readonly Fields[], reasons: ReadonlyMap<number, string>) {
	const groups: FrameGroup[] = [];
	const group = sampling.map((frame, at) => {
		const code = codeOf(frame);
		const rejected = reasons.get(at) ?? "";
		const found = groups.findIndex((one) => one.code === code && one.rejected === rejected);
		if (found === -1) {
			return groups.push({ code, rejected, used: frame.valid === true, count: 1, first: at + 1, last: at + 1 }) - 1;
		}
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
	const widths = split(fwhm);
	// A median at the ceiling of what can be measured is no width to compare with.
	// Nor has a frame at that ceiling a width: the limit is never above it.
	const limit =
		widths.used === null || atCeiling(widths.used) ? null : Math.min(widths.used * LIMITS.blurredTimes, FWHM_UNSURE);
	const blurred = used.flatMap((is, at) => (is && limit !== null && (fwhm[at] ?? 0) > limit ? [at] : []));
	const weights = used.flatMap((is, at) => (is ? [weight[at] ?? null] : []));
	const sum = (list: readonly (number | null)[]) => list.reduce<number>((all, one) => all + (one ?? 0), 0);
	const whole = weights.includes(null) ? 0 : sum(weights);
	return {
		used: count,
		total: used.length,
		groups,
		fwhm: widths,
		background: split(background),
		blurred:
			limit === null
				? null
				: {
						limit,
						frames: blurred.length,
						share: whole > 0 ? sum(blurred.map((at) => weight[at] ?? null)) / whole : null,
					},
	};
}

export function median(values: readonly (number | null)[]): number | null {
	const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
	const middle = sorted.length >> 1;
	if (sorted.length === 0) return null;
	return rounded(sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2);
}
