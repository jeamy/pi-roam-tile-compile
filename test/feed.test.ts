// The feed against a made-up backend: what it tells of a finished and a running run, of phases it doesn't know, of files
// that are missing, and of a backend that goes away, comes back or answers nonsense.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type Choice, sameRun } from "../contract.ts";
import { Feed, NO_AGAINST, NOTHING, type Pace, type Told } from "../feed.ts";
import { FakeBackend, type FakeRun, finishedRun, runningRun, USUAL, withStacking } from "./fake-backend.ts";
import { CLOUDS, framesFiles } from "./fake-frames.ts";

// Pings as rare as no test waits for one: backend and feed share this process, and work that holds it up for longer than
// the time between two pings makes a living connection look dead.
const PACE: Pace = { listMs: 40, retryMs: [20, 40], logMs: 5, pingMs: 60_000, unknownMs: 100, quietMs: 300 };

const closing: (() => unknown)[] = [];
afterEach(async () => {
	for (const close of closing.splice(0).reverse()) await close();
});

type Followed = { readonly feed: Feed; readonly now: () => Told; until(is: (told: Told) => unknown): Promise<Told> };

/** A feed on `backend` and what it told last; `until` waits for a state, the test's timeout being its limit. */
function follow(backend: FakeBackend, choice: Choice = { watched: null, compared: [] }, pace: Pace = PACE): Followed {
	let told: Told = NOTHING;
	const waiting = new Set<() => void>();
	const feed = new Feed((part) => {
		told = { ...told, ...part };
		for (const look of [...waiting]) look();
	}, pace);
	closing.push(() => feed.stop());
	feed.setChoice(choice);
	feed.setAddress(backend.address);
	const until = (is: (told: Told) => unknown) =>
		new Promise<Told>((resolve) => {
			const look = () => {
				if (!is(told)) return;
				waiting.delete(look);
				resolve(told);
			};
			waiting.add(look);
			look();
		});
	return { feed, now: () => told, until };
}

async function backendWith(...runs: FakeRun[]): Promise<FakeBackend> {
	const backend = await FakeBackend.start(...runs);
	closing.push(() => backend.down());
	return backend;
}

const refOf = ({ id, dir }: FakeRun) => ({ id, dir });
const statusCalls = ({ asked }: FakeBackend) => asked.filter((request) => /\/status(\?|$)/.test(request));

describe("a finished run", () => {
	it("tells its phases, log, picture and measures, and lets go of its connection", async () => {
		const backend = await backendWith(finishedRun("night-1"));
		const { until } = follow(backend);
		const { monitor, measures, protocol } = await until(({ measures, protocol }) => measures && protocol);
		assert.equal(monitor?.state, "ended");
		assert.equal(monitor.phases.length, 15);
		assert.deepEqual(monitor.phases[0], { name: "SCAN_INPUT", status: "ok", progress: 1, seconds: 60 });
		assert.equal(monitor.picture?.file, "outputs/stacked_rgb_hms.fits");
		assert.equal(protocol?.steps.filter(({ kind }) => kind === "phase").length, 15, "one step per phase");
		assert.equal(protocol.warnings[0]?.title, "an invented warning");
		assert.equal(measures?.starWidth, 2.75);
		assert.deepEqual([measures.framesUsed, measures.framesTotal], [270, 300]);
		assert.deepEqual([measures.pccResidual, measures.pccStars, measures.pccClipped], [0.05, 20, 12]);
		assert.equal(measures.device, "cuda, Made-up Card");
		assert.equal(measures.fwhm?.points.length, 130);
		assert.deepEqual(measures.missing, []);
		await settled(() => backend.connections === 0);
	});

	it("shows a measure that doesn't apply as none, never as 0", async () => {
		const { until, feed } = follow(await backendWith(finishedRun("night-1")));
		const { measures } = await until(({ measures }) => measures);
		const uniform = measures!.candidates.find(({ name }) => name === "drizzle_uniform");
		assert.deepEqual(uniform, { name: "drizzle_uniform", fwhm: null, p90: null, elongation: null, noise: 0.21 });
		assert.ok(measures!.fwhm!.points.every((point) => point !== 0));
		assert.ok(feed.frames().correlation.every((value) => value !== 0));
	});

	it("is followed again once the list says that it changed: someone resumed it", async () => {
		const run = finishedRun("night-1");
		const backend = await backendWith(run);
		const { until } = follow(backend);
		await until(({ monitor }) => monitor?.state === "ended");
		run.status = "running";
		run.current = "BGE";
		run.phases[12] = { phase: "BGE", status: "running", pct: 0.5 };
		run.modified = "2030-01-07T00:00:00Z";
		const { monitor } = await until(({ monitor }) => monitor?.state === "live");
		assert.equal(monitor?.phase, "BGE");
	});
});

