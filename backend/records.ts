// A run's protocol and its ending, put together from the log, the run's status and what the backend remembers.
import type { RunRef } from "../contract.ts";
import type { Ending, Protocol } from "../protocol.ts";
import { endingOf, timeOf } from "../reason.ts";
import { type EventLog, idOf } from "./event-log.ts";
import { BackendFailure, isAway } from "./failure.ts";
import { askedId, protocolOf } from "./history.ts";
import { isFields } from "./parse.ts";
import { type Asked, type FoundJob, Traces, traceOf } from "./traces.ts";

export type Recorded = {
	readonly protocol: Protocol;
	readonly ending: Ending | null;
	/** The backend was away for a part of it, which is worth another read. */
	readonly away: BackendFailure | undefined;
	/** The run was stopped and its process hasn't ended yet: its exit code is still to come. */
	readonly pending: boolean;
};

/** A raw event larger than this is cut: it is there to be read. */
const RAW_CHARS = 64 * 1024;

export class Records {
	readonly #traces: Traces;
	/** Whether no other known run has this one's id. */
	readonly #alone: (run: RunRef) => boolean;

	constructor(address: string, alone: (run: RunRef) => boolean) {
		this.#traces = new Traces(address);
		this.#alone = alone;
	}

	/** What the backend was asked, undefined when it can't say. */
	async asked(signal: AbortSignal): Promise<readonly Asked[] | undefined> {
		try {
			return await this.#traces.asked(signal);
		} catch (error) {
			if (signal.aborted) throw error;
			return undefined;
		}
	}

	/** When someone resumed `run` after `modified`, when its log was written last; `""` when nobody did. */
	async resumedSince(run: RunRef, modified: string, signal: AbortSignal): Promise<string> {
		const asked = await this.asked(signal);
		if (asked === undefined) return "";
		const { began } = traceOf(asked, run, this.#alone(run));
		return began.findLast(({ kind, at }) => kind === "resume" && timeOf(at) > timeOf(modified))?.at ?? "";
	}

	/** `status`: the run's own word and error, undefined when it could not be read; `log` undefined likewise. */
	async of(
		run: RunRef,
		log: EventLog | undefined,
		status: { readonly status: string; readonly reason: string } | undefined,
		over: boolean,
		signal: AbortSignal,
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
		const asked = await tried(() => this.#traces.asked(signal));
		const trace = asked === undefined ? undefined : traceOf(asked, run, this.#alone(run));
		// A run with a result needs no job, unless a later resume of it came to nothing.
		const last = log?.log.items.findLast(({ type }) => type === "run_end")?.event.ts;
		const resume = trace?.began.findLast(({ kind }) => kind === "resume");
		const wanted = over && (status?.status !== "completed" || timeOf(resume?.at ?? "") > timeOf(String(last)));
		let job: FoundJob = "unread";
		if (wanted)
			job = (await tried(() => this.#traces.job(run, trace ?? { began: [], stops: [] }, signal))) ?? "unread";
		const ending = wanted ? endingOf({ run, status, log: log?.log, trace, job }) : null;
		return {
			protocol: protocolOf({
				run,
				log: log?.log ?? { items: [], last: undefined, cut: false },
				trace,
				over,
				ending,
			}),
			ending,
			away,
			pending: typeof job !== "string" && job.state === "cancelled" && job.exitCode === null,
		};
	}

	/** The event `id` names, as JSON over several lines, `""` when it isn't there. */
	async raw(id: string, log: EventLog | undefined, signal: AbortSignal): Promise<string> {
		const found =
			log?.log.items.find(({ raw }) => idOf(raw) === id)?.raw ??
			(await this.asked(signal))?.find((one) => askedId(one) === id)?.raw;
		if (found === undefined) return "";
		const event: unknown = JSON.parse(found);
		const text = JSON.stringify(isFields(event) ? event : found, null, 2);
		return text.length <= RAW_CHARS ? text : `${text.slice(0, RAW_CHARS)}\n…`;
	}
}
