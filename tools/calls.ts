// The backend's tools over HTTP. `sendOrder` and `cancelJob` are the two calls that change something: each is made at one
// place alone (`object.ts`), after a person confirmed it. Neither is ever sent twice.
import { BackendFailure } from "../backend/failure.ts";
import { json, type Limits, MIB, readFiles, readJsonFile, readLogHead } from "../backend/http.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, positiveOf, textOf } from "../backend/parse.ts";
import { inputOf } from "../backend/run-start.ts";
import type { RunRef } from "../contract.ts";
import { CATALOGS } from "./facts.ts";
import type {
	Astap,
	Calibrated,
	CatalogId,
	Online,
	Progress,
	Siril,
	Solved,
	Stacked,
	StackPhase,
	ToolJob,
} from "./model.ts";
import { cleaned, runFolder } from "./paths.ts";
import { stackInputs } from "./stack-params.ts";

type Mark = ToolJob["mark"];

const SMALL: Limits = { ms: 20_000, bytes: MIB };
const FOLDER: Limits = { ms: 20_000, bytes: 16 * MIB };
// The backend keeps 128 jobs, each with its process's output.
const JOBS: Limits = { ms: 30_000, bytes: 64 * MIB };
const JOBS_KEPT = 128;
const JOB: Limits = { ms: 20_000, bytes: 32 * MIB };
/** It looks through the folder and runs each program it finds there with `-h`. */
const DETECT: Limits = { ms: 60_000, bytes: MIB };
/** A picture is copied before the answer comes. */
const SEND: Limits = { ms: 280_000, bytes: 4 * MIB };

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

/** Looks for ASTAP and its catalogs. It writes nothing. */
export async function detectAstap(
	address: string,
	set: { readonly program: string; readonly dataDir: string },
	signal: AbortSignal,
): Promise<Astap> {
	const body = { astap_cli: set.program, astap_data_dir: set.dataDir };
	const answer = await json(address, "/api/tools/astrometry/detect", DETECT, signal, body);
	if (!isFields(answer) || typeof answer.installed !== "boolean") throw bad("ASTAP");
	const { catalogs } = answer;
	const dataDir = textOf(answer.data_dir, 4096);
	// Cast: the keys of a record of them.
	const ids = Object.keys(CATALOGS) as CatalogId[];
	const told = ids.filter((id) => fieldsAt(catalogs)[id] === true);
	const folder = await lookInto(address, dataDir, signal).catch(() => undefined);
	const names = folder?.kind === "listed" ? [...folder.entries.keys()] : [];
	// The backend deletes the archive once all is unpacked: as long as that one is there, what lies beside it may be a
	// part. Before tile_compile 6e553d17 it took any file that begins like the catalog for it, the archive too.
	const leftovers = ids.filter((id) => names.includes(CATALOGS[id].file));
	return {
		at: new Date().toISOString(),
		program: answer.installed ? textOf(answer.binary, 4096) : "",
		dataDir,
		catalogs: told.filter((id) => !leftovers.includes(id)),
		leftovers,
	};
}

/** What is there of Siril's catalog in `folder`, `""` for the backend's own. */
export async function readSiril(address: string, folder: string, signal: AbortSignal): Promise<Siril> {
	const query = folder === "" ? "" : `?${new URLSearchParams({ catalog_dir: folder })}`;
	const answer = await json(address, `/api/tools/pcc/siril/status${query}`, SMALL, signal);
	if (!isFields(answer) || !Array.isArray(answer.missing)) throw bad("Siril's catalog");
	return {
		at: new Date().toISOString(),
		folder: textOf(answer.catalog_dir, 4096),
		total: numberOf(answer.total) ?? 0,
		missing: answer.missing.filter((one) => Number.isInteger(one)),
	};
}

/** Has the backend ask the star catalogs on the net, each with one small question. */
export async function checkOnline(address: string, signal: AbortSignal): Promise<Online> {
	const answer = await json(address, "/api/tools/pcc/check-online", SMALL, signal, {});
	if (!isFields(answer) || !Array.isArray(answer.sources)) throw bad("the catalogs on the net");
	const sources = answer.sources.filter(isFields).map((source) => ({
		name: textOf(source.name, 200),
		ok: source.ok === true,
		ms: numberOf(source.latency_ms),
		words: textOf(source.error, 300),
	}));
	return { at: new Date().toISOString(), sources };
}