describe("a running run", () => {
	it("follows the phases live over one connection and reads the files as a phase ends", async () => {
		const run = runningRun("night-2");
		const backend = await backendWith(run, finishedRun("night-1"));
		const { until, feed } = follow(backend);
		const first = await until(({ monitor, measures }) => monitor?.state === "live" && measures);
		assert.deepEqual(first.monitor?.phases[3], {
			name: "REGISTRATION",
			status: "running",
			progress: 0.4,
			seconds: null,
		});
		assert.equal(first.measures?.starWidth, null);
		assert.equal(first.measures?.fwhm, null);
		assert.ok(first.measures?.missing.includes("global_metrics.json"));
		assert.equal(first.monitor?.picture, null);

		run.phases[3] = { phase: "REGISTRATION", status: "ok", pct: 1, duration_s: 90 };
		run.files = finishedRun("other").files;
		backend.tell(run);
		const later = await until(({ measures }) => measures?.framesTotal === 300);
		assert.equal(later.monitor?.phases[3]?.seconds, 90);
		// The run before it is asked for its state once, to be held against this one.
		await settled(() => backend.connections === 1);
		const { asked } = backend;
		assert.equal(asked.filter((request) => request.startsWith("WS") && request.includes("night-2")).length, 1);
		feed.stop();
		await settled(() => backend.connections === 0);
	});

	it("goes before a newer finished one when the table shows the newest", async () => {
		const newer = finishedRun("night-3", { day: 9 });
		const { until } = follow(await backendWith(newer, runningRun("night-2")));
		assert.equal((await until(({ monitor }) => monitor)).monitor?.run.id, "night-2");
	});
});

for (const status of ["cancelled", "failed"]) {
	it(`shows the phase a ${status} run was in as broken off, not as running`, async () => {
		const run = runningRun("night-2");
		run.status = status; // the backend leaves the phase as it was
		run.current = null;
		const { until } = follow(await backendWith(run));
		const { monitor } = await until(({ monitor }) => monitor?.state === "ended");
		assert.equal(monitor?.status, status);
		assert.deepEqual(monitor.phases[3], { name: "REGISTRATION", status: "aborted", progress: 0.4, seconds: null });
	});
}

it("shows the last phase of a run already called completed as running, and its end once it is there", async () => {
	const run = finishedRun("night-1");
	const last = run.phases.length - 1;
	run.phases[last] = { phase: "HYPERMETRIC_STRETCH", status: "running", pct: 0.5 };
	const { until } = follow(await backendWith(run));
	const { monitor } = await until(({ monitor }) => monitor?.phases.length);
	assert.equal(monitor?.phases[last]?.status, "running");
	run.phases[last] = { phase: "HYPERMETRIC_STRETCH", status: "ok", pct: 1, duration_s: 3 };
	run.modified = "2030-01-05T22:00:00Z";
	await until(({ monitor }) => monitor?.phases[last]?.status === "ok");
});

it("tells why a run failed: what the status, its phase and its end say", async () => {
	const run = runningRun("night-2");
	run.status = "failed";
	run.error = "exit code 3: an invented reason";
	run.phases[3] = { phase: "REGISTRATION", status: "error", pct: 0.4 };
	run.events.push(
		{ type: "phase_end", phase: 3, phase_name: "REGISTRATION", status: "error", error: "too few invented stars" },
		{ type: "run_end", status: "error", success: false, message: "stopped at REGISTRATION" },
	);
	const { until } = follow(await backendWith(run));
	const { monitor, protocol } = await until(({ protocol }) => protocol?.ending);
	assert.equal(monitor?.reason, "exit code 3: an invented reason");
	const { kind, reason, source, phase } = protocol!.ending!;
	assert.deepEqual([kind, reason, source, phase], ["failed", "stopped at REGISTRATION", "runEnd", "REGISTRATION"]);
	assert.deepEqual(
		protocol!.errors.map(({ title }) => title),
		["too few invented stars", "stopped at REGISTRATION"],
	);
});

