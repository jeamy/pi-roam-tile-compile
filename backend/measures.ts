// What a run measured, condensed: its files hold up to some MiB of numbers per frame, a page gets a few hundred.

import type { Candidate, Measures, RunRef, Series } from "../contract.ts";
import { sleep } from "../sleep.ts";
import { isAway } from "./failure.ts";
import { type RunFile, readJsonFile, readRuns } from "./http.ts";
import { pccOf } from "./log.ts";
import { type Fields, fieldsAt, listOf, numberOf, positiveOf, textOf } from "./parse.ts";

const FILES = {
	metrics: "artifacts/global_metrics.json",
	registration: "artifacts/global_registration.json",
	geometry: "artifacts/sampling_geometry.json",
	drizzle: "artifacts/forward_drizzle.json",
	quality: "artifacts/image_quality.json",
	device: "artifacts/acceleration_context.json",
} as const;
type FileName = keyof typeof FILES;

/** A file's name as people see it. */
const shown = (path: string) => path.slice("artifacts/".length);

/** How many points a course has at most. */
const POINTS = 130;

/** How often a file is asked for whose answer breaks off or doesn't come while the backend is there. */
const TRIES = 3;

/**
 * Reads what `run` measured. A file that is missing or can't be read leaves its values out and is named; a backend that
 * is away rejects. A file whose answer broke off is tried again after `retryMs`, the others read meanwhile.
 */
export async function readMeasures(
	address: string,
	run: RunRef,
	files: readonly RunFile[],
	log: readonly unknown[],
	retryMs: number,
	signal: AbortSignal,
): Promise<Measures> {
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
	return { run, readAt: new Date().toISOString(), ...condense(read, log), missing, unreadable };
}

type Condensed = Omit<Measures, "run" | "readAt" | "missing" | "unreadable">;

export function condense(read: Partial<Record<FileName, unknown>>, log: readonly unknown[]): Condensed {
	const metrics = listOf(fieldsAt(read.metrics).metrics).map((frame) => fieldsAt(frame));
	const registration = fieldsAt(read.registration);
	const drizzle = fieldsAt(read.drizzle);
	const device = fieldsAt(read.device);
	const stars = fieldsAt(read.quality, "star_profiles");
	const pcc = pccOf(log);
	return {
		starWidth: stars.status === "measured" ? positiveOf(stars.halfmax_diameter_px) : null,
		framesUsed: numberOf(fieldsAt(read.geometry, "coverage_gate").valid_frames),
		framesTotal: metrics.length > 0 ? metrics.length : numberOf(registration.num_frames),
		selected: textOf(drizzle.selected_candidate, 80) || null,
		reason: textOf(drizzle.selection_reason, 400) || null,
		device: deviceOf(device),
		pccResidual: pcc.residual,
		pccStars: pcc.stars,
		candidates: candidatesOf(fieldsAt(drizzle.validation)),
		fwhm: seriesOf(metrics.map(({ fwhm }) => positiveOf(fwhm))),
		weight: seriesOf(metrics.map(({ global_weight }) => numberOf(global_weight))),
		// The runner writes 0 for a frame it could not register.
		correlation: seriesOf(listOf(registration.cc).map(positiveOf)),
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

/** `values` as at most `POINTS` medians of neighbouring frames, each of those that have a value. */
export function seriesOf(values: readonly (number | null)[]): Series | null {
	if (!values.some((value) => value !== null)) return null;
	const count = Math.min(POINTS, values.length);
	const points = Array.from({ length: count }, (_, at) => {
		const from = Math.floor((at * values.length) / count);
		const to = Math.floor(((at + 1) * values.length) / count);
		return median(values.slice(from, to));
	});
	return { frames: values.length, points };
}

function median(values: readonly (number | null)[]): number | null {
	const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
	const middle = sorted.length >> 1;
	if (sorted.length === 0) return null;
	const value = sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
	return Number(value.toPrecision(5));
}
