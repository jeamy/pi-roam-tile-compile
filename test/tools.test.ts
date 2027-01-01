// The tools on the server: what is planned and what speaks against it, that nothing is written without a confirmation and
// each order is sent once, what becomes of one without an answer, and who may do what.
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
import type { Param } from "../config/catalog.ts";
import { type TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { backendOf } from "../send-once.ts";
import tableServer from "../server.ts";
import { Holds, keeperOf, LOST_MS } from "../shell/orders.ts";
import { lastObject, resultIn } from "../tools/calls.ts";
import { type Order, type OrderKind, orderOf, resultJob, type ToolJob, type ToolPlan } from "../tools/model.ts";
import { isPlain, isWithin, named, savedFiles, solvedFiles, wcsOf } from "../tools/paths.ts";
import { stackConfig, stackObstacles } from "../tools/stack-params.ts";
import { declination, hours } from "../tools/words.ts";
import { FakeBackend, type FakeRun, finishedRun, runningRun, scanResult } from "./fake-backend.ts";
import { TOOLS_SCHEMA } from "./fake-config.ts";
import { isOrder } from "./fake-tools.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Table = Reference<typeof TableKind.contract>;
type At = Ctx<PiRoamPrincipal>;
type Work = (table: Table, ctx: At) => Promise<void>;

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
let nth = 0;
beforeEach(async () => {
	run = finishedRun("night-1");
	backend = await FakeBackend.start(run);
	backend.schema = TOOLS_SCHEMA;
	// Files of its own for each case: the Pi remembers what may still begin.
	nth += 1;
	backend.tools.disk.add(image());
	backend.tools.disk.add(`${run.dir}/outputs/stacked_rgb.fits`);
	backend.tools.astap = { program: "/made-up/astap/astap_cli", dataDir: "/made-up/astap", catalogs: ["d50"] };
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	assert.ok(backend.asked.every((request) => !/\/api\/runs\/[^/]+\/status(\?|$)/.test(request)));
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

const image = () => `/made-up/pictures-${nth}/m42.fits`;
const folder = () => `/made-up/pictures-${nth}`;
/** The orders that reached the backend. */
const orders = () => backend.posts.filter(({ path }) => isOrder(path));

async function personAt(name: string, rung: "editor" | "admin" | "owner" = "admin"): Promise<PagePerson> {
	const one = await k.person(name);
	if (rung === "owner") await k.things.setOwner({ person: one.person, owner: true }, context);
	if (rung === "admin") await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
	return one;
}
async function atTable(work: Work, rung: "editor" | "admin" | "owner" = "admin", made?: TableId) {
	const table = made ?? (await k.thingIn(k.pi));
	await k.holding(await personAt("Ann", rung), k.pi, table, async (ref, ctx) => {
		await until(ref.connection!, ({ state }) => state === "online", within("the backend", ctx));
		await until(ref.runs!, (runs) => runs.length > 0, within("the runs", ctx));
		await until(ref.config!, ({ state }) => state === "ready", within("the config", ctx));
		await until(ref.address!, (address) => address !== "", within("the address", ctx));
		await work(ref, ctx);
	});
	return table;
}
/** A save is of the result the page shows. */
function shown(table: Table, order: Order): Order {
	if (order.kind !== "saveSolved" && order.kind !== "savePcc") return order;
	const made = order.kind === "savePcc" ? "pcc" : "solve";
	return { ...order, of: resultJob(table.tools!.value.jobs, made, table.address!.value)?.at ?? "" };
}
const plan = (table: Table, ctx: At, order: Order) => table.planTool!({ order: shown(table, order) }, ctx);
const NONE = { replace: false, intoRun: false, besideRun: false };
const start = (table: Table, ctx: At, order: Order, planned: ToolPlan, agreed = {}) =>
	table.startTool!(
		{ order: shown(table, order), token: planned.token || "none", agreed: { ...NONE, ...agreed } },
		ctx,
	);
async function run1(table: Table, ctx: At, order: Order, agreed = {}) {
	const planned = await plan(table, ctx, order);
	assert.equal(planned.kind, "ready", JSON.stringify(planned.obstacles));
	return start(table, ctx, order, planned, agreed);
}
const noted = ({ notes }: ToolPlan) => notes.map(({ code }) => code);
const codes = ({ obstacles }: ToolPlan) => obstacles.map(({ code }) => code);
const stateOf = (table: Table, ctx: At, kind: OrderKind, state: ToolJob["state"]) =>
	until(
		table.tools!,
		({ jobs }) => jobs.some((job) => job.kind === kind && job.state === state),
		within(`${kind} ${state}`, ctx),
	).then(({ jobs }) => jobs.find((job) => job.kind === kind)!);

describe("the names", () => {
	it("are those the backend makes", () => {
		assert.equal(wcsOf("/a/b.x.FITS"), "/a/b.x.wcs");
		assert.deepEqual(solvedFiles("/a/b.fits.fz"), ["/a/b.wcs", "/a/b.ini"]);
		assert.deepEqual(savedFiles("/a.b/c.d.fit"), ["/a.b/c.d.fit", "/a.b/c.d.wcs"]);
		assert.equal(named("/a/b.fit", "_solved"), "/a/b_solved.fits");
	});
	it("say one place, and whether it is in a folder", () => {
		assert.deepEqual(["/a/b", "a/b", "/a/../b", "/a//b", "~/b", "C:\\a\\b"].map(isPlain), [
			...[true, false, false, false, false, true],
		]);
		assert.deepEqual([isWithin("/a/b", "/a"), isWithin("/ab", "/a"), isWithin("/a", "/a")], [true, false, true]);
	});
});

it("writes a position as hours and degrees", () => {
	assert.deepEqual([hours(83.822), hours(359.9999), hours(-1)], ["05h 35m 17s", "00h 00m 00s", "23h 56m 00s"]);
	assert.deepEqual([declination(-5.391), declination(-0.5)], ["−05° 23′ 28″", "−00° 30′ 00″"]);
});

describe("astrometry", () => {
	it("solves a picture and saves it, each after it was shown what is written", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image(), radius: 30 }, ctx);
			const solving = await plan(table, ctx, orderOf("solve"));
			assert.deepEqual(solving.files, [
				{ path: `${folder()}/m42.wcs`, exists: false, real: "" },
				{ path: `${folder()}/m42.ini`, exists: false, real: "" },
			]);
			assert.deepEqual([solving.inRuns, solving.computes, solving.notes], [[], true, []]);
			// What is run is said with it.
			assert.deepEqual([solving.program, solving.programFolder], ["/made-up/astap/astap_cli", "/made-up/astap"]);
			assert.deepEqual(orders(), [], "a plan sends nothing");
			assert.equal((await start(table, ctx, orderOf("solve"), solving)).kind, "started");
			assert.deepEqual(orders()[0]?.body, {
				...{ solve_file: image(), astap_cli: "", astap_data_dir: "/made-up/astap", search_radius_deg: 30 },
			});
			await stateOf(table, ctx, "solve", "running");
			const result = { ...backend.tools.solution, wcs_path: `${folder()}/m42.wcs` };
			backend.tools.end(
				"astrometry_solve",
				"ok",
				{ result },
				solving.files.map(({ path }) => path),
			);
			const { solved } = await stateOf(table, ctx, "solve", "done");
			assert.deepEqual([solved?.ra, solved?.scale, solved?.rotation], [83.822, 2.4, 12.5]);
			assert.equal(solved?.wcs, `${folder()}/m42.wcs`);

			const saving = orderOf("saveSolved", { target: `${folder()}/new/m42_solved.fits` });
			const saved = await run1(table, ctx, saving);
			assert.equal(saved.kind, "done");
			assert.deepEqual(orders().at(-1), {
				path: "/api/tools/astrometry/save-solved",
				body: {
					...{ input_path: image(), wcs_path: `${folder()}/m42.wcs` },
					output_path: `${folder()}/new/m42_solved.fits`,
				},
			});
			const again = await plan(table, ctx, saving);
			assert.deepEqual(
				again.files.map(({ exists }) => exists),
				[true, true],
			);
			assert.equal((await start(table, ctx, saving, again)).kind, "unagreed", "nothing is replaced unasked");
			assert.equal(orders().length, 2);
			assert.equal((await start(table, ctx, saving, again, { replace: true })).kind, "done");
			assert.equal(orders().length, 3);
			for (let n = 0; n < 2; n += 1) {
				assert.equal(
					(await start(table, ctx, saving, again, { replace: true })).kind,
					"moved",
					"a plan is good for one",
				);
			}
			assert.equal(orders().length, 3);

			for (const target of [image(), `${folder()}/m42.fit`]) {
				const against = codes(await plan(table, ctx, orderOf("saveSolved", { target })));
				assert.deepEqual([...new Set(against)], ["sameFile"], target);
			}
			assert.deepEqual(codes(await plan(table, ctx, orderOf("saveSolved", { target: "/x/a.png" }))), [
				"noPictureName",
			]);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("saveSolved", { target: "a.fits" }))), ["notPlain"]);
		});
	});

	it("says that it writes into a run, and never into one that is computed", async () => {
		backend.tools.disk.add(`${run.dir}/outputs/stacked_rgb.wcs`);
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: `${run.dir}/outputs/stacked_rgb.fits` }, ctx);
			const planned = await plan(table, ctx, orderOf("solve"));
			assert.deepEqual([planned.inRuns, planned.files.map(({ exists }) => exists)], [["night-1"], [true, false]]);
			assert.equal((await start(table, ctx, orderOf("solve"), planned, { replace: true })).kind, "unagreed");
			assert.equal((await start(table, ctx, orderOf("solve"), planned, { intoRun: true })).kind, "unagreed");
			// Resumed: the backend's list goes on calling it completed.
			backend.begin(run, "BGE");
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["runBusy"]);
			assert.equal(
				(await start(table, ctx, orderOf("solve"), planned, { replace: true, intoRun: true })).kind,
				"blocked",
			);
		});
		assert.deepEqual(orders(), []);
	});

	it("warns beside a run, and starts there only when told so", async () => {
		backend.runs.push(runningRun("another"));
		await atTable(async (table, ctx) => {
			await until(table.runs!, (runs) => runs.length === 2, within("both runs", ctx));
			await table.setToolForm!({ image: image() }, ctx);
			const planned = await plan(table, ctx, orderOf("solve"));
			assert.deepEqual(planned.others, ["another"]);
			assert.equal((await start(table, ctx, orderOf("solve"), planned)).kind, "unagreed");
			assert.equal((await start(table, ctx, orderOf("solve"), planned, { besideRun: true })).kind, "started");
		});
	});

	it("names what is missing", async () => {
		await atTable(async (table, ctx) => {
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["noImage"]);
			await table.setToolForm!({ image: "/made-up/none/x.fits" }, ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["missing"]);
			backend.tools.denied = ["/made-up/none"];
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["denied"]);
			backend.tools.astap.program = "";
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["noProgram"]);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("saveSolved", { target: "/x/a.fits" }))), [
				"nothingSolved",
			]);
		});
		assert.deepEqual(orders(), []);
	});
});

