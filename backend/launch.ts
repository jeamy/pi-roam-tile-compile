// New runs, queues, reports, deletions and allowed folders over HTTP. `startRun`, `makeReport`, `deleteRun`
// and `grantRoot` change something at the backend: each is called at one place alone (`launch-object.ts`), after a person
// confirmed it, and never sent twice.
import { type Flat, flatFields } from "../config/flats.ts";
import type { RunRef } from "../contract.ts";
import { BackendFailure } from "./failure.ts";
import { idSegment, json, type Limits, MIB, runPath } from "./http.ts";
import { type Fields, fieldsAt, isFields, listOf, textOf } from "./parse.ts";
import { isEnding } from "./resume.ts";
import { isRunJob } from "./traces.ts";

const SMALL: Limits = { ms: 20_000, bytes: MIB };
const FOLDER: Limits = { ms: 30_000, bytes: 32 * MIB };
const CHECK: Limits = { ms: 60_000, bytes: 2 * MIB };
const JOB: Limits = { ms: 20_000, bytes: 32 * MIB };
// The backend keeps 128 jobs, each with its process's output.
const JOBS: Limits = { ms: 30_000, bytes: 64 * MIB };
const JOBS_KEPT = 128;
/** It checks the config and writes the run's folder before it answers. */
const SEND: Limits = { ms: 90_000, bytes: MIB };
/** It removes all files before it answers: a run may hold many GiB. */
const REMOVE: Limits = { ms: 600_000, bytes: MIB };

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

/** As the runner takes a file for a light (`fits_io.cpp`). */
const FITS = /\.(fit|fits|fts)(\.fz)?$/i;

export type Folder =
	| {
			readonly kind: "there";
			/** The folder as the backend has it: links are followed. */
			readonly path: string;
			/** All in it, and the FITS files among it. */
			readonly names: readonly string[];
			readonly files: readonly string[];
			/** Where each in it leads, by its name. */
			readonly paths: ReadonlyMap<string, string>;
	  }
	/** `blocked`: the backend itself doesn't allow it, rather than the system. */
	| { readonly kind: NoFolder; readonly blocked?: boolean };
export type NoFolder = "denied" | "missing" | "noFolder";

/** What is right in `path`, or why it can't be read. */
export async function lookInto(address: string, path: string, signal: AbortSignal): Promise<Folder> {
	const query = new URLSearchParams({ path, include_files: "1" });
	try {
		const answer = await json(address, `/api/fs/list?${query}`, FOLDER, signal);
		if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("a folder");
		const items = answer.items.map((item) => fieldsAt(item));
		return {
			kind: "there",
			path: textOf(answer.path, 4096),
			names: items.map(({ name }) => textOf(name, 1024)),
			paths: new Map(items.map(({ name, path }) => [textOf(name, 1024), textOf(path, 4096)])),
			files: items
				.map(({ name, type }) => (type === "file" ? textOf(name, 1024) : ""))
				.filter((name) => FITS.test(name)),
		};
	} catch (error) {
		if (!(error instanceof BackendFailure) || error.answer === undefined) throw error;
		const { status, code } = error.answer;
		// It breaks off with a 500 at a folder the system doesn't let it read.
		if (status === 403 || status === 500) return { kind: "denied", blocked: status === 403 };
		if (code === "PATH_NOT_FOUND") return { kind: "missing" };
		if (code === "NOT_A_DIRECTORY") return { kind: "noFolder" };
		throw error;
	}
}

export type Roots = {
	/** Where the backend writes runs by itself, `""` when it doesn't tell. */
	readonly runsDir: string;
	/** What it may read, write and delete in. */
	readonly items: readonly string[];
};
export async function readRoots(address: string, signal: AbortSignal): Promise<Roots> {
	const answer = fieldsAt(await json(address, "/api/fs/roots", SMALL, signal));
	return { runsDir: textOf(answer.default_path, 4096), items: listOf(answer.items).map((root) => textOf(root, 4096)) };
}

/**
 * Whether the backend says that its runner takes the ids of a queue, `<queue>/<filter>`: one from before it does ends at
 * the first of them (`FORWARD_RUN_INVALID_ID`). Asked, not told by a version: it opens by itself.
 */
