// Why a run ended without a result, put together from what the backend still has of it. The sources count in this order:
//
// 1. the log: a `run_end` or `resume_end` without success, a phase that ended with an error, an `error` event;
// 2. the job, when it is of the last attempt: that it was cancelled, and its exit code;
// 3. a stop asked of the backend that the run didn't go on after;
// 4. the run's status.
//
// Only what one of them proves is told; in doubt there is no reason. An error the run went on after is none of its end.
// An exit code is a number with the name of its signal. A job's error, and with it the one of the run's status, is the
// beginning of what the process wrote to stderr: it is shown as that and never as the reason.
import type { Item, Log } from "./backend/event-log.ts";
import { type Fields, fieldsAt, numberOf, textOf } from "./backend/parse.ts";
import { plain } from "./backend/plain.ts";
import { endedBefore, type FoundJob, type Job, type RunTrace } from "./backend/traces.ts";
import type { RunRef } from "./contract.ts";
import type { Ending, ReasonSource, Silent } from "./protocol.ts";

/** What is known of a run that is over. A part that could not be read is undefined. */
export type Known = {
	readonly run: RunRef;
	/** The run's status word and its error, from its connection. */
	readonly status: { readonly status: string; readonly reason: string } | undefined;
	readonly log: Log | undefined;
	readonly trace: RunTrace | undefined;
	readonly job: FoundJob;
};

export const timeOf = (at: string): number => {
	const time = Date.parse(at);
	return Number.isNaN(time) ? 0 : time;
};
const at = ({ event }: Item): string => textOf(event.ts, 40);

/** What an event says went wrong, `""` when nothing. */
export function errorOf(event: Fields): string {
	const payload = fieldsAt(event.payload);
	return (
		[event.message, event.error, event.reason, payload.message, payload.error, payload.reason]
			.map((said) => plain(textOf(said, 2000)).trim())
			.find(Boolean) ?? ""
	);
}

const succeeded = (event: Fields): boolean => event.success === true || fieldsAt(event.payload).success === true;
export const isEnd = ({ type }: Item): boolean => type === "run_end" || type === "resume_end";
export const isBadEnd = (item: Item): boolean => isEnd(item) && !succeeded(item.event);
/** A phase's end that is none by its status; unlike a skipped one, whose reason is no error. */
export const isBadPhase = ({ type, event }: Item): boolean =>
	type === "phase_end" && !["ok", "skipped", "completed", "done"].includes(textOf(event.status, 40).toLowerCase());

/** Status words that name no cause by themselves. */
const PLAIN = new Set(["", "error", "failed", "aborted", "cancelled", "unknown"]);
/** How long a process may go on after a stop: the backend kills it when it is still there after some 3 s. */
const STOPPING_MS = 5000;

/** The backend notes a resume just after it began it: what the runner wrote by then is of the resume. */
const NOTED_MS = 2000;

/** The events of the run's last attempt: since `since`, its last start in the log, and the end of the one before. */
export function lastAttempt(items: readonly Item[], since: number): readonly Item[] {
	const from = since === 0 ? 0 : items.findIndex((item) => timeOf(at(item)) >= since);
	if (from === -1) return [];
	const start = items.findLastIndex(({ type }) => type === "run_start" || type === "resume_start");
	// A resume writes no start of its own: what follows an end is a new attempt.
	const last = items.findLastIndex(({ type }) => type.startsWith("phase_"));
	const end = items.findLastIndex((item, n) => isEnd(item) && n < last);
	return items.slice(Math.max(from, start, end + 1));
}