describe("the colour calibration", () => {
	const files = () => ({
		pccImage: image(),
		wcs: `${folder()}/m42.wcs`,
		output: `${folder()}/m42_pcc.fits`,
	});
	beforeEach(() => {
		backend.tools.disk.add(`${folder()}/m42.wcs`);
	});

	it("is sent with every value shown, and saved with its channels and its solution", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!(files(), ctx);
			await table.setToolValues!({ of: "pcc", changes: [{ path: "pcc.min_stars", typed: "25" }] }, ctx);
			await refused(
				table.setToolValues!({ of: "pcc", changes: [{ path: "pcc.min_stars", typed: "1" }] }, ctx),
				"invalid",
				"valueRefused",
			);
			await refused(
				table.setToolValues!({ of: "pcc", changes: [{ path: "bge.method", typed: "none" }] }, ctx),
				"invalid",
				"valueRefused",
			);
			const planned = await plan(table, ctx, orderOf("pcc"));
			const made = ["m42_pcc.fits", "m42_pcc_R.fit", "m42_pcc_G.fit", "m42_pcc_B.fit"].map(
				(one) => `${folder()}/${one}`,
			);
			assert.deepEqual([planned.files.map(({ path }) => path), planned.notes], [made, []]);
			assert.equal((await start(table, ctx, orderOf("pcc"), planned)).kind, "started");
			assert.deepEqual(orders()[0], {
				path: "/api/tools/pcc/run",
				body: {
					...{ source: "auto", min_stars: 25, sigma_clip: 2.5, k_max: 3.5, apply_attenuation: false },
					...{ input_rgb: image(), output_rgb: made[0], wcs_file: `${folder()}/m42.wcs` },
				},
			});
			assert.equal(table.draft!.value.edits["pcc.min_stars"], undefined, "the draft stays as it is");
			const [output, ...channels] = made;
			const result = { ...backend.tools.calibration, output_rgb: output, output_channels: channels };
			backend.tools.end("pcc_run", "ok", { result: { ...result, wcs_file: `${folder()}/m42.wcs` } }, made);
			const { calibrated } = await stateOf(table, ctx, "pcc", "done");
			assert.deepEqual([calibrated?.fitted, calibrated?.clipped, calibrated?.residual], [120, 97, 0.0412]);
			assert.deepEqual(calibrated?.matrix[2], [0, 0, 0.87]);

			const saving = orderOf("savePcc", { target: `${folder()}/final.fits` });
			const shown = await plan(table, ctx, saving);
			assert.deepEqual(
				shown.files.map(({ path }) => path.slice(folder().length + 1)),
				["final.fits", "final_R.fit", "final_G.fit", "final_B.fit", "final.wcs"],
			);
			assert.equal((await start(table, ctx, saving, shown)).kind, "done");
			assert.deepEqual(
				(await plan(table, ctx, orderOf("savePcc", { target: output! }))).obstacles[0]?.code,
				"sameFile",
			);
			assert.ok((await plan(table, ctx, orderOf("pcc"))).files.every(({ exists }) => exists));
			// It names its failure, and may have replaced some of the files before.
			Object.assign(backend.tools, { onOrder: "refuse", refusal: 500 });
			assert.deepEqual(await run1(table, ctx, saving, { replace: true }), {
				kind: "halfway",
				words: "an invented no",
			});
		});
	});

	it("tells how far a failed one got, and can be cancelled by its own job", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!(files(), ctx);
			await run1(table, ctx, orderOf("pcc"));
			const result = { ...backend.tools.calibration, ok: false, stars_matched: 4, matrix: null, error: "too few" };
			backend.tools.end("pcc_run", "error", { result });
			const failed = await stateOf(table, ctx, "pcc", "failed");
			assert.deepEqual([failed.words, failed.calibrated?.fitted, failed.calibrated?.output], ["too few", 4, ""]);
			// What a fit that failed began with are no measures.
			assert.deepEqual([failed.calibrated?.matrix, failed.calibrated?.residual], [[], null]);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("savePcc", { target: "/x/a.fits" }))), [
				"nothingCalibrated",
			]);
			await run1(table, ctx, orderOf("pcc"));
			const { job } = await stateOf(table, ctx, "pcc", "running");
			assert.equal((await table.cancelTool!({ kind: "pcc", job: "job_1" }, ctx)).kind, "none");
			assert.equal((await table.cancelTool!({ kind: "pcc", job }, ctx)).kind, "requested");
			assert.equal(orders().at(-1)?.path, `/api/jobs/${job}/cancel`);
			await stateOf(table, ctx, "pcc", "cancelled");
		});
	});

	it("names what is missing, of the files and of the catalog", async () => {
		backend.tools.sirilMissing = [3, 28];
		await atTable(async (table, ctx) => {
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["noImage"]);
			await table.setToolForm!({ ...files(), wcs: "" }, ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["noWcs"]);
			await table.setToolForm!({ ...files(), output: image() }, ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["sameFile"]);
			await table.setToolForm!(files(), ctx);
			assert.deepEqual(noted(await plan(table, ctx, orderOf("pcc"))), ["sirilElseOnline"]);
			await table.setToolValues!({ of: "pcc", changes: [{ path: "pcc.source", typed: "vizier_gaia" }] }, ctx);
			assert.deepEqual((await plan(table, ctx, orderOf("pcc"))).notes, []);

			const planned = await plan(table, ctx, orderOf("siril"));
			assert.deepEqual([planned.folder, planned.bytes], ["/made-up/siril", 921e6]);
			assert.match(planned.source, /^https:\/\/zenodo\.org\//);
			await start(table, ctx, orderOf("siril"), planned);
			assert.deepEqual(orders().at(-1)?.body, { catalog_dir: "/made-up/siril", chunk_ids: [3, 28] });
			backend.tools.tell("pcc_siril_download", { total_chunks: 2, completed_chunks: 1, progress: 0.5 });
			await until(table.tools!, ({ progress }) => progress.siril?.done === 1, within("the first part", ctx));
			backend.tools.sirilMissing = [];
			backend.tools.end("pcc_siril_download", "ok");
			await until(table.tools!, ({ siril }) => siril?.missing.length === 0, within("the catalog", ctx));
			assert.deepEqual(codes(await plan(table, ctx, orderOf("siril"))), ["complete"]);

			assert.equal((await table.lookTool!({ what: "online" }, ctx)).problem, "");
			assert.deepEqual(
				table.tools!.value.online?.sources.map(({ ok }) => ok),
				[true, false],
			);
		});
		assert.equal(orders().length, 1);
	});
});

