// A run's protocol out of its log and what was asked of the backend: errors and warnings by kind, and the run's course
// with one step per phase.
import type { RunRef } from "../contract.ts";
import type { Case, Ending, Group, Protocol, Step } from "../protocol.ts";
import { errorOf, isBadEnd, isBadPhase, timeOf } from "../reason.ts";
import { type Item, idOf, type Log } from "./event-log.ts";
import { type Fields, fieldsAt, numberOf, textOf } from "./parse.ts";
import { plain } from "./plain.ts";
import type { Asked, RunTrace } from "./traces.ts";

/** The most cases sent of one kind, kinds, and steps: the last ones. Their numbers stay whole. */
const CASES = 200;
const KINDS = 200;
const STEPS = 1000;

/** A text of an event as plain text: what a run writes isn't checked by anyone. */
const said = (event: Fields, key: string, max: number): string => plain(textOf(event[key], max));

/** What `rawEvent` finds an event of the backend by. */
export const askedId = ({ seq }: Asked): string => `asked-${seq}`;

export function protocolOf(props: {
	readonly run: RunRef;
	readonly log: Log;
	readonly trace: RunTrace | undefined;
	/** Whether the run is over: a phase without an end broke off then. */
	readonly over: boolean;
	readonly ending: Ending | null;
}): Protocol {
	const { run, log, trace, over, ending } = props;
	const errors: Case[] = [];
	const warnings: Case[] = [];
	/** The phase that ran as an event without one came. */
	let running = "";
	for (const item of log.items) {
		const { type, phase, event, raw } = item;
		if (type === "phase_start") running = phase;
		const failed = type === "error" || isBadEnd(item) || isBadPhase(item) || isBadDownstream(item);
		if (failed || type === "warning") {
			const text = errorOf(event) || said(event, "status", 200) || type;
			(failed ? errors : warnings).push({ raw: idOf(raw), at: textOf(event.ts, 40), phase: phase || running, text });
		}
		if (type === "phase_end" && phase === running) running = "";
	}
	return {
		run: { id: run.id, dir: run.dir },
		errors: grouped(errors),
		warnings: grouped(warnings),
		errorCount: errors.length,
		warningCount: warnings.length,
		steps: stepsOf(log, trace, over, ending).slice(-STEPS),
		cut: log.cut,
		ending,
	};
}

const isBadDownstream = ({ type, event }: Item) => type === "downstream_end" && event.success === false;

// What differs between messages of one kind: paths and file names, and numbers.
const NAMES = /(?:[\w.~-]*\/)+[\w.*~-]*|\b[\w-]+\.(?:fits?|fts|json|ya?ml|csv|xml|log)\b/gi;
const NUMBERS = /[-+]?\d+(?:[.,]\d+)*(?:e[-+]?\d+)?/gi;

// Why something happened tells kinds apart, unlike the other values.
const REASON = /\breasons?=([^\s;)]+)/;

/**
 * What messages of one kind have in common: the words before the first `name=value`, without names and numbers, and
 * the reason they give (`reasons=low_cc`).
 */
export function kindOf(text: string): string {
	const value = text.search(/[\w.]+=/);
	const words = (value > 0 ? text.slice(0, value) : text).replace(NAMES, "…").replace(NUMBERS, "…").trim();
	const reason = value > 0 ? REASON.exec(text)?.[0].replace(/[,.:]+$/, "") : undefined;
	return reason === undefined ? words : `${words.replace(/[\s:;,(]+$/, "")}, ${reason}`;
}

/** `cases` by their kind, in the order the kinds came first. */
export function grouped(cases: readonly Case[]): Group[] {
	const kinds = new Map<string, Case[]>();
	for (const one of cases) {
		const key = kindOf(one.text);
		const same = kinds.get(key);
		if (same === undefined) kinds.set(key, [one]);
		else same.push(one);
	}
	return [...kinds]
		.slice(-KINDS)
		.map(([key, all]) => ({ key, title: titleOf(key, all), count: all.length, cases: all.slice(-CASES) }));
}

