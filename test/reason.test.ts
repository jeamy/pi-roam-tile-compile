// Why a run ended: each source alone, their order, and what is said when none of them tells.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Item, Log } from "../backend/event-log.ts";
import { phaseOf } from "../backend/parse.ts";
import { plain, tailOf } from "../backend/plain.ts";
import {
	type Asked,
	askedOf,
	type Job,
	jobAmong,
	jobOf,
	type RunTrace,
	settledTrace,
	traceOf,
} from "../backend/traces.ts";
import { endingOf, type Known } from "../reason.ts";

const RUN = { id: "night-1", dir: "/made-up/night-1" };
const at = (minute: number, second = 0) => new Date(Date.UTC(2030, 0, 5, 20, minute, second)).toISOString();

const itemOf = (event: { type: string }): Item => ({
	event,
	raw: JSON.stringify(event),
	type: event.type,
	phase: phaseOf(event),
});
const log = (...events: { type: string; [key: string]: unknown }[]): Log => {
	const items = events.map(itemOf);
	return { items, last: items.at(-1), cut: false };
};
const phase = (type: string, name: string, minute: number, more: object = {}) => ({
	type,
	phase: 3,
	phase_name: name,
	ts: at(minute),
	...more,
});
const START = { type: "run_start", ts: at(0) };
/** A log that stops in a phase at 40 %. */
const BROKEN = log(
	START,
	phase("phase_start", "SCAN_INPUT", 0),
	phase("phase_end", "SCAN_INPUT", 1, { status: "ok" }),
	phase("phase_start", "REGISTRATION", 1),
	phase("phase_progress", "REGISTRATION", 2, { progress: 0.4 }),
);

const job = (more: Partial<Job>): Job => ({
	...{ id: "job_1", state: "error", exitCode: null, error: "", startedAt: at(0), endedAt: at(5), fromPhase: "" },
	...{ stderr: "", stderrPart: "whole" },
	...more,
});
let seq = 0;
const asked = (kind: Asked["kind"], minute: number, more: Partial<Asked> = {}): Asked => ({
	...{
		kind,
		at: at(minute),
		run: RUN.id,
		dir: "",
		runsDir: "",
		fromPhase: "",
		job: "",
		jobType: "",
		stopped: [],
		raw: "{}",
	},
	seq: ++seq,
	...more,
});
const trace = (began: Asked[], stops: Asked[] = []): RunTrace => ({ began, stops });
const NOTHING_ASKED = trace([]);

const ending = (known: Partial<Known>) =>
	endingOf({
		run: RUN,
		status: { status: "aborted", reason: "" },
		log: BROKEN,
		trace: NOTHING_ASKED,
		job: "none",
		...known,
	});

describe("a stopped run", () => {
	it("tells the request, the phase and the exit code", () => {
		const quiet = log(START, phase("phase_start", "SOURCE_QUALITY_MAPS", 1));
		const found = ending({
			status: { status: "cancelled", reason: "" },
			log: quiet,
			job: job({ state: "cancelled", exitCode: 143 }),
			trace: trace([asked("start", 0, { job: "job_1" })], [asked("stop", 4, { stopped: ["job_1"] })]),
		});
		assert.deepEqual(
			[found?.kind, found?.at, found?.atLast, found?.phase, found?.progress, found?.source, found?.exitCode],
			["stopped", at(4), false, "SOURCE_QUALITY_MAPS", null, "stopEvent", 143],
		);
		assert.equal(found?.reason, "");
	});

	it("is still told as stopped once the backend forgot its job, without an exit code", () => {
		const found = ending({ trace: trace([asked("start", 0)], [asked("stop", 4)]) });
		assert.deepEqual([found?.kind, found?.at, found?.exitCode, found?.source], ["stopped", at(4), null, "stopEvent"]);
	});

	it("isn't told as stopped once the same run was started or resumed again after the request", () => {
		for (const kind of ["start", "resume"] as const) {
			const [first, stop, again] = [asked("start", 0), asked("stop", 4), asked(kind, 6)];
			const found = ending({ trace: trace([first, again], [stop]) });
			assert.deepEqual([found?.kind, found?.stopAt], ["unseen", ""], kind);
		}
	});

	it("is told by its job alone when the requests can't be read", () => {
		const found = ending({ trace: undefined, job: job({ state: "cancelled" }) });
		assert.deepEqual([found?.kind, found?.source, found?.at, found?.stopAt], ["stopped", "job", at(5), ""]);
	});

	it("isn't told as stopped when it had failed before the request", () => {
		const failed = log(...BROKEN.items.map(({ event }) => event as { type: string }), {
			...{ type: "run_end", ts: at(3), success: false, status: "error", message: "an invented failure" },
		});
		const found = ending({ log: failed, trace: trace([], [asked("stop", 4)]) });
		assert.deepEqual([found?.kind, found?.stopAt, found?.reason], ["failed", "", "an invented failure"]);
	});
});