describe("the raw stack", () => {
	const lights = () => `${folder()}/lights`;
	const set = (table: Table, ctx: At, values: Record<string, string | null>) =>
		table.setToolValues!(
			{ of: "stack", changes: Object.entries(values).map(([path, typed]) => ({ path, typed })) },
			ctx,
		);
	const today = () => {
		const now = new Date();
		return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("");
	};
	beforeEach(() => {
		backend.tools.disk.add(`${lights()}/light_1.fits`);
		backend.tools.disk.add(`${folder()}/bias/bias_1.fits`);
	});

	it("shows what the backend's own check says of it, and starts none it blocks", async () => {
		const planned = () =>
			atTable(async (table, ctx) => {
				await set(table, ctx, { lights_dir: lights() });
				const plan1 = await plan(table, ctx, orderOf("stack"));
				return void seen.push(plan1);
			});
		const seen: { kind: string; obstacles: { words: string }[]; notes: { code: string; what: string }[] }[] = [];
		backend.tools.issues = [{ key: "use_dark", message: "no darks to use", blocking: false }];
		await planned();
		backend.tools.issues = [{ key: "sigma_low", message: "must be above 0", blocking: true }];
		await planned();
		const [noted, blocked] = seen;
		assert.equal(noted!.kind, "ready");
		assert.deepEqual(noted!.notes.at(-1), { code: "checked", what: "use_dark: no darks to use" });
		assert.deepEqual(
			[blocked!.kind, blocked!.obstacles.map(({ words }) => words)],
			["blocked", ["sigma_low: must be above 0"]],
		);
	});

	it("runs no program but the saved config's until an owner let it, wherever its own config has it from", async () => {
		const [BIN, DIR] = ["astrometry.astap_bin", "astrometry.astap_data_dir"];
		const base = backend.tools.stackBase;
		// What someone set at the backend, past this table.
		Object.assign(base.config, { astrometry: { astap_bin: "/made-up/planted", astap_data_dir: "" } });
		base.groups.push({ id: "astrometry", paths: [BIN, DIR] });
		const change = { key: BIN, value: "/made-up/planted" };
		const table = await atTable(async (table, ctx) => {
			await set(table, ctx, { lights_dir: lights() });
			await refused(set(table, ctx, { [DIR]: "/made-up/other" }), "forbidden", "onlyOwnerProgram");
			await set(table, ctx, { [DIR]: null });
			const planned = await plan(table, ctx, orderOf("stack"));
			assert.deepEqual(
				planned.obstacles.map(({ code, what }) => [code, what]),
				[["program", `${BIN}: /made-up/planted`]],
			);
			assert.deepEqual(planned.programs, [{ ...change, confirmed: false }]);
			assert.equal((await start(table, ctx, orderOf("stack"), planned)).kind, "blocked");
			await refused(table.confirmProgram!({ path: BIN, value: change.value }, ctx), "forbidden", "onlyOwnerProgram");
		});
		assert.deepEqual(orders(), []);
		await atTable(
			async (table, ctx) => {
				await table.confirmProgram!({ path: BIN, value: change.value }, ctx);
				// Typed by an owner, it needs no second word.
				await set(table, ctx, { [DIR]: "/made-up/chosen" });
			},
			"owner",
			table,
		);
		await atTable(
			async (table, ctx) => {
				const planned = await plan(table, ctx, orderOf("stack"));
				assert.deepEqual(planned.programs, [
					{ ...change, confirmed: true },
					{ key: DIR, value: "/made-up/chosen", confirmed: true },
				]);
				assert.equal((await start(table, ctx, orderOf("stack"), planned)).kind, "started");
			},
			"admin",
			table,
		);
		const sent = orders()[0]?.body.config as { astrometry: object };
		assert.deepEqual(sent.astrometry, { astap_bin: "/made-up/planted", astap_data_dir: "/made-up/chosen" });
	});

	it("offers the backend's parameters by group with their bounds, and none that nobody reads", async () => {
		await atTable(async (table, ctx) => {
			const { groups, params, ignored } = await table.stackParams!(ctx);
			assert.deepEqual(ignored, ["report.detailed"]);
			assert.deepEqual(
				groups.map(({ id }) => id),
				["input", "calibration", "stacking", "postprocess", "bge_tile", "hypermetric_stretch"],
			);
			const by = new Map(params.map((param) => [param.path, param]));
			assert.equal(by.size, params.length, "each once");
			assert.equal(by.has("made.up"), false);
			assert.deepEqual(by.get("rejection.method")?.choices, ['"sigma"', '"median"', '"winsor"']);
			assert.equal(by.get("rejection.low")?.type, "number", "though it stands there as 3");
			assert.equal(by.get("bge.method")?.fallback, '"classic"', "what the runner takes when told nothing");
			assert.deepEqual(
				[by.get("hypermetric_stretch.target_bg")?.min, by.get("bge.sample_quantile")?.fallback],
				[0.05, "0.2"],
			);
			await refused(set(table, ctx, { "rejection.max_iters": "0" }), "invalid", "valueRefused");
		});
	});

	it("scans its lights without writing anything", async () => {
		await atTable(async (table, ctx) => {
			assert.deepEqual(codes(await plan(table, ctx, orderOf("scan"))), ["noLights"]);
			await set(table, ctx, { lights_dir: lights() });
			assert.deepEqual((await plan(table, ctx, orderOf("scan"))).files, []);
			await run1(table, ctx, orderOf("scan"));
			backend.tools.end("preprocessing_scan", "ok", { result: scanResult(lights()) });
			const { scanned } = await stateOf(table, ctx, "scan", "done");
			assert.deepEqual([scanned?.frames, scanned?.colorMode, scanned?.exposure], [40, "OSC", { low: 5, high: 5 }]);
		});
	});

	it("goes into a new folder named before, with every value shown, and tells its phases and its report", async () => {
		// Listed from the disk, as it is now.
		delete backend.folders["/made-up"];
		backend.tools.disk.add(`/made-up/M_42_${today()}/x`);
		await atTable(async (table, ctx) => {
			await set(table, ctx, { lights_dir: lights(), "rejection.low": "2.5", bias_dir: `${folder()}/bias` });
			await table.setToolForm!({ stackName: "M 42" }, ctx);
			const planned = await plan(table, ctx, orderOf("stack"));
			const id = `M_42_${today()}_2`;
			assert.equal(planned.folder, `/made-up/${id}`, "never one that is there");
			assert.deepEqual(planned.notes, [
				{ code: "newFolder", what: "" },
				{ code: "unused", what: "bias_dir" },
			]);
			assert.deepEqual(planned.files, []);
			await start(table, ctx, orderOf("stack"), planned);
			const { body } = orders()[0]!;
			const config = body.config as { rejection: object; bias_dir: string; bge?: object };
			assert.deepEqual([body.run_id, body.runs_dir, body.lights_dir], [id, "/made-up", lights()]);
			assert.deepEqual(config.rejection, { method: "sigma", low: 2.5, max_iters: 3 });
			// The runner calibrates with any folder it is told, whatever the switch says.
			assert.equal(config.bias_dir, "");
			assert.equal(config.bge, undefined);
			const { progress } = await until(
				table.tools!,
				({ progress }) => (progress.stack?.phases.length ?? 0) > 0,
				within("the phases", ctx),
			);
			assert.equal(progress.stack?.part, 0.375);
			assert.deepEqual(progress.stack?.phases[1], { name: "STACKING", status: "running", part: 0.5, reason: "" });

			const made = finishedRun(id);
			made.dir = `/made-up/${id}`;
			made.files = {
				"artifacts/preprocess/preprocessing_report.json": {
					phases: [{ phase: "PCC", status: "skipped", reason: "missing_wcs" }],
					quality: { frames_total: 40, accepted: 38, rejected: 2 },
					stacking: { frames_used: 38, stacked_rgb: `${made.dir}/outputs/stacked_rgb.fits` },
					postprocess: { hms_rgb: null },
				},
				"artifacts/preprocess/preprocessing_report.html": "<p>made up</p>",
			};
			backend.runs.push(made);
			backend.tools.end("preprocessing_run", "ok");
			const { stacked } = await stateOf(table, ctx, "stack", "done");
			assert.deepEqual([stacked?.total, stacked?.accepted, stacked?.used], [40, 38, 38]);
			assert.deepEqual(stacked?.pictures, [`${made.dir}/outputs/stacked_rgb.fits`]);
			assert.deepEqual(stacked?.phases[2], { name: "PCC", status: "skipped", part: 0, reason: "missing_wcs" });
			assert.equal(stacked?.hasReport, true);
		});
		const pages = backend.asked.filter((one) => one.includes("/tools/preprocessing/"));
		assert.ok(
			pages.every((one) => !one.startsWith("PATCH")),
			"the backend's own values stay as they are",
		);
	});

	it("sends all of the background's values once one is set, and refuses what would go wrong later", async () => {
		delete backend.folders["/made-up"];
		await atTable(async (table, ctx) => {
			await set(table, ctx, { lights_dir: lights(), "bge.sample_quantile": "0.3" });
			await run1(table, ctx, orderOf("stack"));
			assert.deepEqual((orders()[0]?.body.config as { bge: object }).bge, {
				method: "classic",
				sample_quantile: 0.3,
			});
			assert.deepEqual(codes(await plan(table, ctx, orderOf("stack"))), ["goesOn"]);
			backend.tools.end("preprocessing_run", "error", { error: "made up" });
			await stateOf(table, ctx, "stack", "failed");

			const wrong: [Record<string, string>, string][] = [
				[{ "calibration.use_bias": "true" }, "noCalibration"],
				[{ bias_dir: "/made-up/none" }, "missing"],
				[{ "calibration.use_bias": "false", "postprocess.astrometry": "false" }, "pccNeedsAstrometry"],
				[{ "postprocess.pcc": "false", "hypermetric_stretch.output_rgb": "/etc/x.fits" }, "noPlainName"],
				[{ "hypermetric_stretch.output_rgb": "raw:x.fits" }, "noPlainName"],
				[{ "hypermetric_stretch.output_rgb": "stacked_rgb.fits" }, "takenName"],
			];
			for (const [values, code] of wrong) {
				await set(table, ctx, values);
				assert.deepEqual(codes(await plan(table, ctx, orderOf("stack"))), [code]);
			}
		});
		assert.equal(orders().length, 1);
	});

	it("is cancelled by its job", async () => {
		await atTable(async (table, ctx) => {
			await set(table, ctx, { lights_dir: lights() });
			await run1(table, ctx, orderOf("stack"));
			const { job } = await stateOf(table, ctx, "stack", "running");
			assert.equal((await table.cancelTool!({ kind: "stack", job }, ctx)).kind, "requested");
			assert.deepEqual(orders().at(-1), { path: "/api/tools/preprocessing/cancel", body: { job_id: job } });
			await stateOf(table, ctx, "stack", "cancelled");
		});
	});
});