/** What is in a folder; `none`: it isn't there; `denied`: the backend may not go there. */
export type Folder =
	/** `path` and what each entry's name stands for are where links lead. */
	| { readonly kind: "listed"; readonly path: string; readonly entries: ReadonlyMap<string, string> }
	/** `none` also when it is a file. */
	| { readonly kind: "none" | "denied" };

export async function lookInto(address: string, path: string, signal: AbortSignal): Promise<Folder> {
	try {
		const query = new URLSearchParams({ path, include_files: "1" });
		const answer = await json(address, `/api/fs/list?${query}`, FOLDER, signal);
		if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("a folder");
		const entries = answer.items.map((item): [string, string] => {
			const { name, path } = fieldsAt(item);
			return [textOf(name, 1024), textOf(path, 4096)];
		});
		return { kind: "listed", path: textOf(answer.path, 4096), entries: new Map(entries) };
	} catch (error) {
		const refused = error instanceof BackendFailure ? error.answer : undefined;
		if (refused?.status === 403) return { kind: "denied" };
		if (refused?.code === "PATH_NOT_FOUND" || refused?.code === "NOT_A_DIRECTORY") return { kind: "none" };
		throw error;
	}
}

export type BackendJob = {
	readonly id: string;
	readonly type: string;
	readonly state: string;
	readonly createdAt: string;
	readonly endedAt: string;
	readonly isActive: boolean;
	readonly data: Fields;
};

/** The backend's jobs, the newest first. */
export async function readJobs(address: string, signal: AbortSignal): Promise<BackendJob[]> {
	const answer = await json(address, `/api/jobs?limit=${JOBS_KEPT}`, JOBS, signal);
	if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the jobs");
	return answer.items.filter(isFields).map((job) => ({
		id: textOf(job.job_id, 200),
		type: textOf(job.type, 80),
		state: textOf(job.state, 40),
		createdAt: textOf(job.created_at, 40),
		endedAt: textOf(job.ended_at, 40),
		isActive: ["pending", "running"].includes(textOf(job.state, 40)),
		data: fieldsAt(job.data),
	}));
}

/** What the backend's own check of a raw stack says of its config; nothing where it has no such check. */
export async function checkStack(address: string, config: Fields, signal: AbortSignal) {
	try {
		const answer = await json(address, "/api/tools/preprocessing/check", SEND, signal, { config });
		if (!isFields(answer) || !Array.isArray(answer.path_issues)) throw bad("the check");
		return answer.path_issues.filter(isFields).map((one) => ({
			words: `${textOf(one.key, 200)}: ${textOf(one.message, 600)}`,
			blocking: one.blocking === true,
		}));
	} catch (error) {
		if (error instanceof BackendFailure && error.answer?.status === 404) return [];
		throw error;
	}
}

/** Sends an order; answers what the backend said. */
export async function sendOrder(address: string, path: string, body: Fields, signal: AbortSignal): Promise<Fields> {
	const answer = await json(address, path, SEND, signal, body);
	if (!isFields(answer)) throw bad("a tool");
	return answer;
}

export async function cancelJob(address: string, path: string, body: Fields, signal: AbortSignal): Promise<void> {
	const answer = await json(address, path, SMALL, signal, body);
	if (!isFields(answer) || answer.ok !== true) throw bad("the cancel");
}

export type Followed =
	| { readonly state: "running"; readonly progress: Progress }
	| { readonly state: "done"; readonly data: Fields }
	| { readonly state: "failed" | "cancelled"; readonly words: string; readonly data: Fields }
	/** The backend doesn't know it: it was started anew since. */
	| { readonly state: "lost" };

