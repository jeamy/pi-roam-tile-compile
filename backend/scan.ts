// The lights over HTTP: folders to choose from, and a scan of them. What a scan found is read from the job this plugin
// started: `/api/scan/latest` tells the last scan of anyone at the backend.

import { namedIn } from "../config/named.ts";
import type { Listing, ScannedFrame, ScanResult } from "../contract.ts";
import { BackendFailure } from "./failure.ts";
import { json, type Limits, MIB } from "./http.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, positiveOf, textOf } from "./parse.ts";

const FOLDER: Limits = { ms: 20_000, bytes: 16 * MIB };
const START: Limits = { ms: 20_000, bytes: MIB };
const JOB: Limits = { ms: 20_000, bytes: 32 * MIB };

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

/** The folders below `path`, or the topmost ones the backend may read. */
export async function readFolder(
	address: string,
	path: string | null,
	files: boolean,
	signal: AbortSignal,
): Promise<Listing> {
	if (path === null) {
		const answer = await json(address, "/api/fs/roots", START, signal);
		if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the folders");
		const items = answer.items.flatMap((item) => {
			const root = textOf(item, 4096);
			return root === "" ? [] : [{ name: root, path: root, folder: true }];
		});
		return { kind: "listed", path: "", parent: null, items };
	}
	const query = new URLSearchParams({ path, ...(files ? { include_files: "1" } : {}) });
	try {
		const answer = await json(address, `/api/fs/list?${query}`, FOLDER, signal);
		if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("a folder");
		const items = answer.items.flatMap((item) => {
			const { name, path, type } = fieldsAt(item);
			const entry = { name: textOf(name, 1024), path: textOf(path, 4096), folder: type === "dir" };
			return entry.name === "" || entry.path === "" ? [] : [entry];
		});
		const parent = answer.parent_allowed === true ? textOf(answer.parent, 4096) : "";
		return { kind: "listed", path: textOf(answer.path, 4096), parent: parent || null, items };
	} catch (error) {
		if (!(error instanceof BackendFailure) || error.problem !== "refused") throw error;
		return { kind: error.answer?.status === 403 ? "denied" : "failed", path, parent: null, items: [] };
	}
}

/** Starts a scan of `folders`; answers its job. */
export async function startScan(
	address: string,
	{ folders, object, framesMin }: { folders: readonly string[]; object: string; framesMin: number },
	signal: AbortSignal,
): Promise<string> {
	// The scan reads these alone. `frames_min`: tile_compile's own web page sends another name, which nobody reads.
	const what = folders.length === 1 ? { input_dir: folders[0] } : { input_dirs: folders };
	const answer = await json(address, "/api/scan", START, signal, {
		...what,
		object_name: object,
		frames_min: framesMin,
		with_checksums: false,
	});
	const job = isFields(answer) ? textOf(answer.job_id, 200) : "";
	if (job === "") throw bad("the scan");
	return job;
}

export type ScanJob =
	| { readonly kind: "running" }
	| { readonly kind: "done"; readonly result: ScanResult }
	| { readonly kind: "failed"; readonly message: string }
	/** The backend doesn't know it: it was started anew since. */
	| { readonly kind: "lost" };

export async function readScan(address: string, job: string, signal: AbortSignal): Promise<ScanJob> {
	let answer: unknown;
	try {
		answer = await json(address, `/api/jobs/${encodeURIComponent(job)}`, JOB, signal);
	} catch (error) {
		if (error instanceof BackendFailure && error.answer?.status === 404) return { kind: "lost" };
		throw error;
	}
	if (!isFields(answer) || typeof answer.state !== "string") throw bad("the scan");
	if (answer.type !== "scan" || answer.job_id !== job) return { kind: "lost" };
	const { state } = answer;
	if (state === "pending" || state === "running") return { kind: "running" };
	const result = fieldsAt(answer.data).result;
	// A scan that found something wrong ends with a result that says what.
	if (isFields(result) && state !== "cancelled") return { kind: "done", result: resultOf(result) };
	return { kind: "failed", message: textOf(answer.error, 600) || state };
}

export function resultOf(result: Fields): ScanResult {
	const frames = listOf(result.frames).map((frame) => fieldsAt(frame));
	const range = (key: string, read: (value: unknown) => number | null) => {
		const values = frames.map((frame) => read(frame[key])).filter((value) => value !== null);
		return values.length === 0 ? null : { low: Math.min(...values), high: Math.max(...values) };
	};
	const names = frames.map(({ file_name }) => textOf(file_name, 1024));
	const cameras = [...new Set(frames.map(({ camera }) => textOf(camera, 120)).filter(Boolean))];
	const mode = textOf(result.color_mode, 40);
	const parts = listOf(result.per_dir_results).map((part) => fieldsAt(part));
	const detected = numberOf(result.frames_detected) ?? 0;
	return {
		at: new Date().toISOString(),
		ok: result.ok === true || listOf(result.errors).length === 0,
		folders:
			parts.length > 0
				? parts.map((part) => ({
						folder: textOf(part.input_path, 4096),
						frames: numberOf(part.frames_detected) ?? 0,
					}))
				: [{ folder: textOf(result.input_path, 4096), frames: detected }],
		frames: detected,
		looked: frames.length,
		width: positiveOf(result.image_width),
		height: positiveOf(result.image_height),
		colorMode: mode === "" || mode === "UNKNOWN" ? null : mode,
		bayer: textOf(result.bayer_pattern, 40) || null,
		exposure: range("exposure_seconds", positiveOf),
		gain: range("gain", numberOf),
		temperature: range("temperature_c", numberOf),
		camera: cameras.length === 1 ? cameras[0]! : null,
		namedExposure: agreed(names.map((name) => namedIn(name).exposure)),
		namedGain: agreed(names.map((name) => namedIn(name).gain)),
		errors: listOf(result.errors).map(message).filter(Boolean).slice(0, 50),
		warnings: listOf(result.warnings).map(message).filter(Boolean).slice(0, 50),
		list: frames.slice(0, LISTED).map(frameOf),
	};
}

/** The backend's answer holds the first ones of many; more than these are not kept at the table. */
const LISTED = 500;

function frameOf({ file_name, abs_path, camera, exposure_seconds, gain, temperature_c }: Fields): ScannedFrame {
	return {
		name: textOf(file_name, 300),
		folder: textOf(abs_path, 4096).split("/").slice(0, -1).at(-1) ?? "",
		camera: textOf(camera, 120),
		exposure: positiveOf(exposure_seconds),
		gain: numberOf(gain),
		temperature: numberOf(temperature_c),
	};
}

const message = (item: unknown) => textOf(item, 1000) || textOf(fieldsAt(item).message, 1000);

/** The one value all have, null when one has none or another. */
const agreed = (values: readonly (number | null)[]): number | null =>
	values.length > 0 && values.every((value) => value !== null && value === values[0]) ? values[0]! : null;
