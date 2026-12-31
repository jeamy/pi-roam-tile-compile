// A run's protocol and its ending, put together from the log, the run's status and what the backend remembers.
import type { RunRef } from "../contract.ts";
import type { Ending, Protocol } from "../protocol.ts";
import { endingOf, timeOf } from "../reason.ts";
import { type EventLog, idOf, NO_LOG } from "./event-log.ts";
import { BackendFailure, isAway } from "./failure.ts";
import { askedId, protocolOf } from "./history.ts";
import { type Asked, type FoundJob, newest, type RunTrace, settledTrace, Traces, traceOf } from "./traces.ts";

export type Recorded = {
	readonly protocol: Protocol;
	readonly ending: Ending | null;
	/** The backend knows no process of the run, but its log grows: it runs where the backend doesn't look. */
	readonly goesOn: boolean;
	/** The resume the run was begun with last, null when it was started last. */
	readonly resume: Resumed | null;
	/** The number of the last thing asked of the run, 0 when nothing was. */
	readonly seq: number;
	/** The backend was away for a part of it, which is worth another read. */
	readonly away: BackendFailure | undefined;
	/** The run was stopped and its process hasn't ended yet: its exit code is still to come. */
	readonly pending: boolean;
};
export type Resumed = { readonly at: string; readonly from: string };
/** What was asked of the backend, undefined when it refuses to tell. */
export type AskedNow = readonly Asked[] | undefined;

/** A raw event larger than this is cut: it is there to be read. */
const RAW_CHARS = 64 * 1024;
const NOTHING: RunTrace = { began: [], stops: [] };

export class Records {
	readonly #traces: Traces;
	/** Whether no other known run has this one's id. */
	readonly #alone: (run: RunRef) => boolean;
	/** For how long after its last entry a log counts as one that grows. */
	readonly #quietMs: number;
	/** The last entry of the logs of runs without a process, and when a new one was seen here. */
	readonly #grown = new Map<string, { readonly raw: string; readonly at: number }>();

	constructor(address: string, quietMs: number, alone: (run: RunRef) => boolean) {
		this.#traces = new Traces(address);
		this.#quietMs = quietMs;
		this.#alone = alone;
	}

	/** Throws when the backend is away. */
	async asked(signal: AbortSignal): Promise<AskedNow> {
		try {
			return await this.#traces.asked(signal);
		} catch (error) {
			if (signal.aborted || isAway(error)) throw error;
			return undefined;
		}
	}

	async #trace(run: RunRef, asked: readonly Asked[], signal: AbortSignal): Promise<RunTrace> {
		return traceOf(asked, run, this.#alone(run), await this.#traces.owned(asked, run, signal));
	}

	/** The number of the last thing asked of `run`, and when someone resumed it last (`""`: nobody did). */
	async lastAsked(run: RunRef, asked: AskedNow, signal: AbortSignal): Promise<{ seq: number; resumedAt: string }> {
		const trace = asked === undefined ? NOTHING : await this.#trace(run, asked, signal);
		const resumedAt = trace.began.findLast(({ kind }) => kind === "resume")?.at ?? "";
		return { seq: newest(trace), resumedAt };
	}

	/**
	 * `status`: the run's own word and error, undefined when it could not be read; `log` undefined likewise. `known`:
	 * what was asked of the backend, where the caller has it already.
	 */
	async of(
		run: RunRef,
		log: EventLog | undefined,
		status: { readonly status: string; readonly reason: string } | undefined,
		over: boolean,
		signal: AbortSignal,
		known?: { readonly asked: AskedNow },
	): Promise<Recorded> {
		let away: BackendFailure | undefined;
		/** `read`'s answer, undefined for one that failed; that the backend was away is kept. */
		const tried = async <T>(read: () => Promise<T>): Promise<T | undefined> => {
			try {
				return await read();
			} catch (error) {
				if (signal.aborted || !(error instanceof BackendFailure)) throw error;
				if (isAway(error)) away = error;
				return undefined;
			}
		};
		const asked = known === undefined ? await tried(() => this.asked(signal)) : known.asked;
		const all = asked && (await tried(() => this.#trace(run, asked, signal)));
		// A run with a result needs no job, unless a later resume of it came to nothing.
		const last = log?.log.items.findLast(({ type }) => type === "run_end")?.event.ts;
		const resume = all?.began.findLast(({ kind }) => kind === "resume");
		const wanted = over && (status?.status !== "completed" || timeOf(resume?.at ?? "") > timeOf(String(last)));
		let job: FoundJob = "unread";
		if (wanted) job = (await tried(() => this.#traces.job(run, all ?? NOTHING, signal))) ?? "unread";
		const trace = all && settledTrace(all, job);
		const found = wanted ? endingOf({ run, status, log: log?.log, trace, job }) : null;
		const goesOn =
			(found?.kind === "unseen" || found?.kind === "unknown") && log !== undefined && this.#grows(run, log);
		const ending = goesOn ? null : found;
		return {
			protocol: protocolOf({ run, log: log?.log ?? NO_LOG, trace, over: over && !goesOn, ending }),
			ending,
			goesOn,
			resume: resumedOf(all),
			seq: all === undefined ? 0 : newest(all),
			away,
			pending: typeof job !== "string" && job.state === "cancelled" && job.exitCode === null,
		};
	}

	/** Whether `run`'s log was written to lately, by the time in it or by a new entry seen here: clocks may differ. */
	#grows(run: RunRef, { log: { last } }: EventLog): boolean {
		if (last === undefined) return false;
		const key = JSON.stringify([run.id, run.dir]);
		const before = this.#grown.get(key);
		const now = Date.now();
		if (before?.raw !== last.raw) this.#grown.set(key, { raw: last.raw, at: before === undefined ? 0 : now });
		const lately = (time: number) => Math.abs(now - time) < this.#quietMs;
		return lately(this.#grown.get(key)!.at) || lately(timeOf(String(last.event.ts)));
	}

	/** The event `id` names of `run`'s log or of what was asked of `run`, as JSON over several lines, else `""`. */
	async raw(run: RunRef, id: string, log: EventLog, signal: AbortSignal): Promise<string> {
		let found = log.log.items.find(({ raw }) => idOf(raw) === id)?.raw;
		if (found === undefined) {
			const asked = await this.asked(signal);
			const { began, stops } = asked === undefined ? NOTHING : await this.#trace(run, asked, signal);
			found = [...began, ...stops].find((one) => askedId(one) === id)?.raw;
		}
		if (found === undefined) return "";
		const text = JSON.stringify(JSON.parse(found), null, 2).replace(
			HIDDEN,
			(sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, "0")}`,
		);
		return text.length <= RAW_CHARS ? text : `${text.slice(0, RAW_CHARS)}\n…`;
	}
}

function resumedOf(trace: RunTrace | undefined): Resumed | null {
	const last = trace?.began.at(-1);
	return last?.kind === "resume" ? { at: last.at, from: last.fromPhase } : null;
}

// What JSON leaves as it is though nobody sees it, or though it turns the text around it.
const HIDDEN = /[\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
