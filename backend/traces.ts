// What the backend itself remembers of a run besides the run's log: its jobs, gone with a restart, and the list of what
// was asked of it, which it keeps in a file. Both routes only read (`jobs_routes.cpp`, `app_state_routes.cpp`).
import type { RunRef } from "../contract.ts";
import { BackendFailure, isAway } from "./failure.ts";
import { json, type Limits, MIB } from "./http.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "./parse.ts";
import { plain, tailOf } from "./plain.ts";

// A job holds its process's output, up to 128 KiB each way; a queue's holds that of all its runs.
const JOB: Limits = { ms: 20_000, bytes: 16 * MIB };
const JOBS: Limits = { ms: 30_000, bytes: 24 * MIB };
const EVENTS: Limits = { ms: 20_000, bytes: 16 * MIB };
/** The jobs looked through when no event names the run's one: its newest. */
const JOBS_LISTED = 20;
/** For how long the list of jobs is good: several runs are looked up one after the other. */
const JOBS_MS = 5000;
/** The backend keeps this many events. */
const EVENTS_KEPT = 5000;

/** Something asked of the backend that concerns a run. */
export type Asked = {
	readonly seq: number;
	readonly at: string;
	readonly kind: "start" | "queue" | "resume" | "stop" | "cancel" | "delete";
	readonly run: string;
	/** `""` where the event names none. */
	readonly dir: string;
	readonly runsDir: string;
	readonly fromPhase: string;
	readonly job: string;
	/** The kind of job a `cancel` ended. */
	readonly jobType: string;
	/** The jobs a stop ended. */
	readonly stopped: readonly string[];
	readonly raw: string;
};

/** The kinds of job that compute a run, a queue's among them. */
const RUN_JOB = /^(run|resume$)/;

const KINDS: Readonly<Record<string, Asked["kind"]>> = {
	"run.start": "start",
	"run.start.queue": "queue",
	"run.resume": "resume",
	"run.stop": "stop",
	"run.stop.orphan": "stop",
	"job.cancel": "cancel",
	"run.delete": "delete",
};

export type Job = {
	readonly id: string;
	readonly state: string;
	readonly exitCode: number | null;
	readonly error: string;
	readonly startedAt: string;
	readonly endedAt: string;
	readonly fromPhase: string;
	readonly stderr: string;
	readonly stderrPart: "whole" | "end" | "head" | "start";
};
export type FoundJob = Job | "none" | "unread";

/** What was asked of one run, in its order. */
export type RunTrace = {
	/** Its starts and resumes. */
	readonly began: readonly Asked[];
	readonly stops: readonly Asked[];
	/** Resumes of a run of its id that may be in another folder. */
	readonly unclear?: readonly Asked[];
	/** The stops that name only the queue the run was in: whether it still ran, its job has to tell. */
	readonly ofQueue?: readonly Asked[];
};

/** The number of the last thing asked of the run, 0 when nothing was. */
export const newest = ({ began, stops, unclear = [] }: RunTrace): number =>
	Math.max(0, ...[...began, ...stops, ...unclear].map(({ seq }) => seq));

export function askedOf(item: unknown): Asked | undefined {
	const event = fieldsAt(item);
	const kind = Object.hasOwn(KINDS, textOf(event.event, 80)) ? KINDS[textOf(event.event, 80)] : undefined;
	const seq = numberOf(event.seq);
	if (kind === undefined || seq === null) return undefined;
	const payload = fieldsAt(event.payload);
	return {
		seq,
		kind,
		at: textOf(event.ts, 40),
		run: textOf(event.run_id, 1024),
		dir: textOf(payload.run_dir, 4096),
		runsDir: textOf(payload.runs_dir, 4096),
		fromPhase: plain(textOf(payload.from_phase, 80)).toUpperCase(),
		job: textOf(event.job_id, 200),
		jobType: textOf(payload.job_type, 80),
		stopped: listOf(payload.cancelled_jobs).map((job) => textOf(job, 200)),
		raw: JSON.stringify(event),
	};
}

const joinedDir = (runsDir: string, id: string) => `${runsDir.replace(/\/+$/, "")}/${id}`;
const parentOf = (id: string) => id.slice(0, Math.max(0, id.lastIndexOf("/")));

/**
 * What of `asked` is of `run`. A resume and a queue name no folder: `owned` says by their job whether they are the
 * run's, and where the job is gone they are when `alone`, that is when no other known run has the id.
 * A stop's folder alone says nothing: the backend may name the folder of the run it had open before. A stop counts when
 * it ended one of the run's jobs, or names both the run's id and its folder.
 */