describe("a run that died without a word", () => {
	/** The list says for good that it runs; only its connection knows better. */
	const died = () => {
		const run = runningRun("night-0");
		run.status = "aborted";
		run.listed = "running";
		run.modified = "2030-01-01T00:00:00Z";
		run.phases[3] = { phase: "REGISTRATION", status: "aborted", pct: 0.4 };
		return run;
	};

	it("doesn't keep the table from the newest one, and is listed as what it is", async () => {
		const { until, now } = follow(await backendWith(finishedRun("night-1"), died()));
		await until(({ monitor }) => monitor?.run.id === "night-1" && monitor.state === "ended");
		const { runs } = now();
		assert.deepEqual(
			runs.map(({ id, status }) => [id, status]),
			[
				["night-1", "completed"],
				["night-0", "aborted"],
			],
		);
	});

	it("is taken for running again once it has written more: someone resumed it", async () => {
		const run = died();
		const { until } = follow(await backendWith(finishedRun("night-1"), run));
		await until(({ monitor }) => monitor?.run.id === "night-1" && monitor.state === "ended");
		run.status = "running";
		run.phases[3] = { phase: "REGISTRATION", status: "running", pct: 0.5 };
		run.modified = "2030-01-02T00:00:00Z";
		await until(({ monitor }) => monitor?.run.id === "night-0" && monitor.state === "live");
	});
});

it("shows a phase it doesn't know where the run had it", async () => {
	const { until } = follow(await backendWith(withStacking(finishedRun("night-1"))));
	const { monitor } = await until(({ monitor }) => monitor?.phases.length);
	const names = monitor!.phases.map(({ name }) => name);
	assert.equal(names.length, 16);
	assert.equal(names[names.indexOf("MULTIBAND") + 1], "STACKING");
	assert.equal(names[names.indexOf("STACKING") + 1], "ASTROMETRY");
});

it("never asks for /status, which writes into the run's folder", async () => {
	const runs = [finishedRun("night-2", { day: 6 }), finishedRun("night-1")];
	const backend = await backendWith(...runs);
	const { until, feed } = follow(backend, { watched: null, compared: runs.map(refOf) });
	const { monitor } = await until(({ comparison, measures }) => comparison.state === "ready" && measures);
	await feed.file("picture", monitor!.picture!.key);
	assert.ok(backend.asked.some((request) => request.includes("/image-preview")));
	assert.deepEqual(statusCalls(backend), []);
	assert.ok(
		backend.asked.every((request) => /^(GET|WS) /.test(request)),
		"it only reads",
	);
	const ofRuns = backend.asked.filter((request) => request.includes("/runs/"));
	assert.ok(
		ofRuns.every((request) => request.includes("run_dir=")),
		"each names the run's folder too",
	);
});

describe("a backend that isn't there", () => {
	it("is tried again until it is back, what was known staying", async () => {
		const run = runningRun("night-2");
		const backend = await backendWith(run);
		const { until } = follow(backend);
		await until(({ monitor }) => monitor?.state === "live");
		await backend.down();
		const away = await until(({ connection }) => connection.state === "offline");
		assert.equal(away.connection.problem, "unreachable");
		assert.notEqual(away.connection.seenAt, "");
		assert.notEqual(away.connection.nextAt, "");
		assert.equal(away.runs.length, 1);
		assert.equal(away.monitor?.phases.length, 15);
		run.phases[3] = { phase: "REGISTRATION", status: "running", pct: 0.7 };
		await backend.up();
		const back = await until(({ monitor }) => monitor?.phases[3]?.progress === 0.7);
		assert.equal(back.monitor?.problem, "none");
		await until(({ connection }) => connection.state === "online");
	});

	it("is said from the start when it never answered", async () => {
		const backend = await backendWith();
		await backend.down();
		const { until } = follow(backend);
		const { connection } = await until(({ connection }) => connection.state === "offline");
		assert.deepEqual([connection.problem, connection.seenAt], ["unreachable", ""]);
	});
});

describe("a run's connection", () => {
	const lives = ({ asked }: FakeBackend) => asked.filter((request) => request.startsWith("WS")).length;

	it("is made anew when it went dead without a word, what is known staying", async () => {
		const backend = new FakeBackend();
		backend.runs = [runningRun("night-2")];
		backend.pongs = false;
		await backend.up();
		closing.push(() => backend.down());
		const { until, now } = follow(backend, undefined, { ...PACE, pingMs: 30 });
		await until(({ monitor }) => monitor?.problem === "timeout");
		assert.equal(now().monitor?.phases.length, 15);
		await until(({ monitor }) => monitor?.problem === "none");
		assert.ok(lives(backend) >= 2);
	});

	it("is kept while the backend answers its pings", async () => {
		const backend = await backendWith(runningRun("night-2"));
		const pingMs = 250;
		await follow(backend, undefined, { ...PACE, pingMs }).until(({ monitor }) => monitor?.state === "live");
		await new Promise((resolve) => setTimeout(resolve, pingMs * 4));
		assert.equal(lives(backend), 1);
	});
});

