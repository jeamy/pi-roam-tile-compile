// A run's protocol: messages by kind, the course with one step per phase, and the log read as it grows.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { EventLog } from "../backend/event-log.ts";
import { grouped, kindOf, protocolOf } from "../backend/history.ts";
import { Traces } from "../backend/traces.ts";
import { FakeBackend, type FakeRun, finishedRun } from "./fake-backend.ts";

const closing: (() => unknown)[] = [];
afterEach(async () => {
	for (const close of closing.splice(0)) await close();
});
const { signal } = new AbortController();

async function logOf(run: FakeRun) {
	const backend = await FakeBackend.start(run);
	closing.push(() => backend.down());
	return { backend, log: new EventLog(backend.address, run) };
}
const NOBODY = { began: [], stops: [] };
const protocol = (run: FakeRun, log: EventLog, over = true) =>
	protocolOf({ run, log: log.log, trace: NOBODY, over, ending: null });

const rejected = (n: number) => ({
	type: "warning",
	ts: new Date(Date.UTC(2030, 0, 5, 20, 5, n)).toISOString(),
	message: `MADE_UP outlier rejected: frame=${n} (img_0${n}.fit) cc=0.${n} reasons=${n % 7 === 0 ? "far" : "low"}`,
});

describe("messages", () => {
	it("are of one kind by their words, not by names, numbers and values", () => {
		assert.equal(kindOf("x rejected: frame=1 (a_1.fit) why=a"), kindOf("x rejected: frame=22 (b.fit) why=b"));
		assert.equal(kindOf("12 of 40 left out"), kindOf("3 of 40 left out"));
		assert.equal(kindOf("can't read /made/up/a.fits"), kindOf("can't read /other/b.fits"));
		assert.notEqual(kindOf("x rejected: frame=1"), kindOf("x kept: frame=1"));
		assert.equal(kindOf("a=1 b=2"), "a=… b=…");
	});

	it("are of another kind when they give another reason", () => {
		const of = (reason: string) => kindOf(`x rejected: frame=1 (a.fit) cc=0.1 reasons=${reason} tx=3`);
		assert.equal(of("low_cc"), "x rejected, reasons=low_cc");
		assert.notEqual(of("low_cc"), of("disconnected_temporal_component"));
		assert.equal(kindOf("x left out: reason=far, n=3"), "x left out, reason=far");
	});

	it("and the course are shown without control characters", async () => {
		const run = finishedRun("night-1");
		const evil = "a \u001b[31mred\u001b[0m \u202eword\u0007";
		run.events = [
			{ type: "warning", ts: "2030-01-05T20:00:00Z", message: evil },
			{ type: "phase_start", phase_name: "BGE\u202e", ts: "2030-01-05T20:00:00Z" },
			{ type: "phase_progress", phase_name: "BGE\u202e", ts: "2030-01-05T20:00:01Z", progress: 0.1, substep: evil },
		];
		const { log } = await logOf(run);
		await log.read(signal);
		const { warnings, steps } = protocol(run, log);
		assert.equal(warnings[0]?.cases[0]?.text, "a red word");
		assert.deepEqual([steps[0]?.phase, steps[0]?.substep], ["BGE", "a red word"]);
	});

	it("are counted whole and by kind, each case kept", async () => {
		const run = finishedRun("night-1");
		run.events.splice(5, 0, ...Array.from({ length: 29 }, (_, n) => rejected(n)));
		const { log } = await logOf(run);
		await log.read(signal);
		const { warnings, warningCount, errorCount } = protocol(run, log);
		assert.deepEqual([warningCount, errorCount], [30, 0]);
		assert.deepEqual(
			warnings.map(({ title, count, cases }) => [title, count, cases.length]),
			[
				["MADE_UP outlier rejected, reasons=far", 5, 5],
				["MADE_UP outlier rejected, reasons=low", 24, 24],
				["an invented warning", 1, 1],
			],
		);
		assert.match(warnings[1]!.cases[2]!.text, /frame=3 /);
	});

	it("send only the last cases of very many, and still count them all", () => {
		const cases = Array.from({ length: 5000 }, (_, n) => ({ raw: "", at: "", phase: "", text: `frame ${n}` }));
		const [group] = grouped(cases);
		assert.deepEqual([group?.count, group?.cases.length, group?.cases.at(-1)?.text], [5000, 200, "frame 4999"]);
	});
});