describe("the values of a raw stack", () => {
	const text = (path: string): Param => ({
		...{ path, type: "string", fallback: '""', choices: [], min: null, max: null, above: false, below: false },
		...{ pattern: "", minItems: null, maxItems: null, itemsAreNumbers: false, description: "" },
	});
	const yes = (path: string): Param => ({ ...text(path), type: "boolean", fallback: "false" });
	const kinds = ["bias", "dark", "flat"];
	const list = {
		groups: [],
		ignored: [],
		params: [
			...["bias_dir", "darks_dir", "flats_dir", "darkflats_dir"].map(text),
			...[...kinds, "darkflat"].map((kind) => text(`calibration.${kind}_master`)),
			...[...kinds, "darkflat"].map((kind) => yes(`calibration.${kind}_use_master`)),
			...kinds.map((kind) => yes(`calibration.use_${kind}`)),
		],
	};
	const all = {
		...{ bias_dir: '"/b"', darks_dir: '"/d"', flats_dir: '"/f"', darkflats_dir: '"/df"' },
		...Object.fromEntries(
			[...kinds, "darkflat"].map((kind) => [`calibration.${kind}_master`, `"/old/${kind}.fits"`]),
		),
		...Object.fromEntries(kinds.map((kind) => [`calibration.use_${kind}`, "true"])),
	};

	it("name no master whose switch is off: the runner would take it before the folder", () => {
		const { config, unused } = stackConfig({}, list, all);
		const { bias_dir, darks_dir, flats_dir, darkflats_dir, calibration } = config as Record<string, unknown>;
		assert.deepEqual([bias_dir, darks_dir, flats_dir, darkflats_dir], ["/b", "/d", "/f", "/df"]);
		const masters = calibration as Record<string, unknown>;
		for (const kind of [...kinds, "darkflat"]) assert.equal(masters[`${kind}_master`], "", kind);
		assert.deepEqual(
			[...unused].sort(),
			[...kinds, "darkflat"].map((kind) => `calibration.${kind}_master`).sort(),
			"and that is said",
		);
	});

	it("name the master alone where its switch is on, and need one", () => {
		const on = { ...all, "calibration.dark_use_master": "true", "calibration.darkflat_use_master": "true" };
		const { config, unused } = stackConfig({}, list, on);
		assert.equal((config.calibration as Record<string, unknown>).dark_master, "/old/dark.fits");
		assert.equal(config.darks_dir, "");
		assert.ok(unused.includes("darks_dir"));
		const { config: without } = stackConfig({}, list, { ...on, "calibration.darkflat_master": '""' });
		assert.ok(stackObstacles(without).some(({ what }) => what === "calibration.darkflat_master"));
	});
});

describe("what a program told", () => {
	it("is the object its output ends with, and nothing of one cut off or followed by words", () => {
		const text = JSON.stringify({ ok: true, inner: { a: [{ b: 1 }] }, words: "a\n{\n" }, null, 2);
		assert.deepEqual(lastObject(`[PCC] {\n  [1, 2]\n${text}\n`)?.ok, true);
		assert.deepEqual(lastObject(text)?.inner, { a: [{ b: 1 }] });
		for (const bad of ["", "[PCC] words", `${text}\nmore`, text.slice(0, -3), "{}", "[PCC]\n}\n", `x${text}`]) {
			assert.equal(lastObject(bad), undefined, bad);
		}
		assert.equal(resultIn({ stdout: text, stdout_truncated: true }), undefined);
		assert.deepEqual(resultIn({ result: { a: 1 }, stdout: text }), { a: 1 });
	});

	it("is read from its output where an older backend can't", async () => {
		backend.tools.isOlder = true;
		backend.tools.disk.add(`${folder()}/m42.wcs`);
		await atTable(async (table, ctx) => {
			const form = { pccImage: image(), wcs: `${folder()}/m42.wcs`, output: `${folder()}/m42_out.fits` };
			await table.setToolForm!(form, ctx);
			await run1(table, ctx, orderOf("pcc"));
			backend.tools.end("pcc_run", "ok", { result: backend.tools.calibration });
			assert.equal("result" in backend.tools.of("pcc_run").at(-1)!.data, false);
			assert.equal((await stateOf(table, ctx, "pcc", "done")).calibrated?.fitted, 120);
		});
	});

	it("shows as it is when no result can be read: that isn't finished", async () => {
		backend.tools.disk.add(`${folder()}/m42.wcs`);
		await atTable(async (table, ctx) => {
			const form = { pccImage: image(), wcs: `${folder()}/m42.wcs`, output: `${folder()}/m42_out.fits` };
			await table.setToolForm!(form, ctx);
			for (const told of ["[PCC] made-up words", `[PCC] x\n{\n  "ok": true,\n  "output_rgb": "/another.fits"\n}`]) {
				await run1(table, ctx, orderOf("pcc"));
				const job = backend.tools.of("pcc_run").at(-1)!;
				Object.assign(job, { state: "ok", data: { ...job.data, stdout: told } });
				const ended = await stateOf(table, ctx, "pcc", "unreadable");
				assert.deepEqual([ended.words, ended.calibrated], [told, null]);
			}
		});
	});
});