export async function readJob(address: string, id: string, type: string, signal: AbortSignal): Promise<Followed> {
	let answer: unknown;
	try {
		answer = await json(address, `/api/jobs/${encodeURIComponent(id)}`, JOB, signal);
	} catch (error) {
		if (error instanceof BackendFailure && error.answer?.status === 404) return { state: "lost" };
		throw error;
	}
	if (!isFields(answer) || typeof answer.state !== "string") throw bad("a job");
	// Its numbers begin again with each start of the backend.
	if (answer.type !== type) return { state: "lost" };
	const data = fieldsAt(answer.data);
	if (answer.state === "pending" || answer.state === "running") {
		return { state: "running", progress: progressOf(data) };
	}
	if (answer.state === "ok") return { state: "done", data };
	const words = [data.error, resultIn(data)?.error, answer.error].map((one) => textOf(one, 1200)).find(Boolean);
	return { state: answer.state === "cancelled" ? "cancelled" : "failed", words: words ?? "", data };
}

/** The longest output of a process that is read: the backend keeps at most half of it. */
const OUTPUT_MOST = 1024 * 1024;
/**
 * The JSON object `text` ends with. Programs of the backend print it last, spread over lines with its braces alone at
 * the lines' beginnings, and may say other things before: the backend itself reads only an output that is nothing else.
 */
export function lastObject(text: string): Fields | undefined {
	const all = text.trimEnd();
	if (all.length > OUTPUT_MOST || !all.endsWith("\n}")) return undefined;
	const at = all.startsWith("{\n") && !all.includes("\n{\n") ? 0 : all.lastIndexOf("\n{\n") + 1;
	if (at === 0 && !all.startsWith("{\n")) return undefined;
	try {
		const value: unknown = JSON.parse(all.slice(at));
		return isFields(value) ? value : undefined;
	} catch {
		return undefined;
	}
}
/** What a job's program told: as the backend read it, else read from its output, unless its end is cut off. */
export function resultIn(data: Fields): Fields | undefined {
	if (isFields(data.result)) return data.result;
	return data.stdout_truncated === true ? undefined : lastObject(textOf(data.stdout, OUTPUT_MOST + 1));
}
/** The end of what a job's program said, for a person to read. */
export const saidIn = (data: Fields): string =>
	[data.stdout, data.stderr]
		.map((one) => textOf(one, OUTPUT_MOST).trim().slice(-2000))
		.filter(Boolean)
		.join("\n");

export function progressOf(data: Fields): Progress {
	const files = positiveOf(data.total_chunks);
	return {
		stage: textOf(data.stage, 40),
		part: numberOf(data.progress),
		received: numberOf(data.bytes_received),
		total: positiveOf(data.bytes_total),
		done: files === null ? null : numberOf(data.completed_chunks),
		files,
		phases: [],
	};
}

/** What the backend starts a raw stack from, with the parameters by group. */
export async function readStackBase(address: string, signal: AbortSignal): Promise<Fields> {
	const answer = await json(address, "/api/tools/preprocessing/parameters", SMALL, signal);
	if (!isFields(answer) || !isFields(answer.config) || !Array.isArray(answer.groups)) throw bad("the raw stack");
	return answer;
}

/** The folder the backend puts runs into, `""` when it doesn't tell. */
export async function readRunsFolder(address: string, signal: AbortSignal): Promise<string> {
	return textOf(fieldsAt(await json(address, "/api/fs/roots", SMALL, signal)).default_path, 4096);
}

/** The phases of a raw stack, read by the backend from the run's own log. It writes nothing for it. */
export async function readPhases(address: string, id: string, signal: AbortSignal): Promise<StackPhase[]> {
	const path = `/api/tools/preprocessing/status?${new URLSearchParams({ job_id: id })}`;
	return listOf(fieldsAt(await json(address, path, JOB, signal)).phases)
		.filter(isFields)
		.map((phase) => ({
			name: textOf(phase.phase, 80),
			status: textOf(phase.status, 40),
			part: numberOf(phase.pct) ?? 0,
			reason: "",
		}));
}

const REPORT = "artifacts/preprocess/preprocessing_report";
export const REPORT_FILE = `${REPORT}.html`;

