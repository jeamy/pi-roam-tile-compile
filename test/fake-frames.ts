// Made-up measures of a night of any length: what the runner's files tell of each frame. The invented night is steady,
// but for one stretch in it that was partly left out.

export type Night = {
	readonly frames: number;
	/** Why the frame at this place (from 0) was left out; undefined for one that was used. */
	readonly lost?: (at: number) => "rejected" | "disconnected" | "unmeasured" | "above" | undefined;
	/** Frames the registration rejected that were used with a predicted position. */
	readonly predicted?: (at: number) => boolean;
	/** FWHM in px, 0 for none. */
	readonly fwhm?: (at: number) => number;
	/** `g_eff`; the made-up `global_weight` is another figure on purpose. */
	readonly weight?: (at: number) => number;
};

/** The files of `night` by their path. */
export function framesFiles(night: Night): Record<string, unknown> {
	const { frames, lost = () => undefined, predicted = () => false } = night;
	const { fwhm = (at) => (lost(at) === undefined ? 4 + (at % 3) / 10 : 9), weight = () => 1 } = night;
	const list = Array.from({ length: frames }, (_, at) => at);
	const rejected = list.flatMap((at) => {
		const why = lost(at);
		if (why === "disconnected") return [{ frame_index: at, reasons: ["disconnected_temporal_component"] }];
		return why === "rejected" || predicted(at) ? [{ frame_index: at, reasons: ["low_cc"] }] : [];
	});
	return {
		"artifacts/global_metrics.json": {
			metrics: list.map((at) => ({
				fwhm: fwhm(at),
				background: lost(at) === undefined ? 2 : 7,
				star_count: lost(at) === undefined ? 40 + (at % 5) : 3,
				global_weight: 50 + at,
			})),
		},
		"artifacts/global_registration.json": {
			num_frames: frames,
			ref_frame: Math.floor(frames / 2),
			cc: list.map((at) => (lost(at) === undefined ? 0.7 : 0.1)),
			extra: { diag: { reg_rejected_frames: rejected } },
		},
		"artifacts/registration_sampling.json": {
			frames: list.map((at) => ({
				frame_id: `made-up:${at}`,
				source_index: at,
				valid: lost(at) === undefined,
				model_predicted: lost(at) !== undefined || predicted(at),
				residual_applicable: lost(at) === undefined || lost(at) === "above",
			})),
		},
		"artifacts/source_quality_plan.json": {
			// By the frame's id, not by its place.
			quality_plan: { frames: list.map((at) => ({ frame_id: `made-up:${at}`, g_eff: weight(at) })).reverse() },
		},
		"artifacts/sampling_geometry.json": {
			coverage_gate: { valid_frames: list.filter((at) => lost(at) === undefined).length },
		},
	};
}

/** 40 frames, 8 of them left out in a stretch from frame 21 to 30; frames 25 and 26 in it were used. */
export const CLOUDS: Night = {
	frames: 40,
	lost: (at) => {
		if (at < 20 || at > 29 || at === 24 || at === 25) return undefined;
		return at === 20 ? "rejected" : at === 21 ? "disconnected" : at === 22 ? "above" : "unmeasured";
	},
	predicted: (at) => at === 24,
};