describe("a stop the run went on after", () => {
	// Stopped at 10, resumed on the command line at 12, which the backend knows nothing of.
	const resumed = [
		...BROKEN.items.map(({ event }) => event as { type: string }),
		phase("phase_start", "REGISTRATION", 12),
		phase("phase_progress", "REGISTRATION", 25, { progress: 0.7 }),
	];
	const stopped = {
		trace: trace([asked("start", 0, { job: "job_1" })], [asked("stop", 10, { stopped: ["job_1"] })]),
		job: job({ state: "cancelled", exitCode: 143, endedAt: at(10) }),
		status: { status: "cancelled", reason: "" },
	};

	it("is no reason, nor is the job it ended", () => {
		const found = ending({ ...stopped, log: log(...resumed) });
		assert.deepEqual([found?.kind, found?.stopAt, found?.exitCode, found?.source], ["unknown", "", null, "none"]);
		assert.deepEqual([found?.at, found?.atLast, found?.progress], [at(25), true, 0.7]);
		assert.deepEqual(found?.silent.slice(0, 3), ["logNoEnd", "jobOld", "stopOld"]);
		const restarted = { ...stopped, job: "none" as const, status: { status: "aborted", reason: "" } };
		assert.equal(ending({ ...restarted, log: log(...resumed) })?.kind, "unseen");
	});

	it("leaves the resume its own reason", () => {
		const full = { type: "run_end", ts: at(25), success: false, status: "error", message: "disk full" };
		const found = ending({ ...stopped, log: log(...resumed, full) });
		assert.deepEqual([found?.kind, found?.reason, found?.stopAt, found?.exitCode], ["failed", "disk full", "", null]);
		const early = ending({ ...stopped, log: log(...resumed.slice(0, 5), full) });
		assert.deepEqual([early?.kind, early?.reason], ["failed", "disk full"], "also one that began no phase");
	});

	it("still counts while the process takes its seconds to end", () => {
		const late = { ...phase("phase_progress", "REGISTRATION", 10, { progress: 0.5 }), ts: at(10, 3) };
		const found = ending({
			...stopped,
			log: log(...BROKEN.items.map(({ event }) => event as { type: string }), late),
		});
		assert.deepEqual([found?.kind, found?.exitCode], ["stopped", 143]);
	});

	it("is no reason either when a later resume of the same id may be this run's", () => {
		const events = [
			asked("start", 0, { job: "job_1", runsDir: "/made-up" }),
			asked("stop", 4, { stopped: ["job_1"], dir: RUN.dir }),
			asked("resume", 6, { job: "job_2" }),
		];
		const of = (...owned: [string, boolean][]) => ending({ trace: traceOf(events, RUN, false, new Map(owned)) });
		assert.equal(of()?.kind, "unseen");
		assert.equal(of(["job_2", true])?.kind, "unseen");
		assert.equal(of(["job_2", false])?.kind, "stopped", "the resume was of the other folder");
	});

	it("is told of a queue's run whose own job was ended, when the backend has no job left", () => {
		const run = { id: "queue/item-1", dir: "/made-up/queue/item-1" };
		const started = { seq: 1, ts: at(0), event: "run.start.queue", run_id: run.id, job_id: "queue" };
		// As the backend notes a job's end: the run's id and the job's kind, no folder.
		const cancel = { seq: 2, ts: at(9), event: "job.cancel", run_id: run.id, job_id: "child" };
		const events = [started, { ...cancel, payload: { ok: true, job_type: "run" } }].map((one) => askedOf(one)!);
		assert.equal(ending({ run, trace: traceOf(events, run, true), job: "none" })?.kind, "stopped");
		assert.equal(traceOf(events, run, false).stops.length, 0, "another run may have the id");
		assert.equal(traceOf(events, { ...run, id: "queue/item-2" }, true).stops.length, 0);
		const scan = [started, { ...cancel, payload: { job_type: "scan" } }].map((one) => askedOf(one)!);
		assert.equal(traceOf(scan, run, true).stops.length, 0);
	});

	it("is no reason for a run of a queue that had ended before the queue was stopped", () => {
		const run = { id: "queue/item-1", dir: "/made-up/queue/item-1" };
		const events = [
			asked("queue", 0, { run: run.id, job: "queue" }),
			asked("stop", 60, { run: "queue/item-2", dir: "/made-up/queue/item-2", stopped: ["queue"] }),
		];
		const all = traceOf(events, run, true);
		assert.equal(all.stops.length, 1);
		const crashed = job({ exitCode: 139, endedAt: at(5) });
		const found = ending({ run, trace: settledTrace(all, crashed), job: crashed });
		assert.deepEqual([found?.kind, found?.exitCode, found?.stopAt], ["vanished", 139, ""]);
		assert.equal(ending({ run, trace: all, job: crashed })?.kind, "vanished");
		assert.equal(ending({ run, trace: settledTrace(all, "none") })?.kind, "unseen", "no job can tell it any more");
		const cancelled = job({ state: "cancelled", endedAt: at(60) });
		assert.equal(ending({ run, trace: settledTrace(all, cancelled), job: cancelled })?.kind, "stopped");
	});
});