describe("where an order writes", () => {
	const pcc = (more = {}) => ({
		pccImage: image(),
		wcs: `${folder()}/m42.wcs`,
		output: `${folder()}/out.fits`,
		...more,
	});
	beforeEach(() => {
		backend.tools.disk.add(`${folder()}/m42.wcs`);
	});

	it("is looked at with its links followed: never the picture itself, and no link to another file", async () => {
		backend.tools.links.set("/made-up/shortcut", folder());
		backend.tools.links.set(`${folder()}/linked.fits`, image());
		await atTable(async (table, ctx) => {
			await table.setToolForm!(pcc({ output: "/made-up/shortcut/m42.fits" }), ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["sameFile"]);
			await table.setToolForm!(pcc({ output: `${folder()}/linked.fits` }), ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["sameFile"]);
			backend.tools.disk.add("/made-up/else/other.fits");
			backend.tools.links.set(`${folder()}/linked.fits`, "/made-up/else/other.fits");
			const { obstacles } = await plan(table, ctx, orderOf("pcc"));
			assert.deepEqual(
				obstacles.map(({ code, what }) => [code, what]),
				[["targetLink", `${folder()}/linked.fits → /made-up/else/other.fits`]],
			);
			await table.setToolForm!(pcc({ output: "/made-up/shortcut/new.fits" }), ctx);
			const planned = await plan(table, ctx, orderOf("pcc"));
			assert.deepEqual([planned.kind, planned.files[0]?.real], ["ready", `${folder()}/new.fits`]);
		});
	});

	it("is never a raw or calibration file, whatever is ticked", async () => {
		const raw = `${folder()}/raw`;
		for (const file of ["lights/l_1.fits", "master/dark.fits", "bias/b_1.fits"])
			backend.tools.disk.add(`${raw}/${file}`);
		backend.tools.links.set("/made-up/lights-link", `${raw}/lights`);
		await atTable(async (table, ctx) => {
			await table.setLights!({ input: "/made-up/lights-link" }, ctx);
			const changes = [{ path: "calibration.dark_master", typed: `${raw}/master/dark.fits` }];
			await table.editParams!({ changes, from: "hand" }, ctx);
			await table.setToolValues!({ of: "stack", changes: [{ path: "bias_dir", typed: `${raw}/bias` }] }, ctx);
			for (const file of ["lights/l_1.fits", "master/dark.fits", "bias/b_1.fits"]) {
				await table.setToolForm!(pcc({ output: `${raw}/${file}` }), ctx);
				const planned = await plan(table, ctx, orderOf("pcc"));
				assert.deepEqual([planned.kind, codes(planned)], ["blocked", ["original"]], file);
			}
			await table.setToolForm!(pcc({ output: `${raw}/lights/new.fits` }), ctx);
			assert.equal((await plan(table, ctx, orderOf("pcc"))).kind, "ready");
			await table.setToolValues!({ of: "stack", changes: [{ path: "lights_dir", typed: `${raw}/lights` }] }, ctx);
			await table.setToolForm!({ stackRuns: `${raw}/lights` }, ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("stack"))), ["intoOriginals"]);
		});
	});

	it("is not a name that differs from one there in capitals alone", async () => {
		backend.tools.disk.add(`${folder()}/OUT.fits`);
		await atTable(async (table, ctx) => {
			await table.setToolForm!(pcc(), ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["otherCase"]);
		});
	});

	it("is no run that is computed, however the backend lists it, and any run is named", async () => {
		const stack = "/made-up/stack_1";
		for (const file of ["outputs/stacked_rgb.fits", "artifacts/preprocess/events.jsonl"]) {
			backend.tools.disk.add(`${stack}/${file}`);
		}
		// As the backend lists a raw stack: by the folder of its log.
		const listed = {
			...finishedRun("stack_1"),
			dir: `${stack}/artifacts/preprocess`,
			modified: "2019-01-01T00:00:00Z",
		};
		backend.runs.push(listed);
		backend.jobs.set("job_90", {
			type: "preprocessing_run",
			state: "running",
			data: { run_id: "stack_1", run_dir: stack },
		});
		// One nobody lists, of another folder of runs.
		const far = "/made-up/far/night-9";
		for (const file of ["outputs/a.fits", "artifacts/x.json", "logs/run_events.jsonl"])
			backend.tools.disk.add(`${far}/${file}`);
		await atTable(async (table, ctx) => {
			await until(table.runs!, (runs) => runs.length === 2, within("the stack", ctx));
			await table.setToolForm!({ image: `${stack}/outputs/stacked_rgb.fits` }, ctx);
			const busy = await plan(table, ctx, orderOf("solve"));
			assert.deepEqual([busy.inRuns, codes(busy)], [["stack_1"], ["runBusy"]]);
			backend.jobs.get("job_90")!.state = "ok";
			const over = await plan(table, ctx, orderOf("solve"));
			assert.deepEqual([over.kind, over.inRuns], ["ready", ["stack_1"]]);

			await table.setToolForm!({ image: `${far}/outputs/a.fits` }, ctx);
			assert.deepEqual((await plan(table, ctx, orderOf("solve"))).inRuns, ["night-9"]);
			backend.jobs.set("job_91", {
				type: "run",
				state: "running",
				data: { run_id: "night-9", runs_dir: "/made-up/far" },
			});
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["runBusy"]);
		});
	});
});