describe("a run of unknown state", () => {
	/** Between two phases a run without a job of the backend's own has no state it can tell. */
	const between = () => {
		const run = runningRun("night-2");
		run.current = null;
		run.phases[3] = { phase: "REGISTRATION", status: "ok", pct: 1, duration_s: 90 };
		return run;
	};

	it("is followed on: it may be between two phases", async () => {
		const run = runningRun("night-2");
		const backend = await backendWith(run);
		const { until } = follow(backend);
		await until(({ monitor }) => monitor?.state === "live");
		Object.assign(run, between(), { status: "unknown" });
		backend.tell(run);
		const { monitor } = await until(({ monitor }) => monitor?.status === "unknown");
		assert.equal(monitor?.state, "live");
		run.status = "running";
		run.phases[4] = { phase: "NORMALIZED_CACHE", status: "running", pct: 0.1 };
		backend.tell(run);
		await until(({ monitor }) => monitor?.status === "running");
		assert.equal(backend.asked.filter((request) => request.startsWith("WS")).length, 1);
	});

	it("is taken for over once it stays unknown", async () => {
		const run = Object.assign(between(), { status: "unknown" });
		const backend = await backendWith(run);
		const { until } = follow(backend);
		await until(({ monitor }) => monitor?.state === "live");
		await until(({ monitor }) => monitor?.state === "ended");
		await settled(() => backend.connections === 0);
	});
});

describe("a backend that breaks off while it is read", () => {
	/** Cuts each connection that asks for one of `ends`, and waits until each was asked for `times`. */
	async function cut(backend: FakeBackend, ends: readonly string[], times: number, start: () => void) {
		const asked = new Map(ends.map((end) => [end, 0]));
		for (const end of ends) {
			backend.instead.set(end, (_request, response) => {
				asked.set(end, asked.get(end)! + 1);
				return response.destroy();
			});
		}
		start();
		await settled(() => [...asked.values()].some((count) => count >= times));
	}

	for (const end of ["/logs", "/artifacts"]) {
		it(`reads a finished run's log, picture and measures once ${end} answers again`, async () => {
			const backend = await backendWith(finishedRun("night-1"));
			let followed: Followed | undefined;
			// More often than one read is tried in a row.
			await cut(backend, [end], 6, () => {
				followed = follow(backend);
			});
			const { now, until } = followed!;
			assert.deepEqual(now().measures?.unreadable ?? [], [], "away is not unreadable");
			backend.instead.clear();
			const { monitor, measures } = await until(({ protocol, measures }) => protocol && measures);
			assert.notEqual(monitor?.picture, null);
			assert.deepEqual([measures?.unreadable, measures?.starWidth, measures?.pccStars], [[], 2.75, 20]);
		});
	}

	/** Takes the whole backend away as it is asked for the first of a run's files. */
	const leaves = (backend: FakeBackend) =>
		new Promise<void>((resolve) => {
			backend.instead.set("/artifacts/view", (_request, response) => {
				backend.instead.clear();
				response.destroy();
				resolve(backend.down());
			});
		});

	it("reads the measures and a comparison once it is back, when it went as their files were read", async () => {
		const runs = [finishedRun("night-2", { day: 7 }), finishedRun("night-1")];
		const backend = await backendWith(...runs);
		const gone = leaves(backend);
		const { until, now } = follow(backend, { watched: null, compared: runs.map(refOf) });
		await gone;
		await until(({ connection }) => connection.state === "offline");
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.deepEqual(now().measures?.unreadable ?? [], [], "away is not unreadable");
		await backend.up();
		const { measures, comparison } = await until(
			({ measures, comparison }) =>
				measures && comparison.changes && comparison.runs.every(({ measures }) => measures),
		);
		for (const one of [measures, ...comparison.runs.map(({ measures }) => measures)]) {
			assert.deepEqual([one?.unreadable, one?.starWidth], [[], 2.75]);
		}
	});

	it("leaves out only the one file that breaks off each time, and reads it when someone asks again", async () => {
		const runs = [finishedRun("night-2", { day: 7 }), finishedRun("night-1")];
		const backend = await backendWith(...runs);
		let views = 0;
		backend.instead.set("/artifacts/view", (request, response) => {
			views += 1;
			return request.url!.includes("global_registration") ? response.destroy() : USUAL;
		});
		const { until, feed } = follow(backend, { watched: null, compared: runs.map(refOf) });
		const { measures, comparison } = await until(
			({ measures, comparison }) => measures && comparison.state === "ready",
		);
		for (const one of [measures, ...comparison.runs.map(({ measures }) => measures)]) {
			assert.deepEqual([one?.unreadable, one?.starWidth], [["global_registration.json"], 2.75]);
			assert.equal(one?.reference, null);
		}
		const lists = () => backend.asked.filter((request) => request === "GET /api/runs").length;
		const [before, listed] = [views, lists()];
		await settled(() => lists() >= listed + 5);
		assert.equal(views, before, "not read again and again");
		backend.instead.clear();
		feed.retry();
		await until(({ measures, comparison }) =>
			[measures, ...comparison.runs.map(({ measures }) => measures)].every((one) => one?.unreadable.length === 0),
		);
	});

	it("reads them at once when someone asks again", async () => {
		const backend = await backendWith(finishedRun("night-1"));
		let followed: Followed | undefined;
		await cut(backend, ["/logs"], 5, () => {
			followed = follow(backend, undefined, { ...PACE, listMs: 60_000 });
		});
		backend.instead.clear();
		// Whatever was still being tried has given up by now or read it; asked, it is read in any case.
		followed!.feed.retry();
		await followed!.until(({ protocol, measures }) => protocol && measures);
	});

	for (const end of ["/logs", "/config"]) {
		it(`reads a comparison again that ${end} broke off`, async () => {
			const runs = [finishedRun("night-2", { day: 7 }), finishedRun("night-1")];
			const backend = await backendWith(...runs);
			let followed: Followed | undefined;
			await cut(backend, [end], 2, () => {
				followed = follow(backend, { watched: null, compared: runs.map(refOf) });
			});
			await followed!.until(({ comparison }) => comparison.state === "ready");
			backend.instead.clear();
			const { comparison } = await followed!.until(
				({ comparison }) => comparison.runs[1]?.measures && comparison.runs[0]?.measures && comparison.changes,
			);
			assert.equal(comparison.runs[0]?.measures?.starWidth, 2.75);
		});
	}
});