export function traceOf(
	asked: readonly Asked[],
	run: RunRef,
	alone: boolean,
	owned: ReadonlyMap<string, boolean> = new Map(),
): RunTrace {
	const maybe = asked.filter((one) => isMaybeOf(one, run));
	const began = asked.filter((one) => {
		if (one.kind === "start" && one.run === run.id) {
			return one.runsDir === "" ? alone : joinedDir(one.runsDir, one.run) === run.dir;
		}
		return isMaybeOf(one, run) && (owned.get(one.job) ?? alone);
	});
	const jobs = new Set(began.map(({ job }) => job).filter(Boolean));
	const queues = new Set(began.filter(({ kind }) => kind === "queue").map(({ job }) => job));
	const names = ({ run: id, dir }: Asked) => id === run.id && dir === run.dir;
	const stops = asked.filter((one) => {
		// A queue's run has a job of its own that no event names: what ends it names the run's id and no folder.
		if (one.kind === "cancel") return jobs.has(one.job) || (alone && one.run === run.id && RUN_JOB.test(one.jobType));
		return one.kind === "stop" && (one.stopped.some((job) => jobs.has(job)) || names(one));
	});
	const ofQueue = stops.filter((one) => {
		const ended = one.kind === "cancel" ? [one.job] : one.stopped;
		return !names(one) && !ended.some((job) => jobs.has(job) && !queues.has(job));
	});
	return { began, stops, unclear: alone ? [] : maybe.filter(({ job }) => !owned.has(job)), ofQueue };
}

/** Whether `asked` began a run of `run`'s id, in a folder it doesn't name. */
const isMaybeOf = ({ kind, run: id }: Asked, run: RunRef): boolean =>
	kind === "resume" ? id === run.id : kind === "queue" && parentOf(run.id) !== "" && parentOf(id) === parentOf(run.id);

/** `trace` without the stops of a queue that ended `run`'s job no more, or whose job can't tell. */
export function settledTrace(trace: RunTrace, job: FoundJob): RunTrace {
	const { stops, ofQueue = [] } = trace;
	const counts = (stop: Asked) => typeof job !== "string" && !endedBefore(job, stop);
	return { ...trace, stops: stops.filter((stop) => !ofQueue.includes(stop) || counts(stop)) };
}

/** Whether `job` had ended by itself when `stop` was asked for. */
export const endedBefore = (job: Job, stop: Asked): boolean =>
	job.state !== "cancelled" && job.endedAt !== "" && Date.parse(job.endedAt) < Date.parse(stop.at);

/** What the backend writes as a job's error when the process said nothing. */
const ONLY_CODE = /^exit -?\d+$/;

/** The job in an answer, without its output but the end of stderr. */
export function jobOf(answer: Fields): Job {
	const data = fieldsAt(answer.data);
	const stderr = textOf(data.stderr, 1024 * 1024);
	const lost = data.stderr_truncated === true;
	const tail = tailOf(stderr);
	// The backend makes a job's error of the first characters of its stderr (`subprocess_manager.cpp`).
	const error = plain(textOf(answer.error, 2000)).trim();
	const start = tail.text === "" && !ONLY_CODE.test(error) ? error : "";
	return {
		id: textOf(answer.job_id, 200),
		state: textOf(answer.state, 40).toLowerCase(),
		exitCode: numberOf(answer.exit_code) ?? numberOf(data.exit_code),
		error,
		startedAt: textOf(answer.started_at, 40),
		endedAt: textOf(answer.ended_at, 40),
		fromPhase: plain(textOf(data.from_phase, 80)).toUpperCase(),
		stderr: tail.text || start,
		stderrPart: start !== "" ? "start" : lost ? "head" : tail.cut ? "end" : "whole",
	};
}

export const isRunJob = (answer: Fields) => RUN_JOB.test(textOf(answer.type, 80));

/** Whether a job's answer is of `run`: its id and its folder. `undefined`: it names no folder. */
export function isOf(answer: Fields, run: RunRef): boolean | undefined {
	const data = fieldsAt(answer.data);
	if (!isRunJob(answer) || (textOf(data.run_id, 1024) || textOf(answer.run_id, 1024)) !== run.id) return false;
	const dir = textOf(data.run_dir, 4096);
	const runsDir = textOf(data.runs_dir, 4096);
	if (dir !== "") return dir === run.dir;
	return runsDir === "" ? undefined : joinedDir(runsDir, run.id) === run.dir;
}

/** The job a queue ran `run` in, `""` when it isn't in the queue. */
export function queuedJob(answer: Fields, run: RunRef): string {
	const data = fieldsAt(answer.data);
	if (textOf(answer.type, 80) !== "run_queue") return "";
	if (joinedDir(textOf(data.runs_dir, 4096), run.id) !== run.dir) return "";
	const item = listOf(data.queue).find((one) => textOf(fieldsAt(one).run_id, 1024) === run.id);
	return textOf(fieldsAt(item).job_id, 200);
}

/** The newest of `answers` (the newest first) that is `run`'s. */
export function jobAmong(answers: readonly unknown[], run: RunRef): Job | "none" {
	const jobs = answers.filter(isFields);
	const queued = new Set(jobs.map((answer) => queuedJob(answer, run)).filter(Boolean));
	const found = jobs.find((answer) => isOf(answer, run) ?? queued.has(textOf(answer.job_id, 200)));
	return found === undefined || textOf(found.type, 80) === "run_queue" ? "none" : jobOf(found);
}

