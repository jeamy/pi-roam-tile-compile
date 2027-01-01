// Who writes into a folder: the backend's jobs and what this Pi sent without an answer, with links followed; and that a
// resume keeps away from a run one of the tools writes into.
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
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { BackendFailure } from "../backend/failure.ts";
import { TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { Holds, keeperOf } from "../shell/orders.ts";
import { orderOf } from "../tools/model.ts";
import { holdOfFiles, type Writer, writersInto } from "../writers.ts";
import { FakeBackend, type FakeRun, finishedRun } from "./fake-backend.ts";
import { TOOLS_SCHEMA } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
let nth = 0;
beforeEach(async () => {
	run = finishedRun(`night-w${++nth}`);
	// Long over: what is asked of the backend from now on comes after it.
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	backend = await FakeBackend.start(run);
	backend.schema = TOOLS_SCHEMA;
	for (const file of ["outputs/stacked_rgb.fits", "outputs/stacked_rgb.wcs", "logs/run_events.jsonl"]) {
		backend.tools.disk.add(`${run.dir}/${file}`);
	}
	backend.tools.astap = { program: "/made-up/astap/astap_cli", dataDir: "/made-up/astap", catalogs: ["d50"] };
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

const asked = (folder: string, address = backend.address): Promise<Writer[]> =>
	k.host.root(async (ctx) => {
		const holds = await ctx.get(Holds, {});
		return writersInto(folder, { address, holds, signal: AbortSignal.timeout(20_000) }, ctx);
	}, context);
const hold = (what: string, address = backend.address) =>
	k.host.root(async (ctx) => keeperOf(await ctx.get(Holds, {})).mark(what, ctx, { address }), context);
const job = (id: string, type: string, data: object, more: object = {}) =>
	backend.jobs.set(id, { type, state: "running", data, ...more });
const short = (writers: readonly Writer[]) => writers.map(({ by, state, job }) => [by, state, job]);

describe("who writes into a run's folder", () => {
	it("are the tools and runs whose files or folders are in it, and nobody else", async () => {
		job("job_1", "astrometry_solve", { wcs_path: `${run.dir}/outputs/stacked_rgb.wcs` });
		job("job_2", "pcc_run", { output_rgb: `${run.dir}/outputs/deep/x.fits` });
		job("job_3", "resume", { run_id: run.id, run_dir: run.dir });
		job("job_4", "run_queue", { runs_dir: "/made-up", queue: [{ run_id: run.id, state: "pending" }] });
		// Beside it, over, without a file, and with a name that only begins alike.
		job("job_5", "pcc_run", { output_rgb: "/made-up/beside.fits" });
		job("job_6", "pcc_run", { output_rgb: `${run.dir}/outputs/y.fits` }, { state: "ok" });
		job("job_7", "scan", { input_path: run.dir });
		job("job_8", "preprocessing_run", { run_id: "s", run_dir: `${run.dir}-2` });
		job("job_9", "run_queue", { runs_dir: "/made-up", queue: [{ run_id: run.id, state: "ok" }] });
		assert.deepEqual(short(await asked(run.dir)).sort(), [
			["run", "running", "job_3"],
			["run", "running", "job_4"],
			["tool", "running", "job_1"],
			["tool", "running", "job_2"],
		]);
	});

	it("are found through links, from a folder in it, and by a raw stack's folder as the backend lists it", async () => {
		backend.tools.links.set("/made-up/shortcut", run.dir);
		job("job_1", "pcc_run", { output_rgb: "/made-up/shortcut/outputs/x.fits" });
		assert.equal((await asked(run.dir))[0]?.path, `${run.dir}/outputs/x.fits`);
		assert.equal((await asked("/made-up/shortcut")).length, 1);
		assert.equal((await asked(`${run.dir}/logs`)).length, 0, "a file elsewhere in the run");
		job("job_2", "preprocessing_run", { run_id: "s1", run_dir: "/made-up/s1" });
		for (const folder of ["/made-up/s1", "/made-up/s1/artifacts/preprocess", "/made-up/s1/outputs"]) {
			assert.deepEqual(short(await asked(folder)), [["tool", "running", "job_2"]], folder);
		}
	});

	it("are those too whose process a cancel may not have ended", async () => {
		const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
		const output_rgb = `${run.dir}/outputs/x.fits`;
		job("job_1", "pcc_run", { output_rgb }, { state: "cancelled", ended_at: ago(1000) });
		job("job_2", "pcc_run", { output_rgb }, { state: "cancelled", ended_at: ago(60_000) });
		job("job_3", "pcc_run", { output_rgb, exit_code: 143 }, { state: "cancelled", ended_at: ago(1000) });
		// The backend never ends ASTAP: as long as it says cancelled, it goes on.
		const wcs_path = `${run.dir}/outputs/stacked_rgb.wcs`;
		job("job_4", "astrometry_solve", { wcs_path }, { state: "cancelled", ended_at: ago(600_000) });
		assert.deepEqual(short(await asked(run.dir)).sort(), [
			["tool", "ending", "job_1"],
			["tool", "ending", "job_4"],
		]);
	});

	it("are what was sent without an answer: a tool's at this backend, a run's from anywhere", async () => {
		await hold(holdOfFiles(backend.address, `${run.dir}/outputs/stacked_rgb`));
		await hold(holdOfFiles("http://made-up.example", `${run.dir}/outputs/other`), "http://made-up.example");
		await hold("/made-up/another-run");
		assert.deepEqual(short(await asked(run.dir)), [["tool", "open", ""]]);
		await hold(run.dir, "http://made-up.example");
		assert.deepEqual(short(await asked(run.dir)).sort(), [
			["run", "open", ""],
			["tool", "open", ""],
		]);
	});

	it("can't be told without the backend: that isn't nobody", async () => {
		await backend.down();
		await assert.rejects(asked(run.dir), BackendFailure);
		await backend.up();
	});
});

describe("the live editor", () => {
	type Editing = Reference<typeof TableKind.contract>;
	const step = { type: "invert", params: "{}" };
	async function editing(
		work: (table: Editing, ctx: Ctx<PiRoamPrincipal>, apply: () => Promise<unknown>) => Promise<void>,
	) {
		const ann = await k.person("Ann");
		await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "admin");
		await k.holding(ann, k.pi, await k.thingIn(k.pi), async (table, ctx) => {
			await until(table.config!, ({ state }) => state === "ready", within("the config", ctx));
			await until(table.monitor!, (monitor) => monitor?.picture != null, within("the picture", ctx));
			await until(table.protocol!, (protocol) => protocol !== null, within("the log", ctx));
			const apply = () =>
				table.editorOrder!({ order: { kind: "apply", seen: table.editor!.value.picture, step } }, ctx);
			await work(table, ctx, apply);
		});
	}
	const open = (table: Editing, ctx: Ctx<PiRoamPrincipal>) =>
		table.editorOrder!({ order: { kind: "open", sure: true } }, ctx);
	const trouble = (table: Editing, ctx: Ctx<PiRoamPrincipal>, what: string) =>
		until(table.editor!, ({ trouble }) => trouble === what, within(what, ctx));
	const sent = (end: string) => backend.posts.filter(({ path }) => path.endsWith(end)).length;

	it("is one of them: while it writes, and with its session until that is ended", async () => {
		await editing(async (table, ctx, apply) => {
			await open(table, ctx);
			assert.deepEqual(short(await asked(run.dir)), [["editor", "idle", ""]]);
			assert.equal((await asked(run.dir))[0]?.path, `${run.dir}/outputs/live_edit.fits`);
			assert.deepEqual(short(await asked(run.dir, "http://localhost:1").catch(() => [])), []);
			let release = () => {};
			const held = new Promise<void>((done) => {
				release = done;
			});
			const arrived = new Promise<void>((there) => {
				backend.hold = (path) => {
					if (!path.endsWith("/reapply")) return undefined;
					there();
					return held;
				};
			});
			const applied = apply();
			await arrived;
			assert.deepEqual(short(await asked(run.dir)), [["editor", "running", ""]]);
			const wanted = { run: { id: run.id, dir: run.dir }, paths: [], from: "PCC" as const };
			const plan = await table.planResume!(wanted, ctx);
			assert.deepEqual([plan.kind, plan.obstacles.map(({ code }) => code)], ["blocked", ["editorWrites"]]);
			release();
			await applied;
			assert.equal((await table.planResume!(wanted, ctx)).kind, "ready", "an idle session keeps nothing back");
			await table.editorOrder!({ order: { kind: "close" } }, ctx);
			assert.deepEqual(await asked(run.dir), []);
		});
	});

	it("holds nothing any more once everyone left, also when no answer came as it began", async () => {
		await editing(async (table, ctx, apply) => {
			await open(table, ctx);
			await until(table.editor!, ({ phase }) => phase === "open", within("the editor", ctx));
			await apply();
			await until(table.editor!, ({ steps }) => steps.length === 1, within("the step", ctx));
			backend.editor.elsewhere(run.id, { type: "contrast", params: { amount: 0.5 } });
			await apply();
			const { theirs } = await until(table.editor!, ({ phase }) => phase === "conflict", within("both", ctx));
			backend.instead.set("/create", (_request, response) => response.destroy());
			await table.editorOrder!({ order: { kind: "takeMine", shown: theirs!, sure: true } }, ctx);
			assert.deepEqual(short(await asked(run.dir)), [["editor", "open", ""]]);
			backend.instead.clear();
		});
		await k.reload();
		const end = Date.now() + 5000;
		while ((await asked(run.dir)).length > 0 && Date.now() < end) await new Promise((done) => setTimeout(done, 20));
		assert.deepEqual(await asked(run.dir), []);
	});

	it("writes nothing while a run or a tool is at the run, or may be", async () => {
		await editing(async (table, ctx, apply) => {
			await open(table, ctx);
			await until(table.editor!, ({ phase }) => phase === "open", within("the editor", ctx));
			job("job_1", "resume", { run_id: run.id, run_dir: run.dir });
			await apply();
			await trouble(table, ctx, "computing");
			backend.jobs.clear();
			job("job_2", "pcc_run", { output_rgb: `${run.dir}/outputs/live_edit.fits` });
			await apply();
			await trouble(table, ctx, "toolWrites");
			backend.jobs.clear();
			await hold(run.dir);
			await apply();
			await trouble(table, ctx, "maybeComputing");
			assert.deepEqual([sent("/reapply"), table.editor!.value.phase], [0, "open"]);
			await k.host.root(async (inner) => keeperOf(await inner.get(Holds, {})).close(run.dir, inner), context);
			// A tool elsewhere in the run doesn't touch its copy.
			job("job_3", "pcc_run", { output_rgb: `${run.dir}/outputs/x.fits` });
			await apply();
			await until(table.editor!, ({ steps }) => steps.length === 1, within("the step", ctx));
		});
	});

	it("begins on no result a tool is writing, and no tool writes over its copy", async () => {
		await editing(async (table, ctx) => {
			job("job_1", "pcc_run", { output_rgb: `${run.dir}/outputs/stacked_rgb_hms.fits` });
			await open(table, ctx);
			await trouble(table, ctx, "toolWrites");
			assert.equal(sent("/create"), 0);
			backend.jobs.clear();
			await open(table, ctx);
			await until(table.editor!, ({ phase }) => phase === "open", within("the editor", ctx));
			for (const file of ["stacked_rgb.fits", "live_edit.fits"])
				backend.tools.disk.add(`${run.dir}/outputs/${file}`);
			const [pccImage, wcs] = ["fits", "wcs"].map((end) => `${run.dir}/outputs/stacked_rgb.${end}`);
			await table.setToolForm!({ pccImage: pccImage!, wcs: wcs!, output: `${run.dir}/outputs/live_edit.fits` }, ctx);
			const plan = await table.planTool!({ order: orderOf("pcc") }, ctx);
			assert.ok(
				plan.obstacles.some(({ code }) => code === "editorFile"),
				JSON.stringify(plan.obstacles),
			);
		});
	});
});

describe("a resume", () => {
	type Table = Reference<typeof TableKind.contract>;
	type At = Ctx<PiRoamPrincipal>;
	const NONE = { replace: false, intoRun: true, besideRun: false };
	const codes = ({ obstacles }: { obstacles: { code: string }[] }) => obstacles.map(({ code }) => code);
	async function atTable(work: (table: Table, ctx: At) => Promise<void>) {
		const ann = await k.person("Ann");
		await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "admin");
		await k.holding(ann, k.pi, await k.thingIn(k.pi), async (table, ctx) => {
			await until(table.config!, ({ state }) => state === "ready", within("the config", ctx));
			await until(table.monitor!, (monitor) => monitor?.state === "ended", within("the run", ctx));
			await until(table.protocol!, (protocol) => protocol !== null, within("the log", ctx));
			await work(table, ctx);
		});
	}
	const wanted = () => ({ run: { id: run.id, dir: run.dir }, paths: [], from: "PCC" as const });
	async function tool(table: Table, ctx: At, order = orderOf("solve")) {
		const { token, obstacles } = await table.planTool!({ order }, ctx);
		assert.notEqual(token, "", JSON.stringify(obstacles));
		return table.startTool!({ order, token, agreed: { ...NONE, replace: true } }, ctx);
	}

	it("waits for a tool that writes into its run, also one begun since it was looked at", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: `${run.dir}/outputs/stacked_rgb.fits` }, ctx);
			const before = await table.planResume!(wanted(), ctx);
			assert.equal(before.kind, "ready", JSON.stringify(before.obstacles));
			assert.equal((await tool(table, ctx)).kind, "started");
			const after = await table.planResume!(wanted(), ctx);
			assert.deepEqual([after.kind, codes(after), after.token], ["blocked", ["toolWrites"], ""]);
			assert.match(after.obstacles[0]!.what, /stacked_rgb\.wcs$/);
			const went = await table.startResume!({ ...wanted(), token: before.token, besideRun: true }, ctx);
			assert.equal(went.kind, "blocked");
			backend.tools.end("astrometry_solve", "error");
			assert.equal((await table.planResume!(wanted(), ctx)).kind, "ready");
		});
		assert.deepEqual(backend.resumes, []);
	});

	it("waits for a tool's order without an answer, until that one is freed", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: `${run.dir}/outputs/stacked_rgb.fits` }, ctx);
			backend.tools.onOrder = "lose";
			assert.equal((await tool(table, ctx)).kind, "unclear");
			assert.deepEqual(codes(await table.planResume!(wanted(), ctx)), ["toolMayWrite"]);
			await k.host.root(async (inner) => {
				const what = holdOfFiles(backend.address, `${run.dir}/outputs/stacked_rgb`);
				await keeperOf(await inner.get(Holds, {})).lost(what, inner, "2020-01-01T00:00:00Z");
			}, context);
			const what = { kind: "solve", stem: `${run.dir}/outputs/stacked_rgb`, address: "" } as const;
			const { token } = await table.lookUnclearTool!(what, ctx);
			assert.equal((await table.releaseTool!({ ...what, token, gone: false }, ctx)).kind, "released");
			assert.equal((await table.planResume!(wanted(), ctx)).kind, "ready");
		});
	});

	it("isn't kept back by a tool elsewhere, and an open raw stack holds its own folder", async () => {
		delete backend.folders["/made-up"];
		backend.tools.disk.add("/made-up/raw/l.fits");
		await atTable(async (table, ctx) => {
			const changes = [{ path: "lights_dir", typed: "/made-up/raw" }];
			await table.setToolValues!({ of: "stack", changes }, ctx);
			const order = orderOf("stack");
			const { folder } = await table.planTool!({ order }, ctx);
			backend.tools.onOrder = "lose";
			assert.equal((await tool(table, ctx, order)).kind, "unclear");
			assert.deepEqual(short(await asked(folder)), [["tool", "open", ""]]);
			assert.equal((await table.planResume!(wanted(), ctx)).kind, "ready");
			// Freed as one, both of its holds go.
			await k.host.root(async (inner) => {
				const what = `tool ${backend.address.replace("127.0.0.1", "localhost")} stack`;
				await keeperOf(await inner.get(Holds, {})).lost(what, inner, "2020-01-01T00:00:00Z");
			}, context);
			const { token } = await table.lookUnclearTool!({ kind: "stack", stem: "", address: "" }, ctx);
			assert.equal(
				(await table.releaseTool!({ kind: "stack", stem: "", address: "", token, gone: false }, ctx)).kind,
				"released",
			);
			assert.deepEqual(await asked(folder), []);
		});
	});
});