export async function takesQueueIds(address: string, signal: AbortSignal): Promise<boolean> {
	const answer = fieldsAt(await json(address, "/api/app/constants", SMALL, signal));
	return listOf(answer.features).includes("nested_run_id");
}

/** The backend's own checks that aren't fulfilled: they are of its last scan and the saved config. */
export async function readGuardrails(address: string, signal: AbortSignal): Promise<string[]> {
	const answer = fieldsAt(await json(address, "/api/guardrails", SMALL, signal));
	return listOf(answer.checks).flatMap((item) => {
		const { id, status } = fieldsAt(item);
		return status === "ok" || textOf(id, 80) === "" ? [] : [textOf(id, 80)];
	});
}

export type StartCheck = {
	readonly ok: boolean;
	readonly errors: string[];
	readonly warnings: string[];
	readonly pathIssues: string[];
	/** The parameters whose path isn't there and whose data the run can't do without. */
	readonly blocking: string[];
};

/** Has the backend check `yaml` as the runner reads it, with the paths in it. It saves nothing. */
export async function checkStart(address: string, yaml: string, signal: AbortSignal): Promise<StartCheck> {
	const answer = await json(address, "/api/config/validate", CHECK, signal, { yaml });
	if (!isFields(answer) || typeof answer.ok !== "boolean") throw bad("the check");
	const words = (list: unknown) =>
		listOf(list)
			.map((item) => textOf(item, 2000) || textOf(fieldsAt(item).message, 2000))
			.filter(Boolean)
			.slice(0, 200);
	const issues = listOf(answer.path_issues).map((item) => fieldsAt(item));
	return {
		ok: answer.ok,
		errors: words(answer.errors),
		warnings: words(answer.warnings),
		pathIssues: issues.map(({ key, configured, message }) =>
			[textOf(key, 200), textOf(configured, 600), textOf(message, 600)].filter(Boolean).join(": "),
		),
		blocking: issues.filter(({ blocking }) => blocking === true).map(({ key }) => textOf(key, 200)),
	};
}

export type NowJob = {
	readonly id: string;
	readonly type: string;
	/** The run it is of, `""` for none. */
	readonly run: string;
	readonly computes: boolean;
	readonly raw: Fields;
};

/** The jobs that go on, or were ended while their process may still run. The backend never drops one of them. */
export async function readGoingOn(address: string, signal: AbortSignal): Promise<NowJob[]> {
	return (await readJobs(address, signal))
		.filter((job) => ["pending", "running"].includes(textOf(job.state, 40).toLowerCase()) || isEnding(job))
		.map((raw) => {
			const type = textOf(raw.type, 80);
			const run = textOf(fieldsAt(raw.data).run_id, 1024) || textOf(raw.run_id, 1024);
			// The preprocessing reads and writes as much as a run does.
			return { id: textOf(raw.job_id, 200), type, run, computes: isRunJob(raw) || /^preprocess/.test(type), raw };
		});
}

/** All jobs the backend keeps, the newest first. */
export async function readJobs(address: string, signal: AbortSignal): Promise<Fields[]> {
	const answer = await json(address, `/api/jobs?limit=${JOBS_KEPT}`, JOBS, signal);
	if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the jobs");
	return answer.items.filter(isFields);
}

/** A job, undefined when the backend doesn't know it: it was started anew since, or keeps others. */
export async function readJob(address: string, id: string, signal: AbortSignal): Promise<Fields | undefined> {
	try {
		const answer = await json(address, `/api/jobs/${encodeURIComponent(id)}`, JOB, signal);
		if (!isFields(answer) || typeof answer.state !== "string") throw bad("a job");
		return answer;
	} catch (error) {
		if (error instanceof BackendFailure && error.answer?.status === 404) return undefined;
		throw error;
	}
}

