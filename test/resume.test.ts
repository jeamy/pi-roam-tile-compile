// Resuming and stopping a run on the server: the plan and what speaks against it, that each is sent once however often
// and from wherever it is asked for, what becomes of one without an answer, and who may do it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, type PagePerson, refused, within } from "@earendil-works/pi-roam/v1/testing";
import type { Entry } from "../config/resume.ts";
import { type TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import type { Plan } from "../run-control.ts";
import { startOf } from "../send-once.ts";
import tableServer from "../server.ts";
import { Holds, keeperOf, LOST_MS } from "../shell/orders.ts";
import { FakeBackend, type FakeRun, finishedRun, runningRun } from "./fake-backend.ts";
import { RESUME_SCHEMA } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

type Table = Reference<typeof TableKind.contract>;
type Work = (table: Table, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
let tables = 0;
beforeEach(async () => {
	// A folder of its own for each case: the Pi remembers which one a resume may still begin in.
	run = finishedRun(`night-${++tables}`);
	run.config = "# the run's own\nregistration:\n  star_topk: 105 # kept\nbge:\n  method: auto\npcc:\n  k_max: 3.5\n";
	// Long over: what is asked of the backend from now on comes after it.
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	backend = await FakeBackend.start(run);
	backend.schema = RESUME_SCHEMA;
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	assert.ok(backend.asked.every((request) => !/\/status(\?|$)/.test(request)));
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function personAt(name: string, rung: "editor" | "admin" = "admin"): Promise<PagePerson> {
	const one = await k.person(name);
	if (rung === "admin") await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
	return one;
}
async function ready(table: Table, ctx: Ctx<PiRoamPrincipal>) {
	await until(table.config!, ({ state }) => state === "ready", within("the config", ctx));
	await until(table.monitor!, (monitor) => monitor?.state === "ended", within("the run", ctx));
	await until(table.protocol!, (protocol) => protocol !== null, within("the log", ctx));
}
async function atTable(work: Work, rung: "editor" | "admin" = "admin"): Promise<TableId> {
	const table = await k.thingIn(k.pi);
	await k.holding(await personAt("Ann", rung), k.pi, table, async (ref, ctx) => {
		await until(ref.config!, ({ state }) => state === "ready", within("the config", ctx));
		await until(ref.monitor!, (monitor) => monitor !== null && monitor.phases.length > 0, within("the run", ctx));
		await work(ref, ctx);
	});
	return table;
}

const refOf = ({ id, dir }: FakeRun) => ({ id, dir });
/** As if the answer to what was sent for `what` had stayed out for longer than it is waited for. */
const longAgo = (what: string, isNew = false) =>
	k.host.root(async (inner) => {
		const holds = keeperOf(await inner.get(Holds, {}));
		if (isNew) await holds.mark(what, inner, { address: backend.address });
		await holds.lost(what, inner, new Date(Date.now() - LOST_MS - 1000).toISOString());
	}, context);
const edit = (table: Table, ctx: Ctx<PiRoamPrincipal>, values: Record<string, string>) =>
	table.editParams!({ changes: Object.entries(values).map(([path, typed]) => ({ path, typed })), from: "hand" }, ctx);
const plan = (table: Table, ctx: Ctx<PiRoamPrincipal>, from: Entry | null = null, paths: string[] | null = null) =>
	table.planResume!({ run: refOf(run), paths, from }, ctx);
const start = (table: Table, ctx: Ctx<PiRoamPrincipal>, planned: Plan, paths: string[] | null = null, more = {}) =>
	table.startResume!(
		{ run: refOf(run), paths, from: planned.from, token: planned.token || "none", besideRun: false, ...more },
		ctx,
	);
const codes = ({ obstacles }: Plan) => obstacles.map(({ code, what }) => [code, what]);
const isOver = (table: Table, ctx: Ctx<PiRoamPrincipal>) =>
	until(table.monitor!, (monitor) => monitor?.state === "ended", within("the end", ctx));

describe("the plan", () => {
	it("takes over what counts, begins at the latest phase for it, and keeps the rest apart", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await edit(table, ctx, {
				"pcc.k_max": "2.5",
				"bge.method": "classic",
				"registration.star_topk": "200",
				"reconstruction.drizzle.min_clip_contributors": "7",
			});
			const all = await plan(table, ctx);
			assert.equal(all.kind, "ready", JSON.stringify(all));
			assert.equal(all.from, "BGE");
			assert.deepEqual(
				all.options
					.filter(({ isSaved }) => !isSaved)
					.map(({ key, before, after, chosen, from, useless }) => [key, before, after, chosen, from, useless]),
				[
					["bge.method", '"auto"', '"classic"', true, "BGE", ""],
					["pcc.k_max", "3.5", "2.5", true, "PCC", ""],
					["reconstruction.drizzle.min_clip_contributors", "5", "7", false, null, "notAllowed"],
					["registration.star_topk", "105", "200", false, null, "noEffect"],
				],
				"against the run's own config, not the shared one",
			);
			assert.deepEqual(all.rerun, [
				{ phase: "BGE", seconds: 60, at: "2020-01-05T20:13:00.000Z" },
				{ phase: "PCC", seconds: 60, at: "2020-01-05T20:14:00.000Z" },
				{ phase: "HYPERMETRIC_STRETCH", seconds: 60, at: "2020-01-05T20:15:00.000Z" },
			]);
			assert.equal(all.kept.length, 12);
			assert.deepEqual(all.files.map(({ path }) => path).sort(), [
				"artifacts/forward_drizzle_checkpoint.json",
				"artifacts/image_quality.json",
				"outputs/stacked_rgb_hms.fits",
				"outputs/stacked_rgb_pcc.fits",
			]);
			assert.equal(all.writesConfig, true);

			const one = await plan(table, ctx, null, ["pcc.k_max"]);
			assert.deepEqual([one.kind, one.from], ["ready", "PCC"]);
			const none = await plan(table, ctx, "ASTROMETRY", []);
			assert.deepEqual([none.kind, none.from, none.writesConfig, none.latest], ["ready", "ASTROMETRY", false, null]);
			assert.equal((await plan(table, ctx, null, [])).kind, "choose");
			const late = await plan(table, ctx, "HYPERMETRIC_STRETCH", ["bge.method"]);
			assert.deepEqual([late.kind, codes(late)], ["blocked", [["tooLate", "BGE"]]]);
		});
		assert.deepEqual(backend.resumes, []);
		assert.equal(backend.config.includes("classic"), false);
	});

	it("offers what the shared config says otherwise, and takes it over only when it is named", async () => {
		backend.config += "pcc:\n  k_max: 2.75\n";
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			const all = await plan(table, ctx);
			assert.deepEqual([all.kind, all.options.filter(({ chosen }) => chosen)], ["choose", []]);
			const saved = all.options.find(({ key }) => key === "pcc.k_max");
			assert.deepEqual([saved?.after, saved?.from, saved?.isSaved], ["2.75", "PCC", true]);
			const named = await plan(table, ctx, null, ["pcc.k_max"]);
			assert.deepEqual([named.kind, named.from], ["ready", "PCC"]);
			assert.equal((await start(table, ctx, named, ["pcc.k_max"])).kind, "started");
			assert.match(run.config, /k_max: 2\.75/);
		});
	});

	it("is none for a run whose config has an output outside its folder", async () => {
		const own = run.config;
		for (const [yaml, what] of [
			[
				"hypermetric_stretch:\n  output_rgb: /made-up/else.fits\n",
				"hypermetric_stretch.output_rgb: /made-up/else.fits",
			],
			["annotation:\n  output: ../../else.png\n", "annotation.output: ../../else.png"],
		]) {
			run.config = own + yaml;
			await atTable(async (table, ctx) => {
				await ready(table, ctx);
				const found = await plan(table, ctx, "PCC", []);
				assert.deepEqual([found.kind, codes(found)], ["blocked", [["outputPath", what]]]);
			});
		}
		assert.ok(backend.posts.every(({ path }) => !path.endsWith("/resume")));
	});

	it("takes a cancelled job whose process may still be ending for one that goes on, for a short while", async () => {
		const data = { run_id: run.id, run_dir: run.dir };
		const cancelled = (ago: number, exit_code: number | null) => ({
			...{ type: "resume", state: "cancelled", exit_code, data },
			ended_at: new Date(Date.now() - ago).toISOString(),
		});
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			backend.jobs.set("job_1", cancelled(1000, null));
			assert.deepEqual(codes(await plan(table, ctx, "PCC", [])), [["running", ""]]);
			assert.equal((await table.lookStop!({ run: refOf(run) }, ctx)).kind, "none", "it is stopped already");
			backend.jobs.set("job_1", cancelled(1000, 143));
			assert.equal((await plan(table, ctx, "PCC", [])).kind, "ready");
			backend.jobs.set("job_1", cancelled(120_000, null));
			assert.equal((await plan(table, ctx, "PCC", [])).kind, "ready");
		});
	});

	it("tells what the run lacks before it asks the backend", async () => {
		delete run.files["outputs/stacked_rgb_pcc.fits"];
		run.files["artifacts/forward_drizzle_checkpoint.json"] = { source_cache_retained: false };
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await edit(table, ctx, { "hypermetric_stretch.enabled": "false" });
			const { entries } = await plan(table, ctx, "PCC", []);
			assert.deepEqual(
				entries.map(({ phase, obstacle }) => [phase, obstacle?.code ?? ""]),
				[
					["GLOBAL_QUALITY", "cacheMissing"],
					["FORWARD_DRIZZLE", "cacheMissing"],
					["ASTROMETRY", ""],
					["BGE", ""],
					["PCC", ""],
					["HYPERMETRIC_STRETCH", "inputMissing"],
				],
			);
			assert.deepEqual(codes(await plan(table, ctx, "HYPERMETRIC_STRETCH", [])), [
				["inputMissing", "outputs/stacked_rgb_pcc.fits"],
			]);
			run.files["outputs/stacked_rgb_pcc.fits"] = "fits";
			run.config += "hypermetric_stretch:\n  enabled: false\n";
			assert.deepEqual(codes(await plan(table, ctx, "HYPERMETRIC_STRETCH", [])), [["stretchOff", ""]]);
		});
	});

	it("goes on from where a resume that didn't finish left the files, its changes counting too", async () => {
		run.files["artifacts/downstream_state.json"] = {
			latest_resume_phase: "BGE",
			config_yaml: run.config.replace("auto", "none"),
		};
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			const found = await plan(table, ctx, null, []);
			assert.deepEqual(found.leftover, [{ key: "bge.method", before: '"none"', after: '"auto"' }]);
			assert.deepEqual([found.kind, found.from], ["ready", "BGE"]);
			run.files["artifacts/downstream_state.json"] = { latest_resume_phase: "BGE", config_yaml: run.config };
			assert.deepEqual(codes(await plan(table, ctx, "PCC", [])), [["unfinished", "BGE"]]);
		});
	});

	it("tells each refusal of the dry run", async () => {
		const REFUSALS = [
			["run_scope_unsupported", "invented words", "scope", ""],
			["normalized_source_cache_missing", "invented words", "cacheMissing", ""],
			[
				"config_scope_mismatch",
				"X_CONFIG_SCOPE_MISMATCH: invented; changed outside scope: data, output",
				"mismatch",
			],
			[
				"config_scope_mismatch",
				"X_DOWNSTREAM_STATE_INCOMPLETE: PCC; resume from BGE or earlier",
				"unfinished",
				"BGE",
			],
			["unsupported_resume_phase", "invented words", "refused", ""],
			["", "an alias", "otherFolder", "", "RUN_ID_ALIAS_CONFLICT"],
			["", "two of them", "twoFolders", "", "RUN_ID_AMBIGUOUS"],
		] as const;
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			for (const [reason, message, code, what = "data, output", own] of REFUSALS) {
				backend.infeasible = { reason, message, ...(own === undefined ? {} : { code: own }) };
				const found = await plan(table, ctx, "PCC", []);
				assert.deepEqual([found.kind, codes(found)], ["blocked", [[code, what]]]);
				assert.equal(found.obstacles[0]?.words, message);
				assert.equal((await start(table, ctx, found, [])).kind, "blocked");
			}
		});
		assert.deepEqual(backend.resumes, []);
	});

	it("tells what the check of the new config finds", async () => {
		backend.check = { ok: false, errors: ["an invented error"], warnings: [], path_issues: [] };
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			const found = await plan(table, ctx, "PCC", []);
			assert.deepEqual([codes(found), found.errors], [[["invalid", ""]], ["an invented error"]]);
		});
		assert.ok(!backend.posts.some(({ path }) => path.endsWith("/resume")));
	});

	it("sends nothing to a backend that may not know a dry run", async () => {
		backend.entries = ["ASTROMETRY", "BGE", "PCC", "HYPERMETRIC_STRETCH"];
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			assert.deepEqual(codes(await plan(table, ctx, "PCC", [])), [["backend", ""]]);
		});
		assert.deepEqual(backend.posts, []);
	});

	it("isn't made when something of it can't be read", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			backend.instead.set("/api/jobs", (_request, response) => response.writeHead(500).end());
			const found = await plan(table, ctx, "PCC", []);
			assert.deepEqual([found.kind, found.problem], ["failed", "refused"]);
			assert.equal((await start(table, ctx, found, [])).kind, "blocked");
		});
		assert.deepEqual(backend.posts, []);
	});

	it("is of the run the table shows, in its own folder", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			const other = { id: run.id, dir: "/made-up/another" };
			const found = await table.planResume!({ run: other, paths: [], from: "PCC" }, ctx);
			assert.deepEqual(codes(found), [["notShown", ""]]);
			// The job of a run of the same id in another folder is seen as this run's in the backend's status.
			const data = { run_id: run.id, run_dir: other.dir };
			backend.jobs.set("job_9", { type: "resume", state: "running", data });
			assert.deepEqual(codes(await plan(table, ctx, "PCC", [])), [["running", ""]]);
			// Nobody can tell that the job is this run's.
			assert.equal((await table.lookStop!({ run: refOf(run) }, ctx)).kind, "shared");
			assert.equal((await table.stopRun!({ run: refOf(run), job: "job_9" }, ctx)).kind, "shared");
		});
		assert.deepEqual([backend.resumes, backend.stops], [[], []]);
	});
});

