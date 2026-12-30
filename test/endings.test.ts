// The protocol and the endings as the feed tells them, over a made-up backend: a stop, a kill, a backend that forgot,
// a resume that came to nothing, and a run in progress.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type Choice, sameRun } from "../contract.ts";
import { Feed, NOTHING, type Told } from "../feed.ts";
import type { Ending } from "../protocol.ts";
import { FakeBackend, type FakeRun, finishedRun, runningRun } from "./fake-backend.ts";

const PACE = { listMs: 40, retryMs: [20, 40], logMs: 5, pingMs: 1000, unknownMs: 100, quietMs: 1500 };
const closing: (() => unknown)[] = [];
afterEach(async () => {
	for (const close of closing.splice(0).reverse()) await close();
});

function follow(backend: FakeBackend, choice: Choice = { watched: null, compared: [] }) {
	let told: Told = NOTHING;
	const looks = new Set<() => void>();
	const feed = new Feed((part) => {
		told = { ...told, ...part };
		for (const look of [...looks]) look();
	}, PACE);
	closing.push(() => feed.stop());
	feed.setChoice(choice);
	feed.setAddress(backend.address);
	const until = (is: (told: Told) => unknown) =>
		new Promise<Told>((resolve) => {
			const look = () => {
				if (!is(told)) return;
				looks.delete(look);
				resolve(told);
			};
			looks.add(look);
			look();
		});
	return { feed, until, now: () => told };
}
async function backendWith(...runs: FakeRun[]): Promise<FakeBackend> {
	const backend = await FakeBackend.start(...runs);
	closing.push(() => backend.down());
	return backend;
}
const AT = "2030-01-05T20:30:00Z";
const STARTED = "2030-01-05T19:59:59Z";

/** A run whose log ends in REGISTRATION, which the list takes for running; the backend began it in job `id`. */
function brokenRun(backend: FakeBackend, id: string, status: string, job?: object): FakeRun {
	const run = runningRun(id);
	Object.assign(run, { status, listed: "running", current: null });
	backend.runs.push(run);
	const payload = { runs_dir: "/made-up" };
	backend.uiEvents.push({ event: "run.start", ts: STARTED, run_id: id, job_id: `job_${id}`, payload });
	if (job !== undefined) {
		backend.jobs.set(`job_${id}`, {
			...{ type: "run", state: "error", started_at: STARTED, ended_at: AT, data: { run_id: id, ...payload } },
			...job,
		});
	}
	return run;
}
const stop = (backend: FakeBackend, { id, dir }: FakeRun) =>
	backend.uiEvents.push({
		...{ event: "run.stop", ts: AT, run_id: id, payload: { run_dir: dir, cancelled_jobs: [`job_${id}`] } },
	});
const of = (endings: readonly Ending[], run: FakeRun) => endings.find((one) => sameRun(one.run, run));

describe("a run that was stopped", () => {
	it("tells the request and the exit code, which comes once its process has ended", async () => {
		const backend = await backendWith();
		const run = brokenRun(backend, "night-1", "cancelled", { state: "cancelled" });
		stop(backend, run);
		const { until, now } = follow(backend);
		const first = await until(({ protocol }) => protocol?.ending);
		assert.deepEqual(
			[first.protocol?.ending?.kind, first.protocol?.ending?.exitCode, first.protocol?.ending?.at],
			["stopped", null, AT],
		);
		const job = backend.jobs.get("job_night-1")!;
		job.exit_code = 143;
		const { protocol } = await until(({ protocol }) => protocol?.ending?.exitCode === 143);
		assert.deepEqual(
			protocol?.steps.slice(-3).map(({ kind, status }) => [kind, status]),
			[
				["phase", "aborted"],
				["stop", ""],
				["exit", "stopped"],
			],
		);
		assert.deepEqual(of(now().endings, run), protocol?.ending, "the list tells the same");
	});

	it("is told as stopped also after the backend's restart, and that the job is gone", async () => {
		const backend = await backendWith();
		stop(backend, brokenRun(backend, "night-1", "aborted"));
		const { protocol } = await follow(backend).until(({ protocol }) => protocol?.ending);
		const { kind, at, source, exitCode, silent } = protocol!.ending!;
		assert.deepEqual([kind, at, source, exitCode], ["stopped", AT, "stopEvent", null]);
		assert.ok(silent.includes("jobNone"));
	});
});

