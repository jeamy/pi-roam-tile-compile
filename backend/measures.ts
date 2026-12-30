// What a run measured, condensed: its files hold up to some MiB of numbers per frame, a page gets a few hundred.

import { LIMIT_PARAMS } from "../checks.ts";
import { configValues } from "../config/yaml.ts";
import type { Candidate, FrameValues, Measures, RunRef, Series } from "../contract.ts";
import { sleep } from "../sleep.ts";
import { isAway } from "./failure.ts";
import { framesOf, median, NO_FRAMES } from "./frames.ts";
import { type RunFile, readJsonFile, readRuns } from "./http.ts";
import { pccOf } from "./log.ts";
import { outcomesOf } from "./outcomes.ts";
import { type Fields, fieldsAt, listOf, numberOf, positiveOf, textOf } from "./parse.ts";
import { tookOf } from "./run-start.ts";

const FILES = {
	metrics: "artifacts/global_metrics.json",
	registration: "artifacts/global_registration.json",
	sampling: "artifacts/registration_sampling.json",
	geometry: "artifacts/sampling_geometry.json",
	drizzle: "artifacts/forward_drizzle.json",
	quality: "artifacts/image_quality.json",
	weights: "artifacts/source_quality_plan.json",
	device: "artifacts/acceleration_context.json",
	config: "artifacts/effective_config.json",
} as const;
type FileName = keyof typeof FILES;

/** A file's name as people see it. */
const shown = (path: string) => path.slice("artifacts/".length);

/** How many points a course has at most. */
const POINTS = 130;

/** How often a file is asked for whose answer breaks off or doesn't come while the backend is there. */
const TRIES = 3;

/** What a run measured, and of each frame. */
export type Read = { readonly measures: Measures; readonly frames: FrameValues };

/**
 * Reads what `run` measured. A file that is missing or can't be read leaves its values out and is named; a backend that
 * is away rejects. A file whose answer broke off is tried again after `retryMs`, the others read meanwhile.
 */
export async function readMeasures(
	address: string,
	run: RunRef,
	files: readonly RunFile[],
	log: readonly unknown[],
	afterEnd: boolean,
	retryMs: number,
	signal: AbortSignal,
): Promise<Read> {
	const there = new Set(files.map(({ path }) => path));
	const missing: string[] = [];
	const unreadable: string[] = [];
	const read: Partial<Record<FileName, unknown>> = {};
	let open = (Object.entries(FILES) as [FileName, string][]).filter(([, path]) => {
		if (!there.has(path)) missing.push(shown(path));
		return there.has(path);
	});
	for (let tries = 1; open.length > 0; tries += 1) {
		const again: typeof open = [];
		// One after the other: the backend reads and parses each file whole.
		for (const [name, path] of open) {
			try {
				read[name] = await readJsonFile(address, run, path, signal);
			} catch (error) {
				if (signal.aborted) throw error;
				if (isAway(error)) {
					// The file's fault or the backend's? One that is away says nothing about the file: this rejects then.
					await readRuns(address, signal);
					if (tries < TRIES) {
						again.push([name, path]);
						continue;
					}
				}
				unreadable.push(shown(path));
			}
		}
		open = again;
		if (open.length > 0) await sleep(retryMs, signal);
	}
	const { frames, ...condensed } = condense(read, log);
	return {
		measures: { run, readAt: new Date().toISOString(), afterEnd, ...condensed, missing, unreadable },
		frames,
	};
}