describe("a start", () => {
	it("sends the plan confirmed, changes the run's config alone, and follows the resume to its end", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await edit(table, ctx, { "pcc.k_max": "2.5", "registration.star_topk": "200" });
			const shared = backend.config;
			const planned = await plan(table, ctx);
			assert.deepEqual(await start(table, ctx, planned), { kind: "started", words: "" });
			assert.deepEqual(backend.resumes, [
				{
					path: backend.resumes[0]!.path,
					body: { from_phase: "PCC", run_dir: run.dir, config_yaml: run.config },
				},
			]);
			assert.equal(
				run.config,
				"# the run's own\nregistration:\n  star_topk: 105 # kept\nbge:\n  method: auto\npcc:\n  k_max: 2.5\n",
			);
			assert.equal(backend.config, shared);
			assert.equal(Object.keys(table.draft!.value.edits).length, 2, "the draft stays");
			assert.equal(table.control!.value.resume?.state, "started");

			await until(table.monitor!, (monitor) => monitor?.state === "live", within("the resume", ctx));
			await until(table.runs!, (runs) => runs[0]?.status === "running", within("the list", ctx));
			assert.deepEqual(codes(await plan(table, ctx, "PCC", [])), [["running", ""]]);
			// The backend goes on showing PCC as running at 0: the log knows better.
			const log = (type: string, phase_name: string, more = {}) =>
				run.events.push({ type, phase_name, ts: new Date().toISOString(), ...more });
			log("phase_start", "ASTROMETRY");
			log("phase_end", "ASTROMETRY", { status: "skipped", reason: "existing_wcs" });
			log("phase_start", "PCC");
			log("phase_end", "PCC", { status: "ok" });
			log("phase_start", "HYPERMETRIC_STRETCH");
			log("phase_progress", "HYPERMETRIC_STRETCH", { progress: 0.5 });
			backend.say(JSON.stringify({ type: "phase_start", payload: {} }));
			const { phases } = (await until(
				table.monitor!,
				(monitor) => monitor?.phase === "HYPERMETRIC_STRETCH",
				within("the stretch", ctx),
			))!;
			assert.deepEqual(
				phases.slice(-4).map(({ name, status, progress }) => [name, status, progress]),
				[
					["ASTROMETRY", "ok", 1],
					["BGE", "ok", 1],
					["PCC", "ok", 1],
					["HYPERMETRIC_STRETCH", "running", 0.5],
				],
			);
			log("phase_end", "HYPERMETRIC_STRETCH", { status: "ok" });
			run.files["artifacts/image_quality.json"] = {
				star_profiles: { status: "measured", halfmax_diameter_px: 2.25 },
			};
			const picture = table.monitor!.value?.picture?.key;
			backend.end(run, "completed");
			await isOver(table, ctx);
			await until(table.measures!, (measures) => measures?.starWidth === 2.25, within("the new measures", ctx));
			await until(table.monitor!, (monitor) => monitor?.picture?.key !== picture, within("the new picture", ctx));
			const steps = table.protocol!.value!.steps;
			assert.ok(steps.some(({ kind, phase }) => kind === "resume" && phase === "PCC"));
			assert.equal(table.protocol!.value!.ending, null);
		});
	});

	it("is sent once: pressed twice, by two people, and from two tables", async () => {
		const second = await k.thingIn(k.pi);
		const ben = await personAt("Ben");
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await k.holding(ben, k.pi, second, async (other, otherCtx) => {
				await ready(other, otherCtx);
				const planned = await plan(table, ctx, "PCC", []);
				const theirs = await plan(other, otherCtx, "BGE", []);
				const answers = await Promise.all([
					start(table, ctx, planned, []),
					start(table, ctx, planned, []),
					start(other, otherCtx, theirs, []),
				]);
				assert.deepEqual(answers.map(({ kind }) => kind).sort(), ["blocked", "blocked", "started"]);
			});
		});
		assert.equal(backend.resumes.length, 1);
	});

	it("does nothing when what was confirmed is no longer so", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await edit(table, ctx, { "pcc.k_max": "2.5" });
			const planned = await plan(table, ctx);
			run.config = run.config.replace("105", "106");
			assert.equal((await start(table, ctx, planned)).kind, "moved", "the run's config");
			const again = await plan(table, ctx);
			await edit(table, ctx, { "pcc.k_max": "2.6" });
			assert.equal((await start(table, ctx, again)).kind, "moved", "the draft");
			const third = await plan(table, ctx);
			assert.equal((await start(table, ctx, { ...third, from: "BGE" })).kind, "moved", "another phase");
			assert.equal((await start(table, ctx, { ...third, token: "" })).kind, "moved", "none was shown");
		});
		assert.deepEqual(backend.resumes, []);
	});

	it("asks once more while another run is computed", async () => {
		backend.runs.push({ ...runningRun("another"), modified: "2019-01-01T00:00:00Z" });
		backend.jobs.set("job_7", { type: "run", state: "running", run_id: "another", data: { runs_dir: "/made-up" } });
		const table = await k.thingIn(k.pi);
		await k.holding(await personAt("Ann"), k.pi, table, async (ref, ctx) => {
			await until(ref.runs!, (runs) => runs.length === 2, within("the runs", ctx));
			await ref.watchRun!({ run: refOf(run) }, ctx);
			await until(ref.monitor!, (monitor) => monitor?.run.id === run.id, within("the run", ctx));
			await ready(ref, ctx);
			const planned = await plan(ref, ctx, "PCC", []);
			assert.deepEqual([planned.kind, planned.others], ["ready", ["another"]]);
			assert.equal((await start(ref, ctx, planned, [])).kind, "beside");
			assert.deepEqual(backend.resumes, []);
			assert.equal((await start(ref, ctx, planned, [], { besideRun: true })).kind, "started");
		});
	});

	it("isn't made of a run that is computed", async () => {
		backend.begin(run, "BGE");
		await atTable(async (table, ctx) => {
			const planned = await plan(table, ctx, "PCC", []);
			assert.deepEqual([planned.kind, codes(planned)], ["blocked", [["running", ""]]]);
			assert.equal((await start(table, ctx, planned, [])).kind, "blocked");
		});
		assert.deepEqual(backend.resumes, []);
		assert.ok(!backend.posts.some(({ path }) => path.endsWith("/resume")), "not even tried");
	});

	it("tells a refusal in the backend's words, and lets a person try again", async () => {
		backend.onResume = "refuse";
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			const planned = await plan(table, ctx, "PCC", []);
			assert.deepEqual(await start(table, ctx, planned, []), { kind: "refused", words: "an invented refusal" });
			assert.equal(table.control!.value.resume?.state, "refused");
			backend.onResume = "start";
			assert.equal((await start(table, ctx, await plan(table, ctx, "PCC", []), [])).kind, "started");
		});
	});

	for (const how of ["vanish", "late"] as const) {
		it(`finds the job of one whose answer was lost (${how}), and sends no second one`, async () => {
			backend.onResume = how;
			const second = await k.thingIn(k.pi);
			await atTable(async (table, ctx) => {
				await ready(table, ctx);
				const planned = await plan(table, ctx, "PCC", []);
				assert.equal((await start(table, ctx, planned, [])).kind, "unclear");
				assert.equal((await start(table, ctx, planned, [])).kind, "blocked");
				await k.holding(await personAt("Ben"), k.pi, second, async (other, otherCtx) => {
					await until(other.config!, ({ state }) => state === "ready", within("the config", otherCtx));
					await until(other.monitor!, (monitor) => (monitor?.phases.length ?? 0) > 0, within("the run", otherCtx));
					assert.equal((await plan(other, otherCtx, "PCC", [])).kind, "blocked", "another table waits too");
				});
				const { resume } = await until(
					table.control!,
					({ resume }) => resume?.state === "started",
					within("the job", ctx),
				);
				assert.equal(resume?.job, "job_1");
			});
			assert.equal(backend.resumes.length, 1);
		});
	}

	it("stays unclear without an answer and a job, also over a restart of the Pi, and is never sent again", async () => {
		backend.onResume = "lose";
		const id = await atTable(async (table, ctx) => {
			await ready(table, ctx);
			assert.equal((await start(table, ctx, await plan(table, ctx, "PCC", []), [])).kind, "unclear");
		});
		await k.reload();
		await k.holding(await personAt("Ben"), k.pi, id, async (table, ctx) => {
			await ready(table, ctx);
			assert.equal(table.control!.value.resume?.state, "unclear");
			assert.ok(codes(await plan(table, ctx, "PCC", [])).some(([code]) => code === "unclear"));
			await table.askAgain!(ctx);
			await new Promise((done) => setTimeout(done, 500));
		});
		assert.equal(backend.resumes.length, 1);
	});

	it("holds its folder for every table and past a restart, until a person has seen what is known and frees it", async () => {
		backend.onResume = "lose";
		const second = await k.thingIn(k.pi);
		const sender = await atTable(async (table, ctx) => {
			await ready(table, ctx);
			assert.equal((await start(table, ctx, await plan(table, ctx, "PCC", []), [])).kind, "unclear");
		});
		await k.reload();
		backend.onResume = "start";
		// The table that sent it stays closed.
		await k.holding(await personAt("Ben"), k.pi, second, async (table, ctx) => {
			await ready(table, ctx);
			assert.deepEqual(codes(await plan(table, ctx, "PCC", [])), [["unclear", ""]]);
			const at = { run: refOf(run) };
			assert.equal((await table.lookUnclear!(at, ctx)).kind, "waiting");
			assert.equal((await table.releaseUnclear!({ ...at, token: "x", gone: false }, ctx)).kind, "waiting");
			await longAgo(run.dir);
			assert.deepEqual(codes(await plan(table, ctx, "PCC", [])), [["unclear", "late"]]);
			const known = await table.lookUnclear!(at, ctx);
			assert.equal(known.kind, "ready");
			assert.deepEqual([known.jobs, known.events, known.log?.type], [[], [], "run_end"]);
			assert.equal((await table.releaseUnclear!({ ...at, token: "x", gone: false }, ctx)).kind, "moved");
			assert.equal((await table.releaseUnclear!({ ...at, token: known.token, gone: false }, ctx)).kind, "released");
			assert.equal((await plan(table, ctx, "PCC", [])).kind, "ready");
		});
		// The table that sent it looks again: it doesn't take the folder back.
		await k.holding(await personAt("Cleo"), k.pi, sender, async (table, ctx) => {
			await ready(table, ctx);
			await until(table.control!, ({ resume }) => resume?.state === "notFound", within("the settling", ctx));
			assert.equal((await plan(table, ctx, "PCC", [])).kind, "ready");
		});
		assert.equal(backend.resumes.length, 1);
	});

	it("is looked for at the backend it was sent to alone, whatever the table asks by now", async () => {
		backend.onResume = "lose";
		const other = await FakeBackend.start(finishedRun("elsewhere"));
		try {
			await atTable(async (table, ctx) => {
				await ready(table, ctx);
				await start(table, ctx, await plan(table, ctx, "PCC", []), []);
				assert.equal(table.control!.value.resume?.address, backend.address);
				process.env.TILE_COMPILE_ADDRESS = other.address;
				await longAgo(run.dir);
				const data = { run_id: run.id, run_dir: run.dir };
				backend.jobs.set("job_9", { type: "resume", state: "running", data });
				const known = await table.lookUnclear!({ run: refOf(run) }, ctx);
				assert.deepEqual([known.kind, known.jobs.map(({ id }) => id)], ["active", ["job_9"]]);
			});
			assert.ok(
				other.asked.every((request) => !request.includes(run.id)),
				other.asked.join("\n"),
			);
		} finally {
			await other.down();
		}
	});

	it("is noted although everyone left before the answer came, and so is a stop", async () => {
		/** Sends by `send`, leaves once the backend has it, and comes back later than a table without anyone stays. */
		const leaving = async (
			id: TableId,
			send: Work,
			isIt: (path: string) => boolean,
			back: (answer: () => void) => Work,
		) => {
			let answer = () => {};
			const held = new Promise<void>((done) => {
				answer = done;
			});
			await k.holding(await personAt(`Ann-${isIt("/cancel")}`), k.pi, id, async (table, ctx) => {
				let isThere = false;
				await send(table, ctx);
				backend.hold = (path) => {
					if (!isIt(path)) return undefined;
					isThere = true;
					return held;
				};
				// The object it was asked of is left as well.
				while (!isThere) await new Promise((done) => setTimeout(done, 20));
			});
			await new Promise((done) => setTimeout(done, 11_500));
			await k.holding(await personAt(`Ben-${isIt("/cancel")}`), k.pi, id, back(answer));
		};
		const id = await k.thingIn(k.pi);
		// The dry run goes the same way first.
		let resumes = 0;
		await leaving(
			id,
			async (table, ctx) => {
				await ready(table, ctx);
				const planned = await plan(table, ctx, "PCC", []);
				void start(table, ctx, planned, []).catch(() => {});
			},
			(path) => path.endsWith("/resume") && ++resumes === 2,
			(answer) => async (table, ctx) => {
				await until(table.control!, ({ resume }) => resume?.state === "sending", within("on its way", ctx));
				answer();
				await until(table.control!, ({ resume }) => resume?.state === "started", within("the answer", ctx));
				await until(table.monitor!, (monitor) => monitor?.state === "live", within("the resume", ctx));
			},
		);
		await leaving(
			id,
			async (table, ctx) => {
				await until(table.monitor!, (monitor) => monitor?.state === "live", within("the resume", ctx));
				void table.stopRun!({ run: refOf(run), job: "job_1" }, ctx).catch(() => {});
			},
			(path) => path.endsWith("/cancel"),
			(answer) => async (table, ctx) => {
				await until(table.control!, ({ stop }) => stop?.state === "sending", within("on its way", ctx));
				answer();
				await until(table.control!, ({ stop }) => stop?.state === "requested", within("the answer", ctx));
			},
		);
		assert.deepEqual([backend.resumes.length, backend.stops.length], [1, 1]);
	});

	it("tells of another one that is on its way, which no job shows yet", async () => {
		const other = finishedRun(`${run.id}-other`);
		backend.runs.push(other);
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			const planned = await plan(table, ctx, "PCC", []);
			await k.host.root(async (inner) => {
				const holds = keeperOf(await inner.get(Holds, {}));
				await holds.mark(other.dir, inner, { address: backend.address, run: other.id });
			}, context);
			assert.equal((await start(table, ctx, planned, [])).kind, "moved");
			const now = await plan(table, ctx, "PCC", []);
			assert.deepEqual([now.kind, now.others], ["ready", [other.id]]);
			assert.equal((await start(table, ctx, now, [])).kind, "beside");
		});
		assert.equal(backend.resumes.length, 0);
	});

	it("can be freed when the backend it was sent to is gone, with a word of its own for that", async () => {
		backend.onResume = "lose";
		// The same machine under a new port: it has the run, and nothing of what was sent.
		const moved = await FakeBackend.start(run);
		try {
			await atTable(async (table, ctx) => {
				await ready(table, ctx);
				await start(table, ctx, await plan(table, ctx, "PCC", []), []);
				await longAgo(run.dir);
				const old = backend.address;
				await backend.down();
				process.env.TILE_COMPILE_ADDRESS = moved.address;
				const at = { run: refOf(run) };
				const known = await table.lookUnclear!(at, ctx);
				assert.deepEqual([known.kind, known.gone, known.log?.type], ["ready", old, "run_end"]);
				const free = (gone: boolean) => table.releaseUnclear!({ ...at, token: known.token, gone }, ctx);
				assert.equal((await free(false)).kind, "moved");
				assert.equal((await free(true)).kind, "released");
				await backend.up();
			});
		} finally {
			await moved.down();
		}
	});

	it("frees what was shown and no more: a hold that came since stays, and so does the one shown", async () => {
		backend.onResume = "lose";
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await start(table, ctx, await plan(table, ctx, "PCC", []), []);
			await longAgo(run.dir);
			const at = { run: refOf(run) };
			const known = await table.lookUnclear!(at, ctx);
			// A new run that got no answer either, noted after the person looked.
			await longAgo(startOf(backend.address), true);
			assert.equal((await table.releaseUnclear!({ ...at, token: known.token, gone: false }, ctx)).kind, "moved");
			await k.host.root(async (inner) => {
				const holds = keeperOf(await inner.get(Holds, {}));
				for (const what of [run.dir, startOf(backend.address)]) assert.ok(await holds.isOpen(what, inner), what);
			}, context);
		});
	});

	it("isn't freed while a job of the run goes on", async () => {
		backend.onResume = "lose";
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await start(table, ctx, await plan(table, ctx, "PCC", []), []);
			await longAgo(run.dir);
			const data = { run_id: run.id, run_dir: "/made-up/another" };
			backend.jobs.set("job_9", { type: "resume", state: "running", data });
			const at = { run: refOf(run) };
			const known = await table.lookUnclear!(at, ctx);
			assert.deepEqual([known.kind, known.jobs.map(({ id }) => id)], ["active", ["job_9"]]);
			assert.equal((await table.releaseUnclear!({ ...at, token: known.token, gone: false }, ctx)).kind, "active");
		});
	});

	it("is not carried out, and held for nobody, where the backend says the folder is worked in", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			for (const [busy, kind] of [
				["job_stopping", "stopping"],
				["job_running", "active"],
				["being_deleted", "deleting"],
				["log_recent", "recent"],
				["process_unknown_run", "someRun"],
			] as const) {
				backend.busy = busy;
				assert.equal((await start(table, ctx, await plan(table, ctx, "PCC", []), [])).kind, kind);
				assert.equal(table.control!.value.resume?.state, "refused");
			}
			backend.infeasible = { code: "RUN_ACTIVE", reason: "job_stopping", message: "invented busy" };
			assert.deepEqual(codes(await plan(table, ctx, "PCC", [])), [["running", "stopping"]]);
		});
	});

	it("is refused, not unclear, when nobody took the connection", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			const planned = await plan(table, ctx, "PCC", []);
			await backend.down();
			assert.equal((await start(table, ctx, planned, [])).kind, "blocked");
			assert.equal(table.control!.value.resume, null);
			await backend.up();
		});
		assert.deepEqual(backend.resumes, []);
	});

	it("tells why one ended at once", async () => {
		backend.onResume = "fail";
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			assert.equal((await start(table, ctx, await plan(table, ctx, "PCC", []), [])).kind, "started");
			const protocol = await until(table.protocol!, (protocol) => protocol?.ending != null, within("the end", ctx));
			const { kind, resumed, phase, exitCode } = protocol!.ending!;
			assert.deepEqual([kind, resumed, phase, exitCode], ["vanished", true, "PCC", 1]);
			const monitor = await until(
				table.monitor!,
				(monitor) => monitor?.phases.at(-2)?.status === "aborted",
				within("the phase broken off", ctx),
			);
			assert.equal(monitor?.phases[0]?.status, "ok");
		});
	});
});