describe("an answer that can't be used", () => {
	for (const end of ["/logs", "/artifacts"]) {
		it(`is not asked for without end when a finished run's ${end} is refused each time`, async () => {
			const run = finishedRun("night-1");
			const backend = await backendWith(run);
			backend.instead.set(end, (_request, response) => response.writeHead(500).end());
			const calls = () =>
				backend.asked.filter((request) => new URL(request.slice(4), "http://x").pathname.endsWith(end)).length;
			const { until, feed } = follow(backend);
			await until(({ monitor }) => monitor?.unread === "refused");
			const lists = () => backend.asked.filter((request) => request === "GET /api/runs").length;
			const [before, listed] = [calls(), lists()];
			await settled(() => lists() >= listed + 5);
			assert.equal(calls(), before);
			// Someone asks again, and it is there.
			backend.instead.clear();
			feed.retry();
			const { monitor } = await until(
				({ monitor, protocol, measures }) => monitor?.unread === "none" && protocol && measures,
			);
			assert.notEqual(monitor?.picture, null);
		});

		it(`is asked for again when the run whose ${end} was refused has changed`, async () => {
			const run = finishedRun("night-1");
			const backend = await backendWith(run);
			backend.instead.set(end, (_request, response) => response.writeHead(500).end());
			const { until } = follow(backend);
			await until(({ monitor }) => monitor?.unread === "refused");
			backend.instead.clear();
			run.modified = "2030-01-09T00:00:00Z";
			await until(({ monitor, protocol, measures }) => monitor?.unread === "none" && protocol && measures);
		});
	}

	it("is refused when it isn't as expected, too large or an error", async () => {
		const backend = await backendWith(finishedRun("night-1"));
		const { until } = follow(backend);
		await until(({ connection }) => connection.state === "online");
		backend.instead.set("/api/runs", (_request, response) => response.end("<html>"));
		await until(({ connection }) => connection.problem === "badAnswer");
		backend.instead.set("/api/runs", (_request, response) => response.end('{"items":7}'));
		await until(({ connection }) => connection.problem === "badAnswer");
		backend.instead.set("/api/runs", (_request, response) => response.end(Buffer.alloc(3 * 1024 * 1024, 32)));
		await until(({ connection }) => connection.problem === "tooLarge");
		backend.instead.set("/api/runs", (_request, response) => response.writeHead(500).end());
		await until(({ connection }) => connection.problem === "refused");
		backend.instead.clear();
		await until(({ connection }) => connection.state === "online");
	});

	it("is not followed to another address", async () => {
		const other = await backendWith(finishedRun("elsewhere"));
		const backend = await backendWith();
		backend.instead.set("/api/runs", (_request, response) =>
			response.writeHead(302, { Location: `${other.address}/api/runs` }).end(),
		);
		const { until } = follow(backend);
		await until(({ connection }) => connection.state === "offline");
		assert.deepEqual(other.asked, []);
	});

	it("leaves a file's values out and names the file", async () => {
		const run = finishedRun("night-1");
		run.files["artifacts/global_metrics.json"] = undefined; // listed, but not there to read
		delete run.files["artifacts/image_quality.json"];
		const { until } = follow(await backendWith(run));
		const { measures } = await until(({ measures }) => measures);
		assert.deepEqual(measures?.unreadable, ["global_metrics.json"]);
		assert.deepEqual(measures?.missing, ["image_quality.json"]);
		assert.deepEqual([measures?.fwhm, measures?.starWidth], [null, null]);
		assert.equal(measures?.framesTotal, 300, "from the registration");
	});

	it("ends a run's connection that tells nonsense or too much, and says so", async () => {
		const backend = await backendWith(runningRun("night-2"));
		const { until } = follow(backend);
		await until(({ monitor }) => monitor?.state === "live");
		backend.say("{");
		await until(({ monitor }) => monitor?.problem === "badAnswer");
		await until(({ monitor }) => monitor?.problem === "none");
		backend.say(" ".repeat(9 * 1024 * 1024));
		await until(({ monitor }) => monitor?.problem === "tooLarge");
		await until(({ monitor }) => monitor?.problem === "none");
	});

	it("is not shown when it is of a run in another folder", async () => {
		const run = finishedRun("night-1");
		const backend = await backendWith(run);
		backend.instead.set("/api/runs", (_request, response) => {
			const { id, status, modified } = run;
			response.end(JSON.stringify({ items: [{ run_id: id, path: "/made-up/copy", name: id, status, modified }] }));
		});
		const { until } = follow(backend);
		const { monitor } = await until(({ monitor }) => monitor?.state === "failed");
		assert.equal(monitor?.problem, "otherFolder");
		assert.deepEqual(monitor.phases, []);
	});
});