describe("a download", () => {
	const D20 = orderOf("catalog", { catalog: "d20" });

	it("tells its size and folder before, and how far it is; broken off it goes on or begins anew", async () => {
		await atTable(async (table, ctx) => {
			assert.deepEqual(codes(await plan(table, ctx, orderOf("catalog", { catalog: "d50" }))), ["installed"]);
			const planned = await plan(table, ctx, D20);
			assert.deepEqual([planned.folder, planned.bytes], ["/made-up/astap", 399_561_156]);
			assert.deepEqual([planned.archives, noted(planned)], [["d20_star_database.zip"], ["noChecksum"]]);
			assert.match(planned.source, /^https:\/\/sourceforge\.net\/.*d20_star_database\.zip$/);
			await table.lookTool!({ what: "astap" }, ctx);
			await start(table, ctx, D20, planned);
			backend.tools.tell("astrometry_catalog_download", { progress: 0.25, bytes_received: 100, bytes_total: 400 });
			const { progress } = await until(
				table.tools!,
				({ progress }) => progress.catalog?.part === 0.25,
				within("the progress", ctx),
			);
			assert.deepEqual([progress.catalog?.received, progress.catalog?.total], [100, 400]);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("catalog", { catalog: "d05" }))), ["goesOn"]);

			backend.tools.end("astrometry_catalog_download", "error", { error: "an invented HTTP 416" });
			assert.equal((await stateOf(table, ctx, "catalog", "failed")).words, "an invented HTTP 416");
			await run1(table, ctx, { ...D20, again: true });
			assert.equal(orders().at(-1)?.path, "/api/tools/astrometry/catalog/download/retry");
			backend.tools.end("astrometry_catalog_download", "error");
			await stateOf(table, ctx, "catalog", "failed");
			await run1(table, ctx, { ...D20, restart: true });
			assert.deepEqual(orders().at(-1), {
				path: "/api/tools/astrometry/catalog/download",
				body: { astap_data_dir: "/made-up/astap", catalog_id: "d20", force_restart: true },
			});
			backend.tools.astap.catalogs = ["d20", "d50"];
			backend.tools.end("astrometry_catalog_download", "ok");
			await stateOf(table, ctx, "catalog", "done");
			await until(table.tools!, ({ astap }) => astap?.catalogs.includes("d20") === true, within("the catalog", ctx));
		});
	});

	for (const isOlder of [false, true])
		it(`of a catalog that left its archive alone is no catalog: it can only be begun anew (${isOlder ? "older" : "new"})`, async () => {
			// An older backend calls it installed, and answers a retry with that.
			backend.tools.isOlder = isOlder;
			backend.tools.disk.add("/made-up/astap/d20_star_database.zip");
			await atTable(async (table, ctx) => {
				await table.lookTool!({ what: "astap" }, ctx);
				const { catalogs, leftovers } = table.tools!.value.astap!;
				assert.deepEqual([catalogs, leftovers], [["d50"], ["d20"]]);
				for (const again of [false, true]) {
					assert.deepEqual(codes(await plan(table, ctx, { ...D20, again })), ["leftover"]);
				}
				await run1(table, ctx, { ...D20, restart: true });
				assert.equal(orders().at(-1)?.body.force_restart, true);
			});
		});

	it("cancelled at one table holds every table back for a while, and one cancelled elsewhere too", async () => {
		const second = await k.thingIn(k.pi);
		await atTable(async (table, ctx) => {
			await run1(table, ctx, D20);
			const { job } = await stateOf(table, ctx, "catalog", "running");
			await table.cancelTool!({ kind: "catalog", job }, ctx);
			await stateOf(table, ctx, "catalog", "cancelled");
		});
		await atTable(
			async (table, ctx) => {
				assert.deepEqual(codes(await plan(table, ctx, { ...D20, restart: true })), ["justCancelled"]);
				backend.tools.sirilMissing = [1];
				backend.tools.begin("pcc_siril_download", {});
				backend.tools.end("pcc_siril_download", "cancelled");
				assert.deepEqual(codes(await plan(table, ctx, orderOf("siril"))), ["justCancelled"]);
			},
			"admin",
			second,
		);
	});

	it("is cancelled while it loads, not while it unpacks, and isn't begun again at once", async () => {
		await atTable(async (table, ctx) => {
			await run1(table, ctx, D20);
			const { job } = await stateOf(table, ctx, "catalog", "running");
			backend.tools.tell("astrometry_catalog_download", { stage: "extract" });
			assert.equal((await table.cancelTool!({ kind: "catalog", job }, ctx)).kind, "none");
			backend.tools.tell("astrometry_catalog_download", { stage: "download" });
			assert.equal((await table.cancelTool!({ kind: "catalog", job }, ctx)).kind, "requested");
			await stateOf(table, ctx, "catalog", "cancelled");
			assert.deepEqual(codes(await plan(table, ctx, { ...D20, again: true })), ["justCancelled"]);
			assert.equal((await table.cancelTool!({ kind: "catalog", job }, ctx)).kind, "none");
		});
		assert.equal(orders().filter(({ path }) => path.endsWith("/cancel")).length, 1);
	});
});