it("takes no word of the status that comes from a job of the same id elsewhere", () => {
	for (const status of ["cancelled", "failed"]) {
		assert.equal(ending({ status: { status, reason: "of a job" }, job: "none" })?.kind, "unknown");
	}
	const unread = ending({ status: { status: "failed", reason: "first lines" }, job: "unread" });
	assert.deepEqual([unread?.reason, unread?.stderr, unread?.stderrPart], ["", "first lines", "start"]);
});

it("takes control characters out of the log's words", () => {
	const end = { type: "run_end", ts: at(4), success: false, message: "\u001b[31mdisk\u202e full\u0007" };
	assert.equal(
		ending({ log: log(...BROKEN.items.map(({ event }) => event as { type: string }), end) })?.reason,
		"disk full",
	);
});

describe("the sources", () => {
	const events = BROKEN.items.map(({ event }) => event as { type: string });
	const PHASE = phase("phase_end", "REGISTRATION", 3, { status: "error", error: "of the phase" });
	const ERROR = { type: "error", ts: at(3), message: "of an event" };
	const END = { type: "run_end", ts: at(4), success: false, status: "error", message: "of the end" };
	const all = {
		status: { status: "failed", reason: "of the status" },
		job: job({ error: "of the job", exitCode: 1 }),
	};

	it("count in their order", () => {
		const reasons = [
			ending({ ...all, log: log(...events, ERROR, PHASE, END) }),
			ending({ ...all, log: log(...events, ERROR, PHASE) }),
			ending({ ...all, log: log(...events, ERROR) }),
			ending(all),
			ending({ ...all, job: "unread" }),
		];
		assert.deepEqual(
			reasons.map((found) => [found?.kind, found?.source, found?.reason]),
			[
				["failed", "runEnd", "of the end"],
				["failed", "phaseEnd", "of the phase"],
				["failed", "errorEvent", "of an event"],
				["vanished", "none", ""],
				["failed", "none", ""],
			],
		);
	});

	it("take an end's status for its reason where it names one", () => {
		const end = { type: "run_end", ts: at(4), success: false, status: "insufficient_disk_space" };
		assert.equal(ending({ log: log(...events, end) })?.reason, "insufficient_disk_space");
	});

	it("don't blame an error the run went on after, nor a skipped phase", () => {
		const on = log(
			START,
			phase("phase_start", "ASTROMETRY", 1),
			phase("phase_end", "ASTROMETRY", 2, { status: "skipped", reason: "not wanted" }),
			{ type: "error", ts: at(2), message: "overcome" },
			phase("phase_start", "BGE", 3),
		);
		const found = ending({ log: on });
		assert.deepEqual([found?.kind, found?.reason, found?.source, found?.phase], ["unseen", "", "none", "BGE"]);
	});
});