describe("the choice", () => {
	it("shows the run chosen, and compares two, the older first, with what their configs differ in", async () => {
		const [older, newer] = [finishedRun("night-1", { seconds: 10 }), finishedRun("night-2", { day: 7 })];
		const { feed, until } = follow(await backendWith(newer, older));
		await until(({ monitor }) => monitor?.run.id === "night-2");
		feed.setChoice({ watched: refOf(older), compared: [refOf(newer), refOf(older)] });
		await until(({ monitor }) => sameRun(monitor?.run ?? null, older));
		const { comparison } = await until(({ comparison }) => comparison.state === "ready");
		assert.deepEqual(
			comparison.runs.map(({ run, seconds }) => [run.id, seconds]),
			[
				["night-1", 150],
				["night-2", 900],
			],
		);
		assert.deepEqual(comparison.changes, [{ key: "registration.star_topk", before: "105", after: "107" }]);
		// Of both the picture can be had, and is read once; of no other key any.
		const keys = comparison.runs.map(({ picture }) => picture!.key);
		assert.equal(new Set(keys).size, 2);
		for (const key of [...keys, ...keys]) assert.ok((await feed.file("picture", key))!.length > 0);
		assert.equal(feed.file("picture", "another"), undefined);
		feed.setChoice({ watched: null, compared: [] });
		await until(({ comparison }) => comparison.state === "none");
		assert.equal(feed.file("picture", keys[1]!), undefined, "nor once they aren't compared");
	});

	it("says when a config can't be read instead of showing no differences", async () => {
		const runs = [finishedRun("night-2", { day: 7 }), finishedRun("night-1")];
		runs[0]!.config = "a: [";
		const { until } = follow(await backendWith(...runs), { watched: null, compared: runs.map(refOf) });
		assert.equal((await until(({ comparison }) => comparison.state === "ready")).comparison.changes, null);
	});
});