describe("an order", () => {
	it("is sent once, however often and from however many tables it is confirmed", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			const planned = await plan(table, ctx, orderOf("solve"));
			const second = await k.thingIn(k.pi);
			await k.holding(await personAt("Ben"), k.pi, second, async (other, otherCtx) => {
				await until(other.connection!, ({ state }) => state === "online", within("the backend", otherCtx));
				await other.setToolForm!({ image: image() }, otherCtx);
				const theirs = await plan(other, otherCtx, orderOf("solve"));
				const went = await Promise.all([
					start(table, ctx, orderOf("solve"), planned),
					start(table, ctx, orderOf("solve"), planned),
					start(other, otherCtx, orderOf("solve"), theirs),
				]);
				assert.deepEqual(went.map(({ kind }) => kind).sort(), ["blocked", "blocked", "started"]);
			});
			assert.equal(orders().length, 1);
			// Over since: the plan was of before.
			backend.tools.end("astrometry_solve", "error");
			await stateOf(table, ctx, "solve", "failed");
			assert.equal((await start(table, ctx, orderOf("solve"), planned)).kind, "moved");
		});
		assert.equal(orders().length, 1);
	});

	it("isn't carried out once something changed since it was shown", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			const planned = await plan(table, ctx, orderOf("solve"));
			await table.setToolForm!({ radius: 5 }, ctx);
			assert.equal((await start(table, ctx, orderOf("solve"), planned)).kind, "moved");
			const now = await plan(table, ctx, orderOf("solve"));
			backend.tools.disk.add(`${folder()}/m42.wcs`);
			assert.equal((await start(table, ctx, orderOf("solve"), now)).kind, "moved", "a file came");
			assert.equal((await start(table, ctx, orderOf("solve"), { ...now, token: "" })).kind, "moved");
		});
		assert.deepEqual(orders(), []);
	});

	it("whose answer is lost is found in the backend's jobs and not sent again", async () => {
		backend.tools.onOrder = "vanish";
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			assert.equal((await run1(table, ctx, orderOf("solve"))).kind, "unclear");
			assert.notEqual((await stateOf(table, ctx, "solve", "running")).job, "");
		});
		assert.equal(orders().length, 1);
	});

	it("whose answer is lost is found also when it is over by then", async () => {
		backend.tools.onOrder = "vanish";
		const wcs = `${folder()}/m42.wcs`;
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			const planned = await plan(table, ctx, orderOf("solve"));
			// Over before anyone can look: the backend's job no longer names the picture then.
			const jobs = backend.jobs.set.bind(backend.jobs);
			backend.jobs.set = (id, job) => {
				jobs(id, job);
				queueMicrotask(() =>
					backend.tools.end("astrometry_solve", "ok", { result: { ...backend.tools.solution, wcs_path: wcs } }),
				);
				return backend.jobs;
			};
			await start(table, ctx, orderOf("solve"), planned);
			assert.equal((await stateOf(table, ctx, "solve", "done")).solved?.wcs, wcs);
		});
	});

	it("without an answer stays beside a later one of its kind, and is looked for on", async () => {
		await atTable(async (table, ctx) => {
			backend.tools.onOrder = "lose";
			await table.setToolForm!({ image: image() }, ctx);
			await run1(table, ctx, orderOf("solve"));
			backend.tools.onOrder = "do";
			const other = `${run.dir}/outputs/stacked_rgb.fits`;
			await table.setToolForm!({ image: other }, ctx);
			await run1(table, ctx, orderOf("solve"), { intoRun: true });
			await stateOf(table, ctx, "solve", "running");
			const states = () => table.tools!.value.jobs.map(({ target, state }) => [target, state]);
			assert.deepEqual(states(), [
				[image(), "unclear"],
				[other, "running"],
			]);
			// The first one did arrive, only late.
			backend.tools.end("astrometry_solve", "error");
			await until(table.tools!, ({ jobs }) => jobs.some(({ state }) => state === "failed"), within("the end", ctx));
			backend.tools.begin("astrometry_solve", {
				...{ solve_file: image(), wcs_path: `${folder()}/m42.wcs` },
				command: ["astap_cli", "-f", image()],
			});
			await until(
				table.tools!,
				({ jobs }) => jobs.some(({ target, state }) => target === image() && state === "running"),
				within("the late one", ctx),
			);
		});
	});

	it("is followed where it was sent when the table asks another backend meanwhile, and cancelled only there", async () => {
		const elsewhere = await FakeBackend.start(finishedRun("other"));
		elsewhere.schema = TOOLS_SCHEMA;
		// A job of the same number that is someone else's.
		elsewhere.jobs.set("job_1", { type: "astrometry_solve", state: "running", data: { wcs_path: "/theirs.wcs" } });
		try {
			await atTable(async (table, ctx) => {
				const D20 = orderOf("catalog", { catalog: "d20" });
				await table.setToolForm!({ image: image() }, ctx);
				await run1(table, ctx, orderOf("solve"));
				await stateOf(table, ctx, "solve", "running");
				await run1(table, ctx, D20, { besideRun: true });
				const { job } = await stateOf(table, ctx, "catalog", "running");
				await table.setAddress!({ address: elsewhere.address }, ctx);
				assert.equal(table.tools!.value.form.image, "", "what is set is of the other one's disk");
				assert.deepEqual(
					table.tools!.value.jobs.map(({ kind, address }) => [kind, address]),
					[
						["solve", backend.address],
						["catalog", backend.address],
					],
				);
				assert.equal((await table.cancelTool!({ kind: "catalog", job }, ctx)).kind, "requested");
				await stateOf(table, ctx, "catalog", "cancelled");
				const wcs = `${folder()}/m42.wcs`;
				backend.tools.end("astrometry_solve", "ok", { result: { ...backend.tools.solution, wcs_path: wcs } }, [
					wcs,
				]);
				assert.equal((await stateOf(table, ctx, "solve", "done")).solved?.wcs, wcs);
				// Its files are on the first one's disk.
				const saving = await plan(table, ctx, orderOf("saveSolved", { target: "/made-up/x.fits" }));
				assert.deepEqual(codes(saving), ["nothingSolved"]);
			}, "owner");
			assert.deepEqual(elsewhere.posts, []);
		} finally {
			await elsewhere.down();
		}
	});

	it("goes nowhere when another backend is set while it is looked at", async () => {
		const elsewhere = await FakeBackend.start(finishedRun("other"));
		let open = () => {};
		try {
			await atTable(async (table, ctx) => {
				await table.setToolForm!({ image: image() }, ctx);
				const planned = await plan(table, ctx, orderOf("solve"));
				let isAsked = () => {};
				const asked = new Promise<void>((done) => {
					isAsked = done;
				});
				const held = new Promise<void>((done) => {
					open = done;
				});
				backend.hold = (path) => {
					if (path !== "/api/jobs") return undefined;
					isAsked();
					return held;
				};
				const went = start(table, ctx, orderOf("solve"), planned);
				await asked;
				await table.setAddress!({ address: elsewhere.address }, ctx);
				open();
				assert.equal((await went).kind, "moved");
				assert.deepEqual(table.tools!.value.jobs, [], "nor into the table of the new one");
			}, "owner");
			assert.deepEqual([orders(), elsewhere.posts], [[], []]);
		} finally {
			open();
			await elsewhere.down();
		}
	});

	it("that saved a part of what was asked for isn't finished", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			await run1(table, ctx, orderOf("solve"));
			const wcs = `${folder()}/m42.wcs`;
			backend.tools.end("astrometry_solve", "ok", { result: { ...backend.tools.solution, wcs_path: wcs } }, [wcs]);
			await stateOf(table, ctx, "solve", "done");
			backend.tools.notCopied = [".wcs", "_G.fit"];
			const saved = await run1(table, ctx, orderOf("saveSolved", { target: `${folder()}/s.fits` }));
			assert.deepEqual(saved, { kind: "halfway", words: `${folder()}/s.wcs` });

			await table.setToolForm!({ pccImage: image(), wcs, output: `${folder()}/c.fits` }, ctx);
			await run1(table, ctx, orderOf("pcc"));
			const made = ["c.fits", "c_R.fit", "c_G.fit", "c_B.fit"].map((one) => `${folder()}/${one}`);
			backend.tools.end(
				"pcc_run",
				"ok",
				{ result: { ...backend.tools.calibration, output_channels: made.slice(1) } },
				made,
			);
			await stateOf(table, ctx, "pcc", "done");
			const parts = await run1(table, ctx, orderOf("savePcc", { target: `${folder()}/f.fits` }));
			assert.deepEqual(parts, { kind: "halfway", words: `${folder()}/f_G.fit, ${folder()}/f.wcs` });
		});
	});

	it("that never arrived keeps a second one back while it may still begin", async () => {
		backend.tools.onOrder = "lose";
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			assert.equal((await run1(table, ctx, orderOf("solve"))).kind, "unclear");
			await stateOf(table, ctx, "solve", "unclear");
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["unclear"]);
		});
		assert.equal(orders().length, 1);
	});

	const heldBy = (stem: string) => `tool ${backendOf(backend.address)} files ${stem}`;
	/** As if the answer had stayed out for longer than it is waited for. */
	const longAgo = (what: string) =>
		k.host.root(async (inner) => {
			const when = new Date(Date.now() - LOST_MS - 1000).toISOString();
			await keeperOf(await inner.get(Holds, {})).lost(what, inner, when);
		}, context);

	it("without an answer is held past a restart and for every table, until a person who saw what is known frees it", async () => {
		backend.tools.onOrder = "lose";
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			assert.equal((await run1(table, ctx, orderOf("solve"))).kind, "unclear");
		});
		const second = await k.thingIn(k.pi);
		await k.reload();
		backend.tools.onOrder = "do";
		const what = { kind: "solve", stem: `${folder()}/m42`, address: "" } as const;
		await atTable(
			async (table, ctx) => {
				// Another table: the first may still begin, and would write the same files.
				await table.setToolForm!({ image: image() }, ctx);
				assert.deepEqual((await plan(table, ctx, orderOf("solve"))).obstacles, [
					{ code: "unclear", what: "", words: "" },
				]);
				assert.equal((await table.lookUnclearTool!(what, ctx)).kind, "waiting");
				assert.equal((await table.releaseTool!({ ...what, token: "x", gone: false }, ctx)).kind, "waiting");
				await longAgo(heldBy(what.stem));
				assert.equal(
					(await plan(table, ctx, orderOf("solve"))).obstacles[0]?.what,
					"late",
					"time alone frees nothing",
				);
				// One of its type that goes on may be the very one.
				backend.tools.begin("astrometry_solve", { solve_file: "/made-up/other.fits" });
				assert.equal((await table.lookUnclearTool!(what, ctx)).kind, "active");
				backend.tools.end("astrometry_solve", "error");
				const known = await table.lookUnclearTool!(what, ctx);
				assert.deepEqual([known.kind, known.jobs, known.events.length], ["ready", [], 1]);
				assert.equal((await table.releaseTool!({ ...what, token: "x", gone: false }, ctx)).kind, "moved");
				assert.equal(
					(await table.releaseTool!({ ...what, token: known.token, gone: false }, ctx)).kind,
					"released",
				);
				assert.equal((await table.lookUnclearTool!(what, ctx)).kind, "none");
				assert.equal((await plan(table, ctx, orderOf("solve"))).kind, "ready");
			},
			"admin",
			second,
		);
		assert.equal(orders().length, 1);
	});

	it("is held at the backend it was sent to, whatever the table asks meanwhile", async () => {
		const elsewhere = await FakeBackend.start(finishedRun("other"));
		elsewhere.schema = TOOLS_SCHEMA;
		elsewhere.tools.disk.add(image());
		elsewhere.tools.astap = backend.tools.astap;
		try {
			await atTable(async (table, ctx) => {
				const planned = async (address: string) => {
					await table.setAddress!({ address }, ctx);
					await until(table.runs!, (runs) => runs.length === 1, within("the runs", ctx));
					await table.setToolForm!({ image: image() }, ctx);
					return codes(await plan(table, ctx, orderOf("solve")));
				};
				backend.tools.onOrder = "lose";
				await table.setToolForm!({ image: image() }, ctx);
				await run1(table, ctx, orderOf("solve"));
				assert.deepEqual(await planned(elsewhere.address), []);
				assert.deepEqual(await planned(backend.address.replace("127.0.0.1", "LOCALHOST")), ["unclear"]);
			}, "owner");
			assert.deepEqual(
				elsewhere.posts.filter(({ path }) => isOrder(path)),
				[],
			);
		} finally {
			await elsewhere.down();
		}
	});

	it("saved without an answer is held by its name alone, and shows as freed once it is", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			await run1(table, ctx, orderOf("solve"));
			const wcs = `${folder()}/m42.wcs`;
			backend.tools.end("astrometry_solve", "ok", { result: { ...backend.tools.solution, wcs_path: wcs } }, [wcs]);
			await stateOf(table, ctx, "solve", "done");
			backend.tools.onOrder = "lose";
			const target = `${folder()}/b.fits`;
			assert.equal((await run1(table, ctx, orderOf("saveSolved", { target }))).kind, "unclear");
			assert.deepEqual(codes(await plan(table, ctx, orderOf("saveSolved", { target }))), ["unclear"]);
			assert.equal((await plan(table, ctx, orderOf("saveSolved", { target: `${folder()}/c.fits` }))).kind, "ready");
			const stem = `${folder()}/b`;
			await longAgo(heldBy(stem));
			const { token } = await table.lookUnclearTool!({ kind: "saveSolved", stem, address: "" }, ctx);
			assert.equal(
				(await table.releaseTool!({ kind: "saveSolved", stem, address: "", token, gone: false }, ctx)).kind,
				"released",
			);
			await stateOf(table, ctx, "saveSolved", "freed");
		});
	});

	it("doesn't go into a run's folder where a resume without an answer may still begin", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: `${run.dir}/outputs/stacked_rgb.fits` }, ctx);
			assert.equal((await plan(table, ctx, orderOf("solve"))).kind, "ready");
			await k.host.root(async (inner) => {
				await keeperOf(await inner.get(Holds, {})).mark(run.dir, inner, { address: backend.address });
			}, context);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["runHeld"]);
		});
		assert.deepEqual(orders(), []);
	});

	it("the backend refuses, or isn't there for, says so", async () => {
		backend.tools.onOrder = "refuse";
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			assert.deepEqual(await run1(table, ctx, orderOf("solve")), { kind: "refused", words: "an invented no" });
			await backend.down();
			assert.equal((await plan(table, ctx, orderOf("solve"))).kind, "failed");
			assert.notEqual((await table.lookTool!({ what: "astap" }, ctx)).problem, "");
			await backend.up();
		});
	});

	it("isn't in doubt where the backend finds the run's folder worked in, whatever the order", async () => {
		await atTable(async (table, ctx) => {
			const busy = (end: string) =>
				backend.instead.set(end, (_request, response) => {
					const details = { run_id: "night-7", reason: "job_active" };
					response.writeHead(409, { "Content-Type": "application/json" });
					return response.end(JSON.stringify({ error: { code: "RUN_ACTIVE", message: "invented", details } }));
				});
			await table.setToolForm!({ image: image() }, ctx);
			busy("/astrometry/solve");
			assert.deepEqual(await run1(table, ctx, orderOf("solve")), { kind: "runActive", words: "night-7" });
			assert.equal(table.tools!.value.jobs[0]?.state, "refused");
			backend.instead.clear();
			await run1(table, ctx, orderOf("solve"));
			backend.tools.end(
				"astrometry_solve",
				"ok",
				{ result: { ...backend.tools.solution, wcs_path: `${folder()}/m42.wcs` } },
				[`${folder()}/m42.wcs`],
			);
			await stateOf(table, ctx, "solve", "done");
			// One without a job, which would else be taken for broken off halfway.
			busy("/save-solved");
			const saving = orderOf("saveSolved", { target: `${folder()}/b.fits` });
			assert.deepEqual(await run1(table, ctx, saving), { kind: "runActive", words: "night-7" });
			backend.instead.clear();
			assert.equal((await run1(table, ctx, saving)).kind, "done", "nothing is held");
		});
	});

	it("is no plain no when the backend may have broken it off halfway", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			await run1(table, ctx, orderOf("solve"));
			backend.tools.end(
				"astrometry_solve",
				"ok",
				{ result: { ...backend.tools.solution, wcs_path: `${folder()}/m42.wcs` } },
				[`${folder()}/m42.wcs`],
			);
			await stateOf(table, ctx, "solve", "done");
			backend.tools.onOrder = "refuse";
			const saving = orderOf("saveSolved", { target: `${folder()}/b.fits` });
			// The real one copies the picture before it looks at the solution.
			backend.tools.refusal = 403;
			assert.deepEqual(await run1(table, ctx, saving), { kind: "halfway", words: "an invented no" });
			backend.tools.refusal = 404;
			assert.deepEqual(await run1(table, ctx, saving), { kind: "refused", words: "an invented no" });
			backend.tools.refusal = 500;
			assert.deepEqual(await run1(table, ctx, saving), { kind: "halfway", words: "" });
			// Of a job one is looked for: here none is ever found.
			backend.tools.refusal = 500;
			assert.equal((await run1(table, ctx, orderOf("solve"), { replace: true })).kind, "unclear");
			await stateOf(table, ctx, "solve", "unclear");
		});
	});

	it("is followed over an absence of the backend, and lost when it was started anew", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			await run1(table, ctx, orderOf("solve"));
			await backend.down();
			await new Promise((done) => setTimeout(done, 1700));
			assert.equal(table.tools!.value.jobs[0]?.state, "running");
			backend.jobs.clear();
			await backend.up();
			await stateOf(table, ctx, "solve", "lost");
		});
	});
});