describe("a stop", () => {
	it("ends the run's job once, and the run tells it", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			assert.equal((await table.lookStop!({ run: refOf(run) }, ctx)).kind, "none");
			await start(table, ctx, await plan(table, ctx, "PCC", []), []);
			await until(table.monitor!, (monitor) => monitor?.state === "live", within("the resume", ctx));
			const look = await table.lookStop!({ run: refOf(run) }, ctx);
			assert.deepEqual(look, { kind: "ready", job: "job_1", type: "resume", waiting: 0 });
			assert.equal((await table.stopRun!({ run: refOf(run), job: "job_0" }, ctx)).kind, "moved");
			const stop = () => table.stopRun!({ run: refOf(run), job: "job_1" }, ctx);
			assert.deepEqual(
				(await Promise.all([stop(), stop()])).map(({ kind }) => kind),
				["requested", "none"],
			);
			const protocol = await until(table.protocol!, (protocol) => protocol?.ending != null, within("the end", ctx));
			assert.deepEqual([protocol!.ending!.kind, protocol!.ending!.exitCode], ["stopped", 143]);
		});
		assert.deepEqual(
			backend.stops.map(({ path }) => path),
			["/api/jobs/job_1/cancel"],
		);
	});

	it("and a resume carry nothing out where the run's id is that of two folders, and name them", async () => {
		const details = { run_dirs: ["/made-up/a", "/made-up/b"] };
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			const planned = await plan(table, ctx, "PCC", []);
			backend.twoFolders = details.run_dirs;
			const went = await start(table, ctx, planned, []);
			assert.deepEqual([went.kind, went.words], ["twoFolders", "/made-up/a, /made-up/b"]);
			assert.equal(table.control!.value.resume?.state, "refused");
			backend.twoFolders = undefined;
			assert.equal((await start(table, ctx, await plan(table, ctx, "PCC", []), [])).kind, "started");
			backend.instead.set("/cancel", (_request, response) => {
				response.writeHead(409, { "Content-Type": "application/json" });
				return response.end(JSON.stringify({ error: { code: "RUN_ID_AMBIGUOUS", message: "invented", details } }));
			});
			const { job } = await table.lookStop!({ run: refOf(run) }, ctx);
			const stopped = await table.stopRun!({ run: refOf(run), job }, ctx);
			assert.deepEqual([stopped.kind, stopped.words], ["twoFolders", "/made-up/a, /made-up/b"]);
		});
		assert.ok(backend.resumes.every(({ body }) => body.run_dir === run.dir));
	});

	it("ends the job confirmed alone, whatever else has the run's id", async () => {
		const data = { run_id: run.id, run_dir: "/made-up/another" };
		backend.begin(run, "BGE");
		backend.jobs.set("job_9", { type: "resume", state: "running", data });
		await atTable(async (table, ctx) => {
			const { kind, job } = await table.lookStop!({ run: refOf(run) }, ctx);
			assert.deepEqual([kind, job], ["ready", "job_1"]);
			assert.equal((await table.stopRun!({ run: refOf(run), job }, ctx)).kind, "requested");
		});
		assert.equal(backend.jobs.get("job_9")?.state, "running");
	});

	it("isn't offered when the run has more than one job of its own", async () => {
		backend.begin(run, "BGE");
		backend.begin(run, "PCC");
		await atTable(async (table, ctx) => {
			assert.equal((await table.lookStop!({ run: refOf(run) }, ctx)).kind, "several");
			assert.equal((await table.stopRun!({ run: refOf(run), job: "job_1" }, ctx)).kind, "several");
		});
		assert.deepEqual(backend.stops, []);
	});

	it("goes to no other backend than the one the job was looked up at", async () => {
		const other = await FakeBackend.start(finishedRun("elsewhere"));
		backend.begin(run, "BGE");
		try {
			const table = await k.thingIn(k.pi);
			await k.holding(await personAt("Ann"), k.pi, table, async (ref, ctx) => {
				await until(ref.monitor!, (monitor) => monitor !== null, within("the run", ctx));
				const { job } = await ref.lookStop!({ run: refOf(run) }, ctx);
				backend.hold = async (path) => {
					if (path !== "/api/jobs") return;
					backend.hold = () => undefined;
					// What an owner's new address does to the next read of it.
					process.env.TILE_COMPILE_ADDRESS = other.address;
				};
				assert.equal((await ref.stopRun!({ run: refOf(run), job }, ctx)).kind, "moved");
			});
			assert.deepEqual([backend.stops, other.stops], [[], []]);
		} finally {
			await other.down();
		}
	});

	it("whose answer was lost is looked for, and not sent again", async () => {
		backend.onStop = "vanish";
		backend.begin(run, "BGE");
		await atTable(async (table, ctx) => {
			const { job } = await table.lookStop!({ run: refOf(run) }, ctx);
			assert.equal((await table.stopRun!({ run: refOf(run), job }, ctx)).kind, "unclear");
			await until(table.control!, ({ stop }) => stop?.state === "requested", within("the stop", ctx));
		});
		assert.equal(backend.stops.length, 1);
	});

	it("ends the process of a run without a job, in its folder alone, where the backend names it", async () => {
		run.status = "running";
		run.phases.at(-1)!.status = "running";
		await atTable(async (table, ctx) => {
			assert.equal((await table.lookStop!({ run: refOf(run) }, ctx)).kind, "none", "a backend that names none");
			backend.orphan = { dir: run.dir, pid: 4711 };
			const look = await table.lookStop!({ run: refOf(run) }, ctx);
			assert.deepEqual(look, { kind: "ready", job: "process 4711", type: "process", waiting: 0 });
			// Another process there by now isn't the one confirmed.
			backend.orphan.pid = 4712;
			assert.equal((await table.stopRun!({ run: refOf(run), job: look.job }, ctx)).kind, "moved");
			assert.deepEqual(backend.stops, []);
			const job = "process 4712";
			assert.equal((await table.stopRun!({ run: refOf(run), job }, ctx)).kind, "requested");
			assert.equal((await table.stopRun!({ run: refOf(run), job }, ctx)).kind, "none");
		});
		const id = `b64_${Buffer.from(run.id).toString("base64url")}`;
		assert.deepEqual(
			backend.stops.map(({ path, body }) => [path.replace(id, run.id), body]),
			[[`/api/runs/${run.id}/stop`, { run_dir: run.dir }]],
		);
		assert.deepEqual(backend.resumes, []);
	});

	it("never asks a backend that doesn't know a dry run whether there is a process", async () => {
		run.status = "running";
		backend.entries = ["STACKING"];
		backend.orphan = { dir: run.dir, pid: 4711 };
		await atTable(async (table, ctx) => {
			assert.equal((await table.lookStop!({ run: refOf(run) }, ctx)).kind, "none");
		});
		assert.deepEqual(backend.posts, []);
	});

	it("names the runs of a queue that won't begin", async () => {
		const queued = { ...run, id: "queue/item-1", dir: "/made-up/queue/item-1", status: "running" };
		backend.runs = [queued];
		const queue = [
			{ run_id: queued.id, state: "running", job_id: "child" },
			{ run_id: "queue/item-2", state: "pending" },
			{ run_id: "queue/item-3", state: "pending" },
		];
		const data = { run_id: queued.id, runs_dir: "/made-up", queue };
		backend.jobs.set("queue", { type: "run_queue", state: "running", data });
		backend.jobs.set("child", { type: "run", state: "running", run_id: queued.id, data: {} });
		await atTable(async (table, ctx) => {
			const look = await table.lookStop!({ run: refOf(queued) }, ctx);
			assert.deepEqual(look, { kind: "ready", job: "child", type: "run", waiting: 2 });
		});
	});
});