describe("the course", () => {
	it("has a phase once, with its span, duration, outcome and last progress", async () => {
		const run = finishedRun("night-1");
		const { log } = await logOf(run);
		await log.read(signal);
		const { steps } = protocol(run, log);
		assert.deepEqual([steps[0]?.kind, steps.at(-1)?.kind, steps.length], ["start", "end", 17]);
		const { phase, status, seconds, progress, substep } = steps[1]!;
		assert.deepEqual([phase, status, seconds, progress, substep], ["SCAN_INPUT", "ok", 60, 0.9, "step 9/10"]);
	});

	it("puts a stop and a resume where they were asked for, a phase without an end broken off", async () => {
		const run = finishedRun("night-1");
		const start = { type: "phase_start", phase_name: "BGE", ts: "2030-01-05T20:01:00.500Z" };
		run.events = [run.events[0]!, start, { ...start, ts: "2030-01-05T20:09:00.500Z" }];
		const { log } = await logOf(run);
		await log.read(signal);
		const asked = (kind: "stop" | "resume", seq: number, at: string) => ({
			...{
				kind,
				seq,
				at,
				run: run.id,
				dir: "",
				runsDir: "",
				fromPhase: "BGE",
				job: "",
				jobType: "",
				stopped: [],
				raw: "{}",
			},
		});
		const trace = {
			began: [asked("resume", 2, "2030-01-05T20:09:00Z")],
			stops: [asked("stop", 1, "2030-01-05T20:02:00Z")],
		};
		const { steps } = protocolOf({ run, log: log.log, trace, over: false, ending: null });
		assert.deepEqual(
			steps.map(({ kind, status }) => [kind, status]),
			[
				["start", ""],
				["phase", "aborted"],
				["stop", ""],
				["resume", ""],
				["phase", "running"],
			],
		);
	});
});

describe("the log", () => {
	it("is read whole once and then only its end, also over a half-written line", async () => {
		const run = finishedRun("night-1");
		const many = Array.from({ length: 6000 }, (_, n) => ({
			...{ type: "phase_progress", phase_name: "SCAN_INPUT", ts: "2030-01-05T20:00:30Z", progress: n / 6000 },
		}));
		run.events.splice(2, 2, ...many);
		const { backend, log } = await logOf(run);
		const first = await log.read(signal);
		assert.equal(first.cut, false);
		assert.ok(first.items.length < 70, "a phase's progress is one item");
		assert.equal(first.items.find(({ type }) => type === "phase_progress")?.event.progress, 5999 / 6000);

		run.events.push('{"type":"warning","mess');
		const half = await log.read(signal);
		assert.equal(half.items.length, first.items.length);
		run.events[run.events.length - 1] = { type: "warning", ts: "2030-01-05T21:00:00Z", message: "whole now" };
		run.events.push({ type: "error", ts: "2030-01-05T21:00:01Z", message: "and one more" });
		const grown = await log.read(signal);
		assert.deepEqual(
			grown.items.slice(first.items.length).map(({ event }) => event.message),
			["whole now", "and one more"],
		);
		const tails = backend.asked.flatMap((request) => /tail=(\d+)/.exec(request)?.[1] ?? []);
		assert.deepEqual(tails, ["20000", "2000", "2000"]);
	});

	it("says when it is longer than what is read", async () => {
		const run = finishedRun("night-1");
		run.events = Array.from({ length: 20_500 }, (_, n) => ({ type: "warning", ts: "", message: `frame ${n}` }));
		const { log } = await logOf(run);
		await log.read(signal);
		const { cut, warningCount } = protocol(run, log);
		assert.deepEqual([cut, warningCount], [true, 20_000]);
	});

	it("is read anew when it is another one", async () => {
		const run = finishedRun("night-1");
		const { log } = await logOf(run);
		await log.read(signal);
		run.events = [{ type: "run_start", ts: "2030-01-09T20:00:00Z" }];
		assert.equal((await log.read(signal)).items.length, 1);
	});
});

it("reads the backend's events once and then only the new ones, and begins again when it counts anew", async () => {
	const backend = await FakeBackend.start();
	closing.push(() => backend.down());
	const push = (run_id: string) => backend.uiEvents.push({ event: "run.stop", ts: "", run_id, payload: {} });
	for (let n = 0; n < 6000; n += 1) push(`run-${n}`);
	const traces = new Traces(backend.address);
	assert.equal((await traces.asked(signal)).at(-1)?.run, "run-5999");
	push("new");
	backend.asked.length = 0;
	assert.equal((await traces.asked(signal)).at(-1)?.run, "new");
	assert.deepEqual(backend.asked, ["GET /api/app/ui-events?after_seq=6000&limit=5000"]);
	backend.uiEvents.length = 0;
	push("after");
	await traces.asked(signal);
	assert.deepEqual(
		(await traces.asked(signal)).map(({ run }) => run),
		["after"],
	);
});

it("misses no event the backend noted while it answered", async () => {
	const backend = await FakeBackend.start();
	closing.push(() => backend.down());
	const push = (run_id: string) => backend.uiEvents.push({ event: "run.stop", ts: "", run_id, payload: {} });
	push("first");
	const traces = new Traces(backend.address);
	await traces.asked(signal);
	push("second");
	// The list was taken before the third came, the number after it.
	backend.instead.set("/ui-events", (_request, response) => {
		backend.instead.clear();
		const items = [{ seq: 2, event: "run.stop", ts: "", run_id: "second", payload: {} }];
		return response.end(JSON.stringify({ items, latest_seq: 3 }));
	});
	push("third");
	await traces.asked(signal);
	assert.deepEqual(
		(await traces.asked(signal)).map(({ run }) => run),
		["first", "second", "third"],
	);
});