/** What a start is made of. `id` is ours: a second start with it is refused by the backend (`runs_routes.cpp`). */
export type Start = {
	readonly id: string;
	readonly yaml: string;
	/** `""` for the backend's own. */
	readonly runsDir: string;
	/** `flat`: of its own (`config/flats.ts`), null for the config's. */
	readonly items: readonly {
		readonly filter: string;
		readonly folder: string;
		readonly pattern: string;
		readonly flat: Flat | null;
	}[];
	readonly queue: boolean;
};

/** Starts a run, or a queue of them. Answers the job, and the id of the (first) run. */
export async function startRun(
	address: string,
	{ id, yaml, runsDir, items, queue }: Start,
	signal: AbortSignal,
	claim: Fields = {},
): Promise<{ readonly job: string; readonly run: string; readonly dir: string }> {
	// No `color_mode`: the config has it, and the backend would write the text anew to put it there.
	const what = queue
		? {
				queue: items.map(({ filter, folder, pattern, flat }) => ({
					...{ filter, input_dir: folder, pattern },
					...(flat === null ? {} : flatFields(flat)),
				})),
			}
		: { input_dir: items[0]!.folder };
	const answer = await json(address, "/api/runs/start", SEND, signal, {
		...what,
		run_id: id,
		config_yaml: yaml,
		...(runsDir === "" ? {} : { runs_dir: runsDir }),
		...claim,
	});
	const job = isFields(answer) ? textOf(answer.job_id, 200) : "";
	const run = isFields(answer) ? textOf(answer.run_id, 1024) : "";
	if (job === "" || run === "") throw bad("the start");
	// Older backends don't tell the folder.
	return { job, run, dir: textOf(fieldsAt(answer).run_dir, 4096) };
}

/** Has the backend write `report.html` and `stats.json` into the run's folder. Answers the job. */
export async function makeReport(address: string, run: RunRef, signal: AbortSignal): Promise<string> {
	const answer = await json(address, `/api/runs/${idSegment(run.id)}/stats`, SMALL, signal, { run_dir: run.dir });
	const job = isFields(answer) ? textOf(answer.job_id, 200) : "";
	if (job === "") throw bad("the report");
	return job;
}

/** Removes the run's folder for good. `incomplete`: although not all of it could be archived. */
export async function deleteRun(
	address: string,
	run: RunRef,
	incomplete: boolean,
	signal: AbortSignal,
	claim: Fields = {},
): Promise<void> {
	const answer = await json(address, `/api/runs/${idSegment(run.id)}/delete`, REMOVE, signal, {
		run_dir: run.dir,
		...(incomplete ? { allow_incomplete_snapshot: true } : {}),
		...claim,
	});
	if (!isFields(answer) || answer.ok !== true) throw bad("the deletion");
}

/**
 * Where `path` leads, which the backend doesn't allow; `""` when it doesn't tell. Only for a path `lookInto` just called
 * `blocked`. Asked for a run in such a folder, the backend follows its links, refuses, and names the folder it refused
 * (`runs_routes.cpp`, `resolve_request_run_dir`) before it notes or writes anything. Should the folder have been allowed
 * since, nothing is noted either: it keeps no folder for an id that is itself another absolute path
 * (`backend_runtime.cpp`, `register_run_dir`).
 */
export async function resolveBlocked(address: string, path: string, signal: AbortSignal): Promise<string> {
	const id = `${/^[A-Za-z]:/.exec(path)?.[0] ?? ""}/tile-compile-asks-where-a-folder-leads`;
	try {
		await json(address, runPath({ id, dir: path }, "logs", { tail: "1" }), SMALL, signal);
	} catch (error) {
		if (!(error instanceof BackendFailure) || error.answer === undefined) throw error;
		const { status, code, details } = error.answer;
		if (status === 403 && code === "PATH_NOT_ALLOWED") return textOf(details?.path, 4096);
	}
	return "";
}

/** Allows the backend to read all below `path`, for good. Answers the folder as it has it. */
export async function grantRoot(address: string, path: string, signal: AbortSignal): Promise<string> {
	const answer = await json(address, "/api/fs/grant-root", SMALL, signal, { path });
	if (!isFields(answer) || answer.ok !== true) throw bad("the folder");
	return textOf(answer.path, 4096) || path;
}