describe("the runs the table doesn't show", () => {
	it("are told with their endings too, each looked up once", async () => {
		const backend = await backendWith(finishedRun("night-9", { day: 9 }));
		const killed = brokenRun(backend, "night-1", "failed", { exit_code: 137, error: "exit 137" });
		const lost = brokenRun(backend, "night-2", "aborted");
		const failed = finishedRun("night-3");
		failed.status = "failed";
		const end = { type: "run_end", ts: AT, success: false, status: "error", message: "an invented end" };
		failed.events.splice(-1, 1, end);
		backend.runs.push(failed);
		const { watched, compared } = { watched: { id: "night-9", dir: "/made-up/night-9" }, compared: [] };
		const { until } = follow(backend, { watched, compared });
		const { endings, runs } = await until(({ endings }) => endings.length === 3);
		assert.deepEqual([of(endings, killed)?.kind, of(endings, killed)?.exitCode], ["vanished", 137]);
		assert.deepEqual([of(endings, lost)?.kind, of(endings, lost)?.source], ["unseen", "none"]);
		assert.deepEqual([of(endings, failed)?.kind, of(endings, failed)?.reason], ["failed", "an invented end"]);
		assert.deepEqual(
			runs.map(({ id, status }) => [id, status]),
			[
				["night-9", "completed"],
				["night-1", "failed"],
				["night-2", "aborted"],
				["night-3", "failed"],
			],
		);
		const lists = () => backend.asked.filter((request) => request === "GET /api/runs").length;
		const [listed, sockets] = [lists(), backend.asked.filter((request) => request.startsWith("WS")).length];
		while (lists() < listed + 4) await new Promise((resolve) => setTimeout(resolve, 5));
		assert.equal(backend.asked.filter((request) => request.startsWith("WS")).length, sockets);
		assert.ok(
			backend.asked.every((request) => /^(GET|WS) /.test(request) && !/\/status(\?|$)/.test(request)),
			"it only reads",
		);
	});

	it("are looked up without asking for the backend's events for each of them", async () => {
		const runs = Array.from({ length: 30 }, (_, n) => finishedRun(`night-${n + 10}`));
		const backend = await backendWith(...runs);
		const events = () => backend.asked.filter((request) => request.includes("/ui-events")).length;
		const lists = () => backend.asked.filter((request) => request === "GET /api/runs").length;
		const { until } = follow(backend);
		await until(({ protocol, monitor }) => protocol && monitor?.state === "ended");
		const [before, listed] = [events(), lists()];
		while (lists() < listed + 5) await new Promise((resolve) => setTimeout(resolve, 5));
		assert.ok(events() - before <= 6, `${events() - before} asks for 5 lists`);
	});

	it("are told apart from one of the same id in another folder, by the job of a resume", async () => {
		const backend = await backendWith();
		const run = brokenRun(backend, "night-1", "aborted");
		stop(backend, run);
		const copy = { ...run, dir: "/made-up/copy/night-1" };
		backend.runs.push(copy);
		const resume = {
			event: "run.resume",
			ts: "2030-01-05T20:31:00Z",
			run_id: run.id,
			payload: { from_phase: "BGE" },
		};
		backend.uiEvents.push({ ...resume, job_id: "job_2" });
		const lost = await follow(backend).until(({ endings }) => endings.length === 2);
		assert.deepEqual([of(lost.endings, run)?.kind, of(lost.endings, copy)?.kind], ["unseen", "unseen"]);
		const data = { run_id: run.id, run_dir: copy.dir, from_phase: "BGE" };
		backend.jobs.set("job_2", {
			type: "resume",
			state: "error",
			exit_code: 1,
			ended_at: "2030-01-05T20:32:00Z",
			data,
		});
		const known = await follow(backend).until(({ endings }) => endings.length === 2);
		assert.deepEqual(
			[of(known.endings, run)?.kind, of(known.endings, copy)?.kind, of(known.endings, copy)?.exitCode],
			["stopped", "vanished", 1],
		);
	});

	it("aren't taken for over while they run or are between two phases", async () => {
		const backend = await backendWith(finishedRun("night-9", { day: 9 }), runningRun("night-1"));
		const { until, now } = follow(backend, { watched: { id: "night-9", dir: "/made-up/night-9" }, compared: [] });
		await until(({ protocol }) => protocol);
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.deepEqual([now().endings, now().runs[1]?.status], [[], "running"]);
	});
});