describe("the run it is held against", () => {
	const night = (id: string, day: number, input?: string) =>
		finishedRun(id, { day, ...(input === undefined ? {} : { input }) });
	const readyAgainst = ({ against }: Told) => against.state === "ready" || against.state === "none";

	it("is the last completed one before it over the same lights", async () => {
		const broken = Object.assign(night("night-4", 8), { status: "failed" });
		const shown = night("night-5", 9);
		const { until } = follow(
			await backendWith(
				night("night-6", 10),
				shown,
				broken,
				night("other-lights", 7, "/made-up/elsewhere"),
				night("night-2", 6),
				night("night-1", 5),
			),
			{ watched: refOf(shown), compared: [] },
		);
		const { against } = await until(({ against }) => against.state === "ready");
		assert.deepEqual([against.rule, against.input, against.run?.run.id], ["sameInput", "/made-up/lights", "night-2"]);
		assert.deepEqual([against.run?.seconds, against.run?.measures?.pccResidual], [900, 0.05]);
	});

	it("is the last one ticked that isn't the shown one", async () => {
		const [shown, older, oldest] = [night("night-3", 8), night("night-2", 7), night("night-1", 5, "/made-up/else")];
		const backend = await backendWith(shown, older, oldest);
		const { until, feed } = follow(backend, { watched: null, compared: [refOf(oldest), refOf(shown)] });
		const { against } = await until(({ against }) => against.state === "ready");
		assert.deepEqual([against.rule, against.run?.run.id], ["chosen", "night-1"]);
		feed.setChoice({ watched: null, compared: [] });
		const later = await until(({ against }) => against.rule === "sameInput" && against.state === "ready");
		assert.equal(later.against.run?.run.id, "night-2");
	});

	it("is none when no earlier run has the same lights, or the run doesn't tell its own", async () => {
		const other = night("night-1", 5, "/made-up/elsewhere");
		const { until } = follow(await backendWith(night("night-2", 6), other));
		const { against } = await until((told) => told.measures && readyAgainst(told));
		assert.deepEqual([against.state, against.run, against.input], ["none", null, "/made-up/lights"]);
		const silent = night("night-2", 6, "");
		const alone = follow(await backendWith(silent, night("night-1", 5, "")));
		assert.deepEqual((await alone.until((told) => told.measures && readyAgainst(told))).against, {
			...NO_AGAINST,
			state: "none",
		});
	});

	it("is read once though the running run doesn't tell its lights, whose folder alone is asked for again", async () => {
		const run = runningRun("night-3");
		const [start] = run.events.splice(0, 1);
		const chosen = night("night-1", 5);
		const backend = await backendWith(run, chosen);
		const { until, feed } = follow(backend, { watched: null, compared: [refOf(chosen)] });
		const { against } = await until(
			({ against, comparison, measures }) => against.state === "ready" && comparison.state === "ready" && measures,
		);
		const id = Buffer.from("night-1").toString("base64url");
		const reads = () => backend.asked.filter((request) => request.includes(id)).length;
		const heads = () => backend.asked.filter((request) => request.includes("head=")).length;
		const [read, asked] = [reads(), heads()];
		await settled(() => heads() >= asked + 5);
		assert.equal(reads(), read, "nothing of the other run is read again");
		run.events.unshift(start!);
		const later = await until(({ against }) => against.input === "/made-up/lights");
		assert.equal(later.against.run, against.run, "its values stay");
		// Without a choice the folder is what finds the other run.
		feed.setChoice({ watched: null, compared: [] });
		assert.equal(
			(await until(({ against }) => against.rule === "sameInput" && against.run)).against.run?.run.id,
			"night-1",
		);
	});

	it("is found as soon as the running run tells its lights", async () => {
		const run = runningRun("night-3");
		const [start] = run.events.splice(0, 1);
		const { until } = follow(await backendWith(run, night("night-1", 5)));
		await until(({ against, measures }) => measures && against.state === "none");
		run.events.unshift(start!);
		assert.equal((await until(({ against }) => against.state === "ready")).against.run?.run.id, "night-1");
	});

	it("is looked for once, not at each read of the list", async () => {
		const backend = await backendWith(night("night-2", 6), night("night-1", 5, "/made-up/elsewhere"));
		const { until } = follow(backend);
		await until((told) => readyAgainst(told) && told.measures);
		const lists = () => backend.asked.filter((request) => request === "GET /api/runs").length;
		const heads = () => backend.asked.filter((request) => request.includes("head=")).length;
		const [before, listed] = [heads(), lists()];
		await settled(() => lists() >= listed + 5);
		assert.deepEqual([before, heads()], [2, 2]);
	});
});

it("tells every phase's result and the whole duration of a run with thousands of events", async () => {
	const runs = [finishedRun("night-2", { day: 6 }), finishedRun("night-1")];
	for (const run of runs) {
		const progress = Array.from({ length: 3000 }, (_, n) => ({
			type: "phase_progress",
			phase_name: "FORWARD_DRIZZLE",
			progress: n / 3000,
		}));
		const begun = run.events.findIndex(
			(event) => typeof event === "object" && "phase_name" in event && event.phase_name === "FORWARD_DRIZZLE",
		);
		run.events.splice(begun + 1, 0, ...progress);
	}
	const { until } = follow(await backendWith(...runs));
	const { measures, against } = await until(({ measures, against }) => measures && against.state === "ready");
	for (const one of [measures, against.run?.measures]) {
		assert.deepEqual([one?.outcomes.length, one?.outcomes[0]?.phase, one?.took], [15, "SCAN_INPUT", 17 * 60]);
	}
});