describe("a process that ended without a word", () => {
	it("is told by its exit code, stderr beside it and not as the reason", () => {
		for (const exitCode of [137, 139]) {
			const found = ending({
				status: { status: "failed", reason: "a line of stderr" },
				job: job({ exitCode, error: "a line of stderr", stderr: "a line of stderr" }),
			});
			assert.deepEqual(
				[found?.kind, found?.reason, found?.exitCode, found?.source, found?.stderr],
				["vanished", "", exitCode, "none", "a line of stderr"],
			);
			assert.deepEqual([found?.phase, found?.progress, found?.at], ["REGISTRATION", 0.4, at(5)]);
		}
	});

	it("has no reason when only a number is known as the job's error", () => {
		const found = ending({ job: job({ exitCode: 3, error: "exit 3" }) });
		assert.deepEqual([found?.kind, found?.reason, found?.exitCode], ["vanished", "", 3]);
	});

	it("says what was looked at in vain, with the last entry's time as no more than that", () => {
		const found = ending({});
		assert.deepEqual([found?.kind, found?.source, found?.at, found?.atLast], ["unseen", "none", at(2), true]);
		assert.deepEqual(found?.last, { at: at(2), type: "phase_progress", phase: "REGISTRATION" });
		assert.deepEqual(found?.silent, ["logNoEnd", "jobNone", "stopNone", "statusNone"]);
		const unread = ending({ log: undefined, trace: undefined, job: "unread", status: undefined });
		assert.deepEqual([unread?.kind, unread?.at, unread?.phase], ["unknown", "", ""]);
		assert.deepEqual(unread?.silent, ["logUnread", "jobUnread", "stopUnread", "statusUnread"]);
	});

	it("names the phase before it when it ended between two", () => {
		const between = log(START, phase("phase_start", "PCC", 1), phase("phase_end", "PCC", 2, { status: "ok" }));
		const found = ending({ log: between, status: { status: "unknown", reason: "" } });
		assert.deepEqual([found?.kind, found?.phase, found?.between], ["unknown", "PCC", true]);
	});
});

describe("a resumed run", () => {
	const first = [
		START,
		phase("phase_start", "BGE", 1),
		phase("phase_end", "BGE", 2, { status: "error", error: "of the first attempt" }),
		{ type: "run_end", ts: at(2), success: false, status: "error", message: "of the first attempt" },
	];
	const resume = asked("resume", 10, { fromPhase: "BGE", job: "job_2" });

	it("is told by its last attempt", () => {
		const found = ending({
			log: log(...first, phase("phase_start", "BGE", 11)),
			trace: trace([asked("start", 0), resume], [asked("stop", 12)]),
			job: job({ state: "cancelled", exitCode: 143, startedAt: at(10), fromPhase: "BGE" }),
		});
		assert.deepEqual([found?.kind, found?.resumed, found?.at, found?.reason], ["stopped", true, at(12), ""]);
	});

	it("isn't told by the stop of the attempt before", () => {
		const stop = asked("stop", 3);
		const again = asked("resume", 10, { fromPhase: "BGE" });
		const found = ending({
			log: log(START, phase("phase_start", "BGE", 1), phase("phase_start", "BGE", 11)),
			trace: trace([asked("start", 0), again], [stop]),
		});
		assert.deepEqual([found?.kind, found?.stopAt], ["unseen", ""]);
	});

	it("is told by its job when it ended before it wrote anything, also after a run with a result", () => {
		const done = [START, phase("phase_start", "BGE", 1), phase("phase_end", "BGE", 2, { status: "ok" })];
		const end = { type: "run_end", ts: at(3), success: true, status: "final_image_ready" };
		const known = {
			status: { status: "completed", reason: "" },
			log: log(...done, end),
			trace: trace([asked("start", 0), asked("resume", 10, { fromPhase: "BGE" })]),
		};
		const found = ending({
			...known,
			job: job({ exitCode: 1, error: "the config was refused", startedAt: at(10), fromPhase: "BGE" }),
		});
		assert.deepEqual(
			[found?.kind, found?.resumed, found?.phase, found?.reason, found?.source],
			["vanished", true, "BGE", "", "none"],
		);
		assert.equal(ending(known), null, "nothing tells how the resume went, and the run has a result");
	});
});

