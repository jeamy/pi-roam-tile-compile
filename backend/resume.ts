// A run's resume and stop over HTTP, and what is read before one is asked for. `resumeRun` and `cancelJob` change a run:
// each is called at one place alone (`run-control-object.ts`), after a person confirmed it. Neither is ever sent twice.
import { type Entry, isEntry } from "../config/resume.ts";
import type { RunRef } from "../contract.ts";
import { BackendFailure } from "./failure.ts";
import { idSegment, json, type Limits, MIB } from "./http.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "./parse.ts";
import { isOf, isRunJob, queuedJob } from "./traces.ts";

const SMALL: Limits = { ms: 20_000, bytes: MIB };
// The backend keeps 128 jobs, each with its process's output.
const JOBS: Limits = { ms: 30_000, bytes: 64 * MIB };
const JOBS_KEPT = 128;
/** The backend looks through the run's log and its caches. */
const DRY: Limits = { ms: 60_000, bytes: MIB };
/** It reads the whole run for its history before it answers. */
const SEND: Limits = { ms: 90_000, bytes: MIB };

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

/**
 * The phases the backend resumes from. A backend from before the drizzle pipeline doesn't know `dry_run`: it would take
 * a dry run for a resume and start it. It lists other phases, so this is asked before anything is sent.
 */
export async function readEntries(address: string, signal: AbortSignal): Promise<Entry[]> {
	const answer = fieldsAt(await json(address, "/api/app/constants", SMALL, signal));
	const entries = listOf(answer.resume_from).map((phase) => textOf(phase, 80));
	return entries.includes("FORWARD_DRIZZLE") ? entries.filter(isEntry) : [];
}

/** A job that computes a run now, or is about to. */
export type Active = {
	readonly id: string;
	readonly type: string;
	readonly run: string;
	/** Whether it is of the run asked for: by its id and its folder. */
	readonly own: boolean;
	/** It has the id of the run asked for, and another folder or none it tells. */
	readonly alike: boolean;
	/** The runs of its queue that haven't begun. */
	readonly waiting: number;
	/** It was cancelled, and its process may not have ended yet. */
	readonly ending: boolean;
};

/** For how long a cancelled job without an exit code is taken to have a process still. */
const ENDING_MS = 30_000;

/**
 * A backend that doesn't guard its folders calls a job cancelled at once, while its process still ends; the exit code
 * comes when it has.
 */
export const isEnding = (job: Fields): boolean =>
	textOf(job.state, 40).toLowerCase() === "cancelled" &&
	(numberOf(job.exit_code) ?? numberOf(fieldsAt(job.data).exit_code)) === null &&
	Date.now() - Date.parse(textOf(job.ended_at, 40)) < ENDING_MS;

/** The jobs that compute something now. All the backend keeps are looked through: it never drops one that goes on. */
export async function readActive(address: string, run: RunRef, signal: AbortSignal): Promise<Active[]> {
	const answer = await json(address, `/api/jobs?limit=${JOBS_KEPT}`, JOBS, signal);
	if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the jobs");
	const jobs = answer.items.filter(isFields);
	const goesOn = (job: Fields) => ["pending", "running"].includes(textOf(job.state, 40).toLowerCase());
	const queued = new Set(jobs.map((job) => queuedJob(job, run)).filter(Boolean));
	return jobs
		.filter((job) => isRunJob(job) && (goesOn(job) || isEnding(job)))
		.map((job) => {
			const data = fieldsAt(job.data);
			const id = textOf(job.job_id, 200);
			const own = isOf(job, run) ?? queued.has(id);
			const runId = textOf(data.run_id, 1024) || textOf(job.run_id, 1024);
			const waiting = listOf(data.queue).filter((item) => fieldsAt(item).state === "pending").length;
			const ending = isEnding(job);
			return { id, type: textOf(job.type, 80), run: runId, own, alike: !own && runId === run.id, waiting, ending };
		});
}

/** The versions a run's folder keeps of its config, the newest first. The route finds the run by its id. */
export async function readRunVersions(address: string, run: RunRef, signal: AbortSignal) {
	const answer = await json(address, `/api/runs/${idSegment(run.id)}/config-revisions`, DRY, signal);
	if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the run's versions");
	if (textOf(answer.run_dir, 4096) !== run.dir) throw new BackendFailure("otherFolder", "versions of another folder");
	return answer.items.filter(isFields).map((item) => ({
		...{ id: textOf(item.revision_id, 100), at: textOf(item.created_at, 40), source: textOf(item.source, 60) },
	}));
}