export function condense(read: Partial<Record<FileName, unknown>>, log: readonly unknown[]) {
	const metrics = listOf(fieldsAt(read.metrics).metrics);
	const registration = fieldsAt(read.registration);
	const drizzle = fieldsAt(read.drizzle);
	const device = fieldsAt(read.device);
	const stars = fieldsAt(read.quality, "star_profiles");
	const pcc = pccOf(log);
	const { stats, values } = framesOf(read) ?? {
		stats: null,
		values: NO_FRAMES,
	};
	const reference = numberOf(registration.ref_frame);
	return {
		starWidth: stars.status === "measured" ? positiveOf(stars.halfmax_diameter_px) : null,
		took: tookOf(log),
		framesUsed: stats?.used ?? numberOf(fieldsAt(read.geometry, "coverage_gate").valid_frames),
		framesTotal: stats?.total ?? (metrics.length > 0 ? metrics.length : numberOf(registration.num_frames)),
		selected: textOf(drizzle.selected_candidate, 80) || null,
		reason: textOf(drizzle.selection_reason, 400) || null,
		device: deviceOf(device),
		pccResidual: pcc.residual,
		pccStars: pcc.stars,
		pccMatched: pcc.matched,
		candidates: candidatesOf(fieldsAt(drizzle.validation)),
		fwhm: seriesOf(values.fwhm, (at) => values.groups[values.group[at] ?? -1]?.used === false),
		frameStats: stats,
		framesKey: values.key,
		/** Counted from 1, as every frame a person sees. */
		reference: reference === null || reference < 0 ? null : reference + 1,
		limits: limitsOf(read.config, textOf(drizzle.selection_reason, 400)),
		outcomes: outcomesOf(log),
		frames: values,
	};
}

/** The run's own limits, from its config with every default written out. */
function limitsOf(file: unknown, reason: string): Measures["limits"] {
	const text = fieldsAt(file).expanded_yaml;
	const config = typeof text === "string" ? configValues(text) : undefined;
	const limit = (path: string) => {
		const value = positiveOf(JSON.parse(config?.get(path) ?? "null"));
		// The runner writes single precision out in full: 0.9 as 0.899999976.
		return value === null ? null : Number(value.toPrecision(6));
	};
	return {
		// The reason names the limit too, in a run that kept no config.
		fwhmRatio:
			limit("reconstruction.multiband_validation.fwhm_ratio_max") ??
			positiveOf(Number(/below (\d+(?:\.\d+)?)x raw/.exec(reason)?.[1] ?? Number.NaN)),
		pccStars: limit(LIMIT_PARAMS.pccStars),
		pccResidual: limit(LIMIT_PARAMS.pccResidual),
		positionResidual: limit("registration.model_prediction_max_residual_px"),
	};
}

const CANDIDATES = ["drizzle_raw", "drizzle_uniform", "drizzle_multiband"];

function candidatesOf(validation: Fields): Candidate[] {
	return CANDIDATES.filter((name) => Object.hasOwn(validation, name)).map((name) => {
		const measure = (key: string) => {
			const one = fieldsAt(validation, name, key);
			return one.applicable === true ? numberOf(one.value) : null;
		};
		return {
			name,
			fwhm: measure("median_fwhm"),
			p90: measure("p90_fwhm"),
			elongation: measure("elongation"),
			noise: measure("background_rms"),
		};
	});
}

/** What reconstructed the picture: the phase's backend and, for a graphics card, its name. */
function deviceOf(device: Fields): string | null {
	const used = fieldsAt(device, "phases", "FORWARD_DRIZZLE");
	const backend = textOf(used.selected_backend, 40);
	if (backend === "") return null;
	const card = used.using_gpu === true ? textOf(device.device_name, 120) : "";
	return card === "" ? backend : `${backend}, ${card}`;
}

/**
 * `values` as at most `POINTS` medians of neighbouring frames, each of those that have a value; `isLost` says of a
 * frame that it was left out, which marks its point.
 */
export function seriesOf(
	values: readonly (number | null)[],
	isLost: (at: number) => boolean = () => false,
): Series | null {
	if (!values.some((value) => value !== null)) return null;
	const count = Math.min(POINTS, values.length);
	const lost: number[] = [];
	const points = Array.from({ length: count }, (_, at) => {
		const from = Math.floor((at * values.length) / count);
		const to = Math.floor(((at + 1) * values.length) / count);
		const part = values.slice(from, to);
		if (part.some((_, n) => isLost(from + n))) lost.push(at);
		return median(part);
	});
	return { frames: values.length, points, lost };
}