it("tells nothing of a run that goes on or has a result", () => {
	assert.equal(ending({ status: { status: "running", reason: "" } }), null);
	assert.equal(ending({ status: { status: "completed", reason: "" } }), null);
	const good = { type: "run_end", ts: at(9), success: true, status: "final_image_ready" };
	assert.equal(ending({ log: log(START, good), status: undefined }), null);
});

describe("what the backend remembers", () => {
	const event = (seq: number, name: string, more: object) => askedOf({ seq, event: name, ts: at(seq), ...more })!;
	const start = event(1, "run.start", { run_id: RUN.id, job_id: "job_1", payload: { runs_dir: "/made-up" } });

	it("is a run's by its job, or by its id and folder, never by the folder alone", () => {
		const stop = (run_id: string, run_dir: string, cancelled_jobs: string[]) =>
			event(2, "run.stop", { run_id, payload: { run_dir, cancelled_jobs } });
		const stops = (one: Asked) => traceOf([start, one], RUN, true).stops.length;
		assert.equal(stops(stop(RUN.id, RUN.dir, [])), 1);
		assert.equal(stops(stop(RUN.id, "/made-up/the-one-before", ["job_1"])), 1, "the backend may name another folder");
		assert.equal(stops(stop("another", RUN.dir, ["job_9"])), 0);
		assert.equal(stops(stop(RUN.id, "/elsewhere/night-1", ["job_9"])), 0);
		assert.equal(traceOf([start], { ...RUN, dir: "/elsewhere/night-1" }, false).began.length, 0);
		const resume = event(3, "run.resume", { run_id: RUN.id, job_id: "job_2", payload: { from_phase: "bge" } });
		assert.equal(traceOf([start, resume], RUN, true).began.at(-1)?.fromPhase, "BGE");
		assert.equal(traceOf([start, resume], RUN, false).began.length, 1, "two runs of one id: whose resume is unknown");
	});

	it("finds a run's newest job by id and folder, also one a queue began", () => {
		const of = (job_id: string, type: string, data: object, run_id = RUN.id) => ({
			...{ job_id, type, run_id, state: "error", data },
		});
		const found = (...jobs: object[]) => {
			const one = jobAmong(jobs, RUN);
			return one === "none" ? one : one.id;
		};
		assert.equal(found(of("a", "run", { runs_dir: "/elsewhere" }), of("b", "run", { runs_dir: "/made-up" })), "b");
		assert.equal(found(of("c", "resume", { run_dir: RUN.dir }), of("b", "run", { runs_dir: "/made-up" })), "c");
		assert.equal(found(of("a", "scan", { run_dir: RUN.dir })), "none");
		assert.equal(found(of("a", "run", {})), "none", "it names no folder");
		const queue = { runs_dir: "/made-up", queue: [{ run_id: RUN.id, job_id: "child" }] };
		assert.equal(found(of("child", "run", {}), of("queue", "run_queue", queue)), "child");
	});

	it("shows a job's error as the beginning of stderr, where there is no more of it", () => {
		const of = (error: string, stderr = "") => {
			const kept = jobOf({ error, data: { stderr } });
			return [kept.stderr, kept.stderrPart];
		};
		assert.deepEqual(of("loading made-up things"), ["loading made-up things", "start"]);
		assert.deepEqual(of("exit 3"), ["", "whole"]);
		assert.deepEqual(of("loading", "loading\nand the end"), ["loading\nand the end", "whole"]);
	});

	it("keeps the end of a job's stderr as plain text, and says when the backend kept no end", () => {
		const long = `${"x".repeat(5000)}\n\u001b[31mred\u001b[0m\u0007 \u202eturned\r\nlast`;
		const kept = jobOf({ job_id: "a", data: { stdout: "s".repeat(9000), stderr: long } });
		assert.ok(kept.stderr.endsWith("red turned\nlast"));
		assert.ok(kept.stderr.length <= 2000);
		assert.equal(kept.stderrPart, "end");
		assert.ok(!JSON.stringify(kept).includes("sss"));
		assert.equal(jobOf({ data: { stderr: "a", stderr_truncated: true } }).stderrPart, "head");
		assert.equal(plain("\u001b]0;a title\u0007text\tkept"), "text\tkept");
		assert.equal(tailOf(Array.from({ length: 50 }, (_, n) => n).join("\n")).text.split("\n").length, 20);
	});
});
