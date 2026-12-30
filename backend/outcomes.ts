// What each phase says of itself as it ends: the figures of its `phase_end` event worth a line, in a fixed order. A
// phase the plugin has no list for shows the event's plain values as they are.

import type { Fact, Outcome } from "../contract.ts";
import { type Fields, fieldsAt, listOf, phaseOf, textOf } from "./parse.ts";

type Value = string | number | boolean;
const plain = (value: unknown): value is Value =>
	typeof value === "boolean" ||
	(typeof value === "number" && Number.isFinite(value)) ||
	(typeof value === "string" && value !== "" && value.length <= 200);

/** The fact `key` of the values at `paths`, none unless all of them are there. */
const fact =
	(key: string, ...paths: readonly string[]) =>
	(event: Fields): Fact[] => {
		const values = paths.map((path) => {
			const keys = path.split(".");
			return fieldsAt(event, ...keys.slice(0, -1))[keys.at(-1)!];
		});
		return values.every(plain) ? [{ key, values: values.map(shortened) }] : [];
	};
/** A measure loses the digits single precision made up; a count is exact. */
const shortened = (value: Value) =>
	typeof value === "number" && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value;

const CALIBRATED = ["bias", "dark", "flat", "sensor_pattern"];
const calibration = (event: Fields): Fact[] => {
	const steps = fieldsAt(event, "calibration", "steps");
	const known = CALIBRATED.filter((step) => typeof fieldsAt(steps, step).enabled === "boolean");
	const on = known.filter((step) => fieldsAt(steps, step).enabled === true);
	return known.length === 0 ? [] : [{ key: "calibration", values: on }];
};
const channels = (event: Fields): Fact[] => {
	const names = listOf(event.channels).filter(plain);
	return names.length === 0 ? [] : [{ key: "channels", values: names }];
};

const FACTS: Readonly<Record<string, readonly ((event: Fields) => Fact[])[]>> = {
	SCAN_INPUT: [
		fact("framesRead", "frames_scanned"),
		fact("size", "image_width", "image_height"),
		fact("colorMode", "color_mode"),
		fact("bayer", "bayer_pattern"),
		calibration,
	],
	CHANNEL_SPLIT: [fact("colorMode", "mode"), channels],
	NORMALIZATION: [
		fact("frames", "num_frames"),
		fact("normalization", "normalization_mode"),
		fact("perChannel", "normalization_per_channel"),
	],
	REGISTRATION: [],
	NORMALIZED_CACHE: [fact("photometricScale", "photometric_scale"), fact("photometricStars", "photometric_stars")],
	SAMPLING_GEOMETRY: [fact("analysisPixels", "analysis_pixels")],
	SOURCE_QUALITY_MAPS: [fact("frames", "frames"), fact("scales", "computed_scales")],
	GLOBAL_QUALITY: [],
	COMMON_OVERLAP: [],
	FORWARD_DRIZZLE: [
		fact("frames", "v2_frames_participating"),
		fact("backend", "acceleration_backend"),
		fact("bands", "v2_band_count"),
		fact("cudaFallback", "cuda_fallback_reason"),
	],
	MULTIBAND: [
		fact("candidate", "selected_candidate"),
		fact("levels", "multiband_levels"),
		fact("stars", "stars_total"),
		fact("reason", "selection_reason"),
	],
	ASTROMETRY: [fact("solver", "solver"), fact("pixelScale", "pixel_scale_arcsec"), fact("rotation", "rotation_deg")],
	BGE: [fact("requested", "requested"), fact("attempted", "attempted"), fact("success", "success")],
	PCC: [
		fact("fitStars", "stars_matched"),
		fact("clippedStars", "stars_used"),
		fact("residual", "residual_rms"),
		fact("catalog", "source"),
		fact("largestGain", "k_max"),
	],
	HYPERMETRIC_STRETCH: [
		fact("profile", "profile"),
		fact("targetBackground", "target_bg"),
		fact("input", "input_stage"),
	],
};

/** What every event has, and what tells nobody anything: hashes, paths and the run's own name. */
const LEFT_OUT = new Set(["type", "ts", "phase", "phase_name", "status", "run_id", "message", "error", "reason"]);
const MOST = 8;

function others(event: Fields): Fact[] {
	return Object.entries(event)
		.flatMap(([key, value]): Fact[] =>
			LEFT_OUT.has(key) || /hash|path|dir$/.test(key) || !plain(value) || String(value).includes("/")
				? []
				: [{ key, values: [shortened(value)] }],
		)
		.slice(0, MOST);
}

/** The phases' last ends, in the order they ended. */
export function outcomesOf(events: readonly unknown[]): Outcome[] {
	const ends = new Map<string, Outcome>();
	for (const item of events) {
		const event = fieldsAt(item);
		const phase = phaseOf(event);
		if (phase === "") continue;
		// Begun again by a resume: what it said before no longer holds.
		if (event.type === "phase_start") ends.delete(phase);
		if (event.type !== "phase_end") continue;
		const words = [event.error, event.message, event.reason].map((said) => textOf(said, 600)).find(Boolean);
		const facts = Object.hasOwn(FACTS, phase) ? FACTS[phase]!.flatMap((read) => read(event)) : others(event);
		ends.set(phase, { phase, status: textOf(event.status, 60), text: words ?? "", facts });
	}
	return [...ends.values()];
}