describe("who may", () => {
	it("run a tool: an Admin of the Pi; an Editor sets the form", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: image() }, ctx);
			await refused(plan(table, ctx, orderOf("solve")), "forbidden", "onlyPiAdmin");
			await refused(plan(table, ctx, orderOf("stack")), "forbidden", "onlyPiAdmin");
			await refused(table.lookTool!({ what: "astap" }, ctx), "forbidden", "onlyPiAdmin");
			await refused(start(table, ctx, orderOf("solve"), { token: "x" } as ToolPlan), "forbidden", "onlyPiAdmin");
			await refused(table.cancelTool!({ kind: "solve", job: "job_1" }, ctx), "forbidden", "onlyPiAdmin");
			await refused(
				table.lookUnclearTool!({ kind: "solve", stem: "", address: "" }, ctx),
				"forbidden",
				"onlyPiAdmin",
			);
			await refused(
				table.releaseTool!({ kind: "solve", stem: "", address: "", token: "x", gone: false }, ctx),
				"forbidden",
				"onlyPiAdmin",
			);
		}, "editor");
		assert.deepEqual(backend.posts, []);
	});

	it("install a program or name the one to run: an owner of the Pi alone", async () => {
		await atTable(async (table, ctx) => {
			await refused(plan(table, ctx, orderOf("install")), "forbidden", "onlyOwnerProgram");
			await refused(
				start(table, ctx, orderOf("install"), { token: "x" } as ToolPlan),
				"forbidden",
				"onlyOwnerProgram",
			);
			await refused(table.setAstap!({ program: "/bin/sh" }, ctx), "forbidden", "onlyOwnerProgram");
			await refused(table.setAstap!({ dataDir: "/made-up/planted" }, ctx), "forbidden", "onlyOwnerProgram");
			// Not by the form either, which an Editor may set.
			await assert.rejects(async () => table.setToolForm!({ dataDir: "/made-up/planted" } as never, ctx));
			await table.lookTool!({ what: "astap" }, ctx);
		});
		assert.deepEqual(orders(), []);
		assert.deepEqual(backend.tools.searched, ["/made-up/astap"], "nothing is looked through but the backend's own");
		await atTable(async (table, ctx) => {
			await table.setAstap!({ program: "/made-up/astap_cli", dataDir: "/made-up/chosen" }, ctx);
			assert.deepEqual(
				[table.tools!.value.form.program, table.tools!.value.form.dataDir],
				["/made-up/astap_cli", "/made-up/chosen"],
			);
			const before = backend.tools.searched.length;
			const planned = await plan(table, ctx, orderOf("install"));
			assert.deepEqual([planned.folder, planned.archives], ["/made-up/chosen", ["astap_cli.zip"]]);
			assert.deepEqual(noted(planned), ["noChecksum", "notRun", "otherProgram"]);
			assert.match(planned.source, /^https:\/\/sourceforge\.net\//);
			assert.equal((await start(table, ctx, orderOf("install"), planned)).kind, "started");
			backend.tools.end("astrometry_install_cli", "ok");
			await stateOf(table, ctx, "install", "done");
			await new Promise((done) => setTimeout(done, 200));
			assert.equal(backend.tools.searched.length, before, "what was installed isn't run by itself");
		}, "owner");
		assert.equal(orders().length, 1);
	});
});