it("tells that a resume came to nothing before it wrote to the log", async () => {
	const run = finishedRun("night-1");
	run.modified = "2030-01-05T20:17:00Z";
	const backend = await backendWith(run);
	const { until, now } = follow(backend);
	await until(({ protocol, monitor }) => protocol && monitor?.state === "ended");
	assert.equal(now().protocol?.ending, null);
	backend.jobs.set("job_7", {
		...{
			type: "resume",
			state: "error",
			error: "the config was refused",
			exit_code: 1,
			started_at: AT,
			ended_at: AT,
		},
		data: { run_id: run.id, run_dir: run.dir, from_phase: "BGE" },
	});
	backend.uiEvents.push({
		...{ event: "run.resume", ts: AT, run_id: run.id, job_id: "job_7", payload: { from_phase: "BGE" } },
	});
	const { protocol } = await until(({ protocol }) => protocol?.ending);
	const { kind, resumed, phase, reason, exitCode, stderr, stderrPart } = protocol!.ending!;
	assert.deepEqual([kind, resumed, phase, reason, exitCode], ["vanished", true, "BGE", "", 1]);
	assert.deepEqual([stderr, stderrPart], ["the config was refused", "start"]);
});

describe("a run the backend finds no process of", () => {
	const now = () => new Date().toISOString();
	const grow = (run: FakeRun, progress: number) => {
		run.events.push({ type: "phase_progress", phase_name: "REGISTRATION", ts: now(), progress });
		run.modified = now();
	};

	it("goes on while its log grows, and then only has no process that is found", async () => {
		const backend = await backendWith();
		const run = brokenRun(backend, "night-1", "aborted");
		run.phases[3] = { phase: "REGISTRATION", status: "aborted", pct: 0.5 };
		grow(run, 0.5);
		const { until, now: told } = follow(backend);
		const first = await until(({ monitor }) => monitor && monitor.state !== "reading");
		assert.deepEqual(
			[first.monitor?.state, first.monitor?.status, first.monitor?.phase],
			["live", "running", "REGISTRATION"],
		);
		assert.equal(first.monitor?.phases[3]?.status, "running");
		for (let n = 0; n < 40; n += 1) {
			await new Promise((resolve) => setTimeout(resolve, 50));
			grow(run, 0.5 + n / 100);
			backend.tell(run);
			assert.deepEqual([told().monitor?.state, told().endings, told().runs[0]?.status], ["live", [], "running"]);
		}
		const { protocol } = await until(({ protocol }) => protocol?.ending);
		const { kind, reason, atLast } = protocol!.ending!;
		assert.deepEqual([kind, reason, atLast], ["unseen", "", true]);
		assert.equal(protocol?.steps.at(-1)?.status, "unknown", "whether the phase broke off isn't known");
		// It writes again after all.
		grow(run, 0.9);
		await until(({ monitor, protocol }) => monitor?.state === "live" && protocol?.ending === null);
	});

	it("goes on in the list too", async () => {
		const backend = await backendWith(finishedRun("night-9", { day: 9 }));
		const run = brokenRun(backend, "night-1", "aborted");
		grow(run, 0.5);
		const { until, now: told } = follow(backend, {
			watched: { id: "night-9", dir: "/made-up/night-9" },
			compared: [],
		});
		await until(({ protocol }) => protocol);
		await new Promise((resolve) => setTimeout(resolve, 150));
		assert.deepEqual([told().endings, told().runs[1]?.status], [[], "running"]);
		const { endings } = await until(({ endings }) => endings.length === 1);
		assert.equal(endings[0]?.kind, "unseen");
	});

	it("is told as stopped once a stop was asked for", async () => {
		const backend = await backendWith();
		const run = brokenRun(backend, "night-1", "aborted");
		const { until } = follow(backend);
		await until(({ protocol }) => protocol?.ending?.kind === "unseen");
		stop(backend, run);
		await until(
			({ protocol, endings }) => protocol?.ending?.kind === "stopped" && of(endings, run)?.kind === "stopped",
		);
	});
});