describe("who may", () => {
	it("is an Admin of the Pi alone", async () => {
		await atTable(async (table, ctx) => {
			await until(table.monitor!, (monitor) => monitor?.state === "ended", within("the run", ctx));
			const at = refOf(run);
			await refused(plan(table, ctx, "PCC", []), "forbidden", "onlyPiAdmin");
			const wanted = { run: at, paths: [], from: "PCC" as const, token: "x", besideRun: true };
			await refused(table.startResume!(wanted, ctx), "forbidden", "onlyPiAdmin");
			await refused(table.lookStop!({ run: at }, ctx), "forbidden", "onlyPiAdmin");
			await refused(table.stopRun!({ run: at, job: "x" }, ctx), "forbidden", "onlyPiAdmin");
		}, "editor");
		assert.deepEqual(backend.posts, []);
	});

	it("is asked again right before it is sent: the right may have gone while the plan was made anew", async () => {
		const table = await k.thingIn(k.pi);
		const ann = await personAt("Ann");
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await ready(ref, ctx);
			const planned = await plan(ref, ctx, "PCC", []);
			backend.hold = async (path) => {
				if (!path.endsWith("/validate")) return;
				backend.hold = () => undefined;
				await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "editor");
			};
			await assert.rejects(start(ref, ctx, planned, []));
		});
		assert.deepEqual(backend.resumes, []);
	});
});