/** Why `known`'s run ended without a result; null when it has one, or goes on. */
export function endingOf(known: Known): Ending | null {
	const { run, log, trace } = known;
	const status = known.status?.status ?? "";
	if (status === "running" || status === "pending") return null;
	const last = log?.last;
	const lastAt = last === undefined ? "" : at(last);
	/** Whether the log went on after something that ended the run then. */
	const wentOn = (time: string) => time !== "" && timeOf(lastAt) > timeOf(time) + STOPPING_MS;

	// A run resumed on the command line has no job of the backend's: the one found is of an attempt before.
	const found = typeof known.job === "string" ? undefined : known.job;
	const old = found !== undefined && wentOn(found.endedAt);
	const job = old ? undefined : found;
	const began = trace?.began.at(-1);
	const resumed = began?.kind === "resume" || (job?.fromPhase ?? "") !== "";
	// A resume of this id in a folder nobody can tell any more may be this run's: an older stop then proves nothing.
	const from = Math.max(began?.seq ?? 0, trace?.unclear?.at(-1)?.seq ?? 0);
	const stops = (trace?.stops ?? []).filter(({ seq }) => seq > from);
	const stop = stops.find((one) => !wentOn(one.at) && !(job !== undefined && endedBefore(job, one)));
	const since = Math.max(
		began?.kind === "resume" ? timeOf(began.at) - NOTED_MS : 0,
		timeOf(job?.startedAt ?? ""),
		old ? timeOf(found.endedAt) : 0,
		...stops.filter((one) => wentOn(one.at)).map((one) => timeOf(one.at)),
	);
	const items = lastAttempt(log?.items ?? [], since);

	const end = items.findLast(isEnd);
	if (end !== undefined && !isBadEnd(end)) return null;
	const stopped =
		(stop !== undefined && (end === undefined || timeOf(stop.at) <= timeOf(at(end)))) || job?.state === "cancelled";
	// The backend calls a run completed that has a result, also when a later resume of it came to nothing.
	if (status === "completed" && !(resumed && (stopped || job?.state === "error" || end !== undefined))) return null;

	const phaseEnd = lastWord(items, isBadPhase);
	const errorEvent = lastWord(items, ({ type }) => type === "error");
	const said: readonly (readonly [ReasonSource, string, string])[] = [
		[end?.type === "resume_end" ? "resumeEnd" : "runEnd", end === undefined ? "" : endText(end), end ? at(end) : ""],
		["phaseEnd", phaseEnd === undefined ? "" : errorOf(phaseEnd.event), phaseEnd ? at(phaseEnd) : ""],
		["errorEvent", errorEvent === undefined ? "" : errorOf(errorEvent.event), errorEvent ? at(errorEvent) : ""],
	];
	const [source, reason, saidAt] = said.find(([, words]) => words !== "") ?? ["none", "", ""];

	// The backend takes this word from a job it finds by the run's id alone: it counts only while the job isn't known.
	const word = known.job === "unread" && (trace?.unclear ?? []).length === 0 ? status : "";
	const byStatus = word === "cancelled" || word === "stopped";
	const kind: Ending["kind"] =
		stopped || (byStatus && end === undefined)
			? "stopped"
			: end !== undefined || phaseEnd !== undefined || errorEvent !== undefined
				? "failed"
				: job?.state === "error"
					? "vanished"
					: status === "aborted"
						? "unseen"
						: word === "failed" || word === "error"
							? "failed"
							: "unknown";
	const endedAt = stopped
		? (stop?.at ?? job?.endedAt ?? "")
		: end !== undefined
			? at(end)
			: saidAt || (job?.endedAt ?? "");
	// Without the job its error is still in the run's status.
	const start = known.job === "unread" ? plain(known.status?.reason ?? "").trim() : "";

	return {
		run: { id: run.id, dir: run.dir },
		kind,
		resumed,
		at: endedAt || lastAt,
		atLast: endedAt === "" && lastAt !== "",
		...placeOf(items, job),
		reason,
		source:
			source !== "none" || kind !== "stopped"
				? source
				: stop !== undefined
					? "stopEvent"
					: stopped
						? "job"
						: "status",
		stopAt: stopped ? (stop?.at ?? "") : "",
		exitCode: job?.exitCode ?? null,
		stderr: job?.stderr || start,
		stderrPart: job !== undefined ? job.stderrPart : start === "" ? "whole" : "start",
		last: last === undefined ? null : { at: lastAt, type: last.type, phase: last.phase },
		silent: silentOf(known, end, old, stop !== undefined),
	};
}

/** The last event that `is`, unless the run went on after it: then it isn't what ended the run. */
function lastWord(items: readonly Item[], is: (item: Item) => boolean): Item | undefined {
	const at = items.findLastIndex(is);
	const wentOn = items
		.slice(at + 1)
		.some((item) => item.type === "phase_start" || item.type === "phase_progress" || endedWell(item));
	return at === -1 || wentOn ? undefined : items[at];
}
const endedWell = (item: Item) => item.type === "phase_end" && !isBadPhase(item);

/** An end's words, or its status where that names a cause (`insufficient_disk_space`). */
function endText({ event }: Item): string {
	const status = plain(textOf(event.status, 200));
	return errorOf(event) || (PLAIN.has(status.toLowerCase()) ? "" : status);
}

/** The phase the attempt was in as it ended, or the one before it, with how far that was. */
function placeOf(
	items: readonly Item[],
	job: Job | undefined,
): { phase: string; between: boolean; progress: number | null } {
	const last = items.findLast(({ type, phase }) => type.startsWith("phase_") && phase !== "");
	// A resume that ended before it wrote anything: it was asked to begin there.
	if (last === undefined) return { phase: job?.fromPhase ?? "", between: false, progress: null };
	const { phase } = last;
	const start = items.findLastIndex((item) => item.type === "phase_start" && item.phase === phase);
	const progress = items.slice(start + 1).findLast((item) => item.type === "phase_progress" && item.phase === phase);
	const share = numberOf(progress?.event.progress);
	return {
		phase,
		between: endedWell(last),
		progress: share === null ? null : Math.min(1, Math.max(0, share)),
	};
}

function silentOf({ status, log, trace, job }: Known, end: Item | undefined, old: boolean, stop: boolean): Silent[] {
	const silent: Silent[] = [];
	if (log === undefined) silent.push("logUnread");
	else if (end === undefined) silent.push("logNoEnd");
	if (old) silent.push("jobOld");
	else if (job === "none") silent.push("jobNone");
	else if (job === "unread") silent.push("jobUnread");
	if (trace === undefined) silent.push("stopUnread");
	else if (trace.stops.length === 0) silent.push("stopNone");
	else if (!stop) silent.push("stopOld");
	if (status === undefined) silent.push("statusUnread");
	else silent.push("statusNone");
	return silent;
}