it("gives out only what was asked of the shown run, and hides nothing in it", async () => {
	const backend = await backendWith();
	const run = brokenRun(backend, "night-1", "aborted");
	run.events.push({ type: "warning", ts: AT, message: "a\u202eb" });
	stop(backend, run);
	stop(backend, { ...run, id: "secret", dir: "/made-up/secret" });
	const { until, feed } = follow(backend);
	const { protocol } = await until(({ protocol }) => protocol?.ending);
	assert.match(await feed.raw(run, "asked-2"), /night-1/);
	assert.equal(await feed.raw(run, "asked-3"), "");
	assert.match(await feed.raw(run, protocol!.warnings[0]!.cases[0]!.raw), /a\\u202eb/);
});

describe("a run in progress", () => {
	it("tells new warnings and errors as they come, and the same to who opens the table later", async () => {
		const run = runningRun("night-1");
		const backend = await backendWith(run);
		const { until, feed } = follow(backend);
		const first = await until(({ protocol }) => protocol);
		assert.deepEqual([first.protocol?.errorCount, first.protocol?.ending], [0, null]);
		run.events.push({ type: "warning", ts: AT, message: "a new warning" }, { type: "error", ts: AT, message: "bad" });
		backend.say(JSON.stringify({ type: "warning", payload: {} }));
		const { protocol } = await until(({ protocol }) => protocol?.errorCount === 1);
		assert.deepEqual(
			[protocol?.warnings[0]?.title, protocol?.errors[0]?.cases[0]?.phase],
			["a new warning", "REGISTRATION"],
		);
		assert.deepEqual((await follow(backend).until(({ protocol }) => protocol)).protocol, protocol);

		const raw = await feed.raw(run, protocol!.errors[0]!.cases[0]!.raw);
		assert.deepEqual(JSON.parse(raw), { type: "error", ts: AT, message: "bad" });
		assert.equal(await feed.raw(run, "none"), "");
		assert.equal(await feed.raw({ id: "another", dir: "/x" }, protocol!.errors[0]!.cases[0]!.raw), "");
	});
});

it("names a source that refuses to answer, and doesn't ask it without end", async () => {
	const backend = await backendWith();
	brokenRun(backend, "night-1", "aborted");
	for (const end of ["/ui-events", "/api/jobs"]) {
		backend.instead.set(end, (_request, response) => response.writeHead(500).end());
	}
	const { protocol, monitor } = await follow(backend).until(({ protocol }) => protocol?.ending);
	assert.deepEqual(protocol?.ending?.silent, ["logNoEnd", "jobUnread", "stopUnread", "statusNone"]);
	assert.equal(monitor?.unread, "none", "the log itself was read");
	await new Promise((resolve) => setTimeout(resolve, 150));
	assert.ok(backend.asked.filter((request) => request.includes("/api/jobs")).length <= 3);
});

it("has the protocol again once a backend that was away is back", async () => {
	const backend = await backendWith();
	stop(backend, brokenRun(backend, "night-1", "cancelled", { state: "cancelled", exit_code: 143 }));
	backend.instead.set("/ui-events", (_request, response) => response.destroy());
	const { until } = follow(backend);
	await until(({ protocol }) => protocol?.ending?.silent.includes("stopUnread"));
	backend.instead.clear();
	const { protocol } = await until(({ protocol }) => protocol?.ending?.source === "stopEvent");
	assert.equal(protocol?.ending?.exitCode, 143);
});