it("sends nothing by being opened, shown again, reconnected or planned", async () => {
	const id = await atTable(async (table, ctx) => {
		await ready(table, ctx);
		await edit(table, ctx, { "pcc.k_max": "2.5" });
		for (const from of ["PCC", "BGE", null] as const) await plan(table, ctx, from);
		await backend.down();
		await until(table.connection!, ({ state }) => state === "offline", within("away", ctx));
		await backend.up();
		await table.askAgain!(ctx);
		await until(table.connection!, ({ state }) => state === "online", within("back", ctx));
	});
	await k.reload();
	await k.holding(await personAt("Ben"), k.pi, id, async (table, ctx) => {
		await ready(table, ctx);
		await plan(table, ctx);
	});
	assert.ok(backend.posts.some(({ body }) => body.dry_run === true));
	assert.deepEqual([backend.resumes, backend.stops], [[], []]);
	assert.ok(backend.posts.every(({ path, body }) => path === "/api/config/validate" || body.dry_run === true));
});

describe("the live editor", () => {
	it("keeps its steps through a resume, begins nothing while it is computed, and puts them onto the new result", async () => {
		await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await until(table.monitor!, (monitor) => monitor?.picture != null, within("the picture", ctx));
			const step = { type: "invert", params: "{}" };
			await table.editorOrder!({ order: { kind: "open", sure: true } }, ctx);
			await until(table.editor!, ({ phase }) => phase === "open", within("the editor", ctx));
			await table.editorOrder!({ order: { kind: "apply", seen: table.editor!.value.picture, step } }, ctx);
			await until(table.editor!, ({ steps }) => steps.length === 1, within("the step", ctx));
			const source = table.editor!.value.source;

			const planned = await plan(table, ctx, "PCC", []);
			assert.ok(
				planned.files.every(({ path }) => path !== "outputs/live_edit.fits"),
				"it isn't replaced",
			);
			await start(table, ctx, planned, []);
			await until(table.monitor!, (monitor) => monitor?.state === "live", within("the resume", ctx));
			backend.editor.forget();
			const created = backend.posts.filter(({ path }) => path.endsWith("/create")).length;
			await table.editorOrder!({ order: { kind: "undo", seen: table.editor!.value.picture } }, ctx);
			await table.editorOrder!({ order: { kind: "open", sure: true } }, ctx);
			assert.equal(backend.posts.filter(({ path }) => path.endsWith("/create")).length, created);
			assert.equal(table.editor!.value.steps.length, 1);

			// It breaks off: its files may be of both computations.
			backend.end(run, "failed");
			await isOver(table, ctx);
			await until(table.editor!, ({ offer }) => offer === "unclear", within("the doubt", ctx));
			await table.editorOrder!({ order: { kind: "undo", seen: table.editor!.value.picture } }, ctx);
			await until(table.editor!, ({ trouble }) => trouble === "unclearResult", within("the refusal", ctx));
			assert.equal(backend.posts.filter(({ path }) => path.endsWith("/create")).length, created);

			// The phases take as long as before: only the end of another resume tells its result from the earlier one.
			await start(table, ctx, await plan(table, ctx, "PCC", []), []);
			await until(table.monitor!, (monitor) => monitor?.state === "live", within("the next resume", ctx));
			assert.equal(table.editor!.value.offer, "none");
			backend.end(run, "completed");
			await isOver(table, ctx);
			await until(table.editor!, ({ offer }) => offer === "same", within("the new result", ctx));
			await table.editorOrder!({ order: { kind: "restart", seen: table.editor!.value.picture, sure: true } }, ctx);
			const now = await until(table.editor!, ({ source: at }) => at !== source, within("the steps on it", ctx));
			assert.deepEqual([now!.phase, now!.steps, now!.asides], ["open", [step], []]);
		});
	});

	it("frees the backend's memory once nobody has the table, and isn't begun while a resume may still come", async () => {
		const table = await atTable(async (table, ctx) => {
			await ready(table, ctx);
			await until(table.monitor!, (monitor) => monitor?.picture != null, within("the picture", ctx));
			await table.editorOrder!({ order: { kind: "open", sure: true } }, ctx);
			assert.equal(backend.editor.sessions.size, 1);
		});
		await k.reload();
		const end = Date.now() + 5000;
		while (backend.editor.sessions.size > 0 && Date.now() < end) await new Promise((done) => setTimeout(done, 20));
		assert.equal(backend.editor.sessions.size, 0);
		await k.holding(await personAt("Ben"), k.pi, table, async (table, ctx) => {
			await ready(table, ctx);
			await until(table.monitor!, (monitor) => monitor?.picture != null, within("the picture", ctx));
			backend.onResume = "lose";
			assert.equal((await start(table, ctx, await plan(table, ctx, "PCC", []), [])).kind, "unclear");
			await table.editorOrder!({ order: { kind: "open", sure: true } }, ctx);
			await until(table.editor!, ({ trouble }) => trouble === "maybeComputing", within("the refusal", ctx));
			assert.equal(backend.editor.sessions.size, 0);
		});
	});
});