function titleOf(key: string, cases: readonly Case[]): string {
	const first = cases[0]!.text;
	return cases.every(({ text }) => text === first) ? first : key.replace(/[\s:;,(]+$/, "");
}

/** A step with the time it stands at among the others. */
type Placed = { step: Step; time: number };

function stepsOf(log: Log, trace: RunTrace | undefined, over: boolean, ending: Ending | null): Step[] {
	const placed: Placed[] = [];
	const open = new Map<string, Placed>();
	let time = 0;
	const add = (step: Step): Placed => {
		const one = { step, time };
		placed.push(one);
		return one;
	};
	/** Phases still open when something new begins broke off. */
	const breakOff = (status = "aborted") => {
		for (const one of open.values()) one.step = { ...one.step, status };
		open.clear();
	};
	const resumes = (trace?.began ?? []).filter(({ kind }) => kind === "resume").map(({ at }) => timeOf(at));
	for (const { type, phase, event, raw } of log.items) {
		const at = textOf(event.ts, 40);
		const before = time;
		// An event without a time stands where it was written.
		time = timeOf(at) || time;
		const id = idOf(raw);
		if (resumes.some((resume) => before < resume - 2000 && time >= resume - 2000)) breakOff();
		if (type === "run_start") {
			breakOff();
			add({ ...blank(id, "start"), at });
		} else if (type === "resume_start") {
			breakOff();
			// The backend's own event of it tells more.
			if (resumes.length === 0) add({ ...blank(id, "resume"), at, phase: said(event, "from_phase", 80) });
		} else if (type === "run_end" || type === "resume_end") {
			const status = said(event, "status", 80);
			const good = event.success === true || fieldsAt(event.payload).success === true;
			add({
				...blank(id, "end"),
				at,
				phase: said(event, "resume_from", 80),
				status: good ? "ok" : "error",
				text: errorOf(event) || (["ok", "error"].includes(status) ? "" : status),
			});
		} else if (type === "phase_start") {
			const last = open.get(phase);
			if (last !== undefined) last.step = { ...last.step, status: "aborted" };
			open.set(phase, add({ ...blank(id, "phase"), at, phase, status: "running" }));
		} else if (type === "phase_progress") {
			const one = open.get(phase) ?? add({ ...blank(id, "phase"), phase, status: "running" });
			open.set(phase, one);
			const progress = numberOf(event.progress);
			one.step = {
				...one.step,
				raw: id,
				progress: progress === null ? null : Math.min(1, Math.max(0, progress)),
				substep: said(event, "substep", 300),
			};
		} else if (type === "phase_end") {
			const one = open.get(phase) ?? add({ ...blank(id, "phase"), phase });
			open.delete(phase);
			const began = timeOf(one.step.at);
			const ended = timeOf(at);
			one.step = {
				...one.step,
				raw: id,
				end: at,
				status: said(event, "status", 60).toLowerCase(),
				seconds: began > 0 && ended >= began ? (ended - began) / 1000 : null,
				text: errorOf(event),
			};
		} else if (type !== "warning" && type !== "error") {
			const step: Step = { ...blank(id, "other"), at, phase, status: said(event, "status", 60), text: type };
			// One that comes for each frame would push out the rest.
			const last = placed.at(-1);
			if (last?.step.kind === "other" && last.step.text === type) placed.pop();
			add(step);
		}
	}
	// The phase may still go on where the backend finds no process.
	if (over) breakOff(ending?.kind === "unseen" ? "unknown" : "aborted");
	for (const asked of [...(trace?.began ?? []), ...(trace?.stops ?? [])]) {
		const step = askedStep(asked, placed);
		if (step !== undefined) insert(placed, { step, time: timeOf(asked.at) });
	}
	// The process's own end, where the log has none.
	const { exitCode = null, at = "", atLast = true, kind = "" } = ending ?? {};
	if (exitCode !== null && !atLast && ending?.source !== "runEnd" && ending?.source !== "resumeEnd") {
		const id = "exit";
		// Of a stopped run only the request has a time.
		const when = kind === "stopped" ? "" : at;
		placed.push({ step: { ...blank(id, "exit"), raw: "", at: when, status: kind, text: String(exitCode) }, time });
	}
	return placed.map(({ step }) => step);
}

const blank = (id: string, kind: Step["kind"]): Step => ({
	...{
		id,
		raw: id,
		kind,
		at: "",
		end: "",
		phase: "",
		status: "",
		seconds: null,
		progress: null,
		substep: "",
		text: "",
	},
});

/** What was asked of the backend as a step; a start only where the log has none. */
function askedStep(asked: Asked, placed: readonly Placed[]): Step | undefined {
	const id = askedId(asked);
	const { kind, at, fromPhase } = asked;
	if (kind === "resume") return { ...blank(id, "resume"), at, phase: fromPhase };
	if (kind === "stop" || kind === "cancel") {
		// Processes ended without a job are noted twice.
		const twice = placed.some(({ step }) => step.kind === "stop" && step.at === at);
		return twice ? undefined : { ...blank(id, "stop"), at };
	}
	return placed.some(({ step }) => step.kind === "start") ? undefined : { ...blank(id, "start"), at };
}

/** Puts `one` behind all that began before it. */
function insert(placed: Placed[], one: Placed): void {
	const after = placed.findIndex(({ time }) => time > one.time);
	placed.splice(after === -1 ? placed.length : after, 0, one);
}