/** The backend's own memory, read when asked: the events once and then only what came since. */
export class Traces {
	readonly #address: string;
	#asked: Asked[] = [];
	/** The last event read; undefined before the first read. */
	#seq: number | undefined;
	#reading: Promise<readonly Asked[]> | undefined;
	/** Whose a job is, by the run and the job; undefined for one that is gone. */
	readonly #owned = new Map<string, boolean | undefined>();
	#jobs: { readonly at: number; readonly items: readonly unknown[] } | undefined;

	constructor(address: string) {
		this.#address = address;
	}

	/** What was asked of the backend, up to now. */
	asked(signal: AbortSignal): Promise<readonly Asked[]> {
		// Asks meanwhile share the read.
		this.#reading ??= this.#read(signal).finally(() => {
			this.#reading = undefined;
		});
		return this.#reading;
	}

	async #read(signal: AbortSignal): Promise<readonly Asked[]> {
		if (this.#seq === undefined) {
			// Counted from the first event ever: without this the answer would be the oldest ones.
			const { latest } = await this.#events(0, 1, signal);
			this.#seq = Math.max(0, latest - EVENTS_KEPT);
		}
		const { items, latest, last } = await this.#events(this.#seq, EVENTS_KEPT, signal);
		if (latest < this.#seq) {
			// Its file was removed: it counts from the start again.
			this.#seq = undefined;
			this.#asked = [];
			return this.#asked;
		}
		// Not `latest`: what the backend noted as it answered isn't in the answer.
		this.#seq = Math.max(this.#seq, last);
		const news = items.flatMap((item) => askedOf(item) ?? []);
		if (news.length > 0) this.#asked = [...this.#asked, ...news].slice(-EVENTS_KEPT);
		return this.#asked;
	}

	async #events(after: number, limit: number, signal: AbortSignal) {
		const path = `/api/app/ui-events?${new URLSearchParams({ after_seq: String(after), limit: String(limit) })}`;
		const answer = fieldsAt(await json(this.#address, path, EVENTS, signal));
		const latest = numberOf(answer.latest_seq);
		if (latest === null || !Array.isArray(answer.items)) {
			throw new BackendFailure("badAnswer", "the backend's events are not as expected");
		}
		const items = answer.items as unknown[];
		return { items, latest, last: numberOf(fieldsAt(items.at(-1)).seq) ?? 0 };
	}

	/** Which of the jobs that began a run of `run`'s id are its own. One the backend has no more isn't in the answer. */
	async owned(asked: readonly Asked[], run: RunRef, signal: AbortSignal): Promise<ReadonlyMap<string, boolean>> {
		const owned = new Map<string, boolean>();
		for (const { job } of asked.filter((one) => one.job !== "" && isMaybeOf(one, run))) {
			const key = JSON.stringify([run.id, run.dir, job]);
			if (!this.#owned.has(key)) {
				try {
					const answer = await this.#job(job, signal);
					const own = answer && (isOf(answer, run) === true || queuedJob(answer, run) !== "");
					// A job that is gone doesn't come back.
					this.#owned.set(key, own);
				} catch (error) {
					if (isAway(error) || signal.aborted) throw error;
				}
			}
			const own = this.#owned.get(key);
			if (own !== undefined) owned.set(job, own);
		}
		return owned;
	}

	/** The job of the run's last attempt. Throws only when the backend is away. */
	async job(run: RunRef, { began }: RunTrace, signal: AbortSignal): Promise<FoundJob> {
		try {
			const last = began.findLast(({ job }) => job !== "");
			if (last === undefined) return jobAmong(await this.#listed(signal), run);
			const answer = await this.#job(last.job, signal);
			if (answer === undefined) return "none";
			const child = queuedJob(answer, run);
			if (child !== "") {
				const queued = await this.#job(child, signal);
				return queued === undefined || isOf(queued, run) === false ? "none" : jobOf(queued);
			}
			return isOf(answer, run) === true ? jobOf(answer) : "none";
		} catch (error) {
			if (isAway(error) || signal.aborted) throw error;
			return "unread";
		}
	}

	async #listed(signal: AbortSignal): Promise<readonly unknown[]> {
		if (this.#jobs === undefined || Date.now() - this.#jobs.at > JOBS_MS) {
			const answer = fieldsAt(await json(this.#address, `/api/jobs?limit=${JOBS_LISTED}`, JOBS, signal));
			this.#jobs = { at: Date.now(), items: listOf(answer.items) };
		}
		return this.#jobs.items;
	}

	async #job(id: string, signal: AbortSignal): Promise<Fields | undefined> {
		try {
			return fieldsAt(await json(this.#address, `/api/jobs/${encodeURIComponent(id)}`, JOB, signal));
		} catch (error) {
			if (error instanceof BackendFailure && error.answer?.status === 404) return undefined;
			throw error;
		}
	}
}