export async function readRunVersion(address: string, run: RunRef, id: string, signal: AbortSignal): Promise<string> {
	const path = `/api/runs/${idSegment(run.id)}/config-revisions/${encodeURIComponent(id)}`;
	const answer = await json(address, path, DRY, signal);
	if (!isFields(answer) || typeof answer.config !== "string") throw bad("the version");
	return answer.config;
}

const resumePath = (run: RunRef) => `/api/runs/${idSegment(run.id)}/resume`;
const bodyOf = (run: RunRef, from: Entry, yaml: string | null) => ({
	from_phase: from,
	run_dir: run.dir,
	// Without a text the backend leaves the run's config as it is.
	...(yaml === null ? {} : { config_yaml: yaml }),
});

/** Asks whether `run` can be resumed so; rejects with the backend's refusal. It writes nothing (`runs_routes.cpp`). */
export async function checkResume(
	address: string,
	run: RunRef,
	from: Entry,
	yaml: string | null,
	signal: AbortSignal,
): Promise<void> {
	const answer = await json(address, resumePath(run), DRY, signal, { ...bodyOf(run, from, yaml), dry_run: true });
	if (!isFields(answer) || answer.dry_run !== true || answer.feasible !== true) throw bad("the dry run");
	if (textOf(answer.run_dir, 4096) !== run.dir) throw new BackendFailure("otherFolder", "a dry run of another folder");
}

/** Resumes `run`: the backend replaces its config with `yaml` and starts the runner. Answers the job. */
export async function resumeRun(
	address: string,
	run: RunRef,
	from: Entry,
	yaml: string | null,
	signal: AbortSignal,
	claim: Fields = {},
): Promise<string> {
	const answer = await json(address, resumePath(run), SEND, signal, { ...bodyOf(run, from, yaml), ...claim });
	const job = isFields(answer) && answer.run_id === run.id ? textOf(answer.job_id, 200) : "";
	if (job === "") throw bad("the resume");
	return job;
}

/**
 * The process that computes `run` without a job of the backend's, as after the backend was started anew; undefined
 * without one. A dry run asks for it: only a backend that tells processes apart by their folder answers so, and only
 * such a one may be asked for `stopProcess` (tile_compile 2586eb6a brought both).
 */
export async function findProcess(address: string, run: RunRef, signal: AbortSignal): Promise<number | undefined> {
	const [from] = await readEntries(address, signal);
	if (from === undefined) return undefined;
	try {
		await checkResume(address, run, from, null, signal);
	} catch (error) {
		if (!(error instanceof BackendFailure) || error.answer === undefined) throw error;
		const { code, reason, details } = error.answer;
		const isIts = code === "RUN_ACTIVE" && reason === "process_running" && textOf(details?.run_dir, 4096) === run.dir;
		return isIts ? (numberOf(details?.pid) ?? undefined) : undefined;
	}
	return undefined;
}

/**
 * Ends what works in exactly the run's folder. Only after `findProcess` found it: a backend from before ends whatever
 * process has the id or the folder as a part of its command line.
 */
export async function stopProcess(address: string, run: RunRef, signal: AbortSignal): Promise<void> {
	const path = `/api/runs/${idSegment(run.id)}/stop`;
	const answer = await json(address, path, SMALL, signal, { run_dir: run.dir });
	if (isFields(answer) && answer.ok === true) return;
	// Its answer to a run that isn't active is a no with the status of a yes.
	const code = isFields(answer) ? textOf(answer.reason, 80) : "";
	if (code === "") throw bad("the stop");
	const words = textOf(fieldsAt(answer).message, 600) || code;
	throw new BackendFailure("refused", "nothing was stopped", { status: 409, code, words });
}

/** Ends the job `id` and no other (`jobs_routes.cpp`). */
export async function cancelJob(address: string, id: string, signal: AbortSignal): Promise<void> {
	const answer = await json(address, `/api/jobs/${encodeURIComponent(id)}/cancel`, SMALL, signal, {});
	if (!isFields(answer) || answer.ok !== true) throw bad("the end of a job");
}