it("reads the whole log of a run once, for its log, its measures, the comparison and the run it is held against", async () => {
	const backend = await backendWith(finishedRun("night-2", { day: 6 }), finishedRun("night-1"));
	const { feed, until } = follow(backend);
	await until(({ protocol, measures, against }) => protocol && measures && against.state === "ready");
	const refs = backend.runs.map(({ id, dir }) => ({ id, dir }));
	feed.setChoice({ watched: null, compared: refs });
	await until(({ comparison, against }) => comparison.state === "ready" && against.rule === "chosen" && against.run);
	const whole = (id: string) => {
		const path = `/b64_${Buffer.from(id).toString("base64url")}/logs`;
		return backend.asked.filter((asked) => asked.includes(path) && asked.includes("tail=20000")).length;
	};
	assert.deepEqual([whole("night-2"), whole("night-1")], [1, 1]);
});

it("doesn't read a run's whole log again to tell why it ended once another one is shown", async () => {
	const stopped = runningRun("night-2");
	Object.assign(stopped, { status: "cancelled", current: null });
	const backend = await backendWith(stopped, finishedRun("night-1"));
	const { feed, until } = follow(backend);
	await until(({ protocol, endings }) => protocol && endings.length === 1);
	const [, { id, dir }] = backend.runs as [unknown, FakeRun];
	feed.setChoice({ watched: { id, dir }, compared: [] });
	const lists = () => backend.asked.filter((request) => request === "GET /api/runs").length;
	const before = lists();
	await settled(() => lists() >= before + 5);
	const path = `/b64_${Buffer.from("night-2").toString("base64url")}/logs`;
	assert.equal(backend.asked.filter((asked) => asked.includes(path) && asked.includes("tail=20000")).length, 1);
});

it("tells whether the measures were read after the run's end: those it had before aren't its evaluation", async () => {
	const run = runningRun("night-2");
	const backend = await backendWith(run);
	const { until } = follow(backend);
	assert.equal((await until(({ measures }) => measures)).measures?.afterEnd, false);
	// The backend is slow to list the files as the run ends.
	let list: (() => void) | undefined;
	backend.instead.set("/artifacts", (_request, response) => {
		list = () => response.end(JSON.stringify({ items: [] }));
	});
	Object.assign(run, finishedRun("night-2", { day: 7 }));
	backend.tell(run);
	const between = await until(({ monitor }) => monitor?.state === "ended");
	assert.equal(between.measures?.afterEnd, false);
	await settled(() => list !== undefined);
	backend.instead.clear();
	list!();
	await until(({ measures }) => measures?.afterEnd === true);
});

describe("the frames one by one", () => {
	it("are answered as the shown run has them, their key changing with them", async () => {
		const run = finishedRun("night-1", { night: CLOUDS });
		const { until, feed } = follow(await backendWith(run));
		const { measures } = await until(({ measures }) => measures);
		assert.equal(measures?.framesKey, feed.frames().key);
		assert.deepEqual([measures?.framesUsed, measures?.framesTotal], [32, 40]);
		assert.equal(feed.frames().correlation.length, 40);
		assert.equal(measures?.reference, 21);
		Object.assign(run.files, finishedRun("x", { night: { frames: 41 } }).files);
		run.modified = "2030-01-09T00:00:00Z";
		await until(({ measures: now }) => now && now.framesKey !== measures?.framesKey);
		assert.equal(feed.frames().fwhm.length, 41);
	});

	it("show already while the run goes on, without what isn't written yet", async () => {
		const run = runningRun("night-2");
		const { "artifacts/global_metrics.json": metrics } = framesFiles(CLOUDS);
		run.files = { "artifacts/global_metrics.json": metrics };
		const { until, feed } = follow(await backendWith(run));
		const { measures } = await until(({ measures }) => measures);
		assert.deepEqual([measures?.framesTotal, measures?.framesUsed, measures?.frameStats], [40, null, null]);
		assert.deepEqual([feed.frames().fwhm.length, feed.frames().group.length], [40, 0]);
	});
});

it("offers the backend's report only when the run has one, and reads it as it is", async () => {
	const [with_, without] = [finishedRun("night-2", { day: 7 }), finishedRun("night-1")];
	with_.files["artifacts/report.html"] = "<!doctype html><p>an invented report";
	const { until, feed } = follow(await backendWith(with_, without));
	const { monitor } = await until(({ monitor }) => monitor?.report);
	const bytes = await feed.file("report", monitor!.report!.key);
	assert.equal(Buffer.from(bytes!).toString(), "<!doctype html><p>an invented report");
	assert.equal(feed.file("picture", monitor!.report!.key), undefined);
	feed.setChoice({ watched: refOf(without), compared: [] });
	const other = await until(({ monitor }) => monitor?.run.id === "night-1" && monitor.picture);
	assert.equal(other.monitor?.report, null);
});

/** Waits until `is` holds of something the feed doesn't tell. */
async function settled(is: () => boolean): Promise<void> {
	while (!is()) await new Promise((resolve) => setTimeout(resolve, 5));
}