/** What a raw stack left in its folder. */
export async function readStacked(
	address: string,
	run: { readonly id: string; readonly dir: string },
	phases: readonly StackPhase[],
	signal: AbortSignal,
): Promise<Stacked> {
	const files = (await readFiles(address, run, signal)).map(({ path }) => path);
	const report = files.includes(`${REPORT}.json`)
		? fieldsAt(await readJsonFile(address, run, `${REPORT}.json`, signal))
		: {};
	const told = new Map(listOf(report.phases).map((phase) => [fieldsAt(phase).phase, fieldsAt(phase)]));
	const { hms_rgb, pcc_rgb, bge_rgb } = fieldsAt(report.postprocess);
	const { stacked_rgb, stacked_linear, frames_used } = fieldsAt(report.stacking);
	const { frames_total, accepted, rejected } = fieldsAt(report.quality);
	return {
		run: run.id,
		folder: run.dir,
		phases: phases.map((phase) => {
			const { status, reason } = told.get(phase.name) ?? {};
			return { ...phase, status: textOf(status, 40) || phase.status, reason: textOf(reason, 300) };
		}),
		...{ total: numberOf(frames_total), accepted: numberOf(accepted), rejected: numberOf(rejected) },
		used: numberOf(frames_used),
		pictures: textsOf([hms_rgb, pcc_rgb, bge_rgb, stacked_rgb, stacked_linear]),
		hasReport: files.includes(REPORT_FILE),
	};
}

/**
 * The lights the run was made of, a raw stack's calibration with them; none when nothing tells them. A raw stack's start
 * names no lights: they stand in the config it writes beside its log.
 */
export async function readInputs(address: string, run: RunRef, signal: AbortSignal): Promise<string[]> {
	const events = await readLogHead(address, run, signal);
	const isStack = events.some((event) => fieldsAt(event).process === "preprocessing");
	if (!isStack) return [inputOf(events)].filter(Boolean);
	const file = "effective_config.json";
	const path = runFolder(run.dir) === run.dir ? `artifacts/preprocess/${file}` : file;
	const config = fieldsAt(await readJsonFile(address, run, path, signal));
	return cleaned(textOf(config.lights_dir, 4096)) === "" ? [] : stackInputs(config).map(cleaned).filter(Boolean);
}

/** The solution the backend read. It says 0 where the file told no scale; without one there is no field either. */
export function solvedOf(image: string, data: Fields): Solved {
	const result = fieldsAt(data.result);
	const scale = positiveOf(result.pixel_scale_arcsec);
	return {
		image,
		wcs: textOf(result.wcs_path, 4096) || textOf(data.wcs_path, 4096),
		ra: numberOf(result.ra_deg),
		dec: numberOf(result.dec_deg),
		scale,
		rotation: scale === null ? null : numberOf(result.rotation_deg),
		width: positiveOf(result.fov_width_deg),
		height: positiveOf(result.fov_height_deg),
	};
}

/**
 * What the colour calibration to `target` told, also one that failed; null when that can't be read, or is of another
 * than what `of` says it was given.
 */
export function calibratedOf(target: string, of: Mark["also"], data: Fields, isDone: boolean): Calibrated | null {
	const result = resultIn(data);
	if (of.some(({ key, value }) => result?.[key] !== undefined && result[key] !== value)) return null;
	if (result === undefined || typeof result.ok !== "boolean" || result.output_rgb !== target) return null;
	if (isDone && (!result.ok || textOf(result.wcs_file, 4096) === "")) return null;
	const rows = listOf(result.matrix).map((row) => listOf(row).flatMap((one) => numberOf(one) ?? []));
	const isWhole = rows.length === 3 && rows.every((row) => row.length === 3);
	return {
		output: isDone ? target : "",
		channels: isDone ? textsOf(result.output_channels) : [],
		wcs: textOf(result.wcs_file, 4096),
		source: textOf(result.source, 80),
		catalogStars: numberOf(result.stars_catalog),
		fitted: numberOf(result.stars_matched),
		clipped: numberOf(result.stars_used),
		// A fit that failed leaves the values it began with, which are no measures.
		residual: isDone ? numberOf(result.residual_rms) : null,
		condition: isDone ? numberOf(result.condition_number) : null,
		matrix: isDone && isWhole ? rows : [],
	};
}

const textsOf = (value: unknown): string[] =>
	listOf(value)
		.map((one) => textOf(one, 4096))
		.filter(Boolean);
