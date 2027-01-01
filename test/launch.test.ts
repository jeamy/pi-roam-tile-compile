// New runs on the server, and what else is done to them: the plan and what speaks against it, that each is sent once
// however often and from wherever it is asked for, what becomes of one without an answer, queues, reports, deletions,
// folders, and who may do it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, type PagePerson, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { matches, queueIds, runId, runName, sanitized } from "../config/run-names.ts";
import { type TableId, TableKind } from "../contract.ts";
import type { StartPlan } from "../launch.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { backendOf, startOf } from "../send-once.ts";
import tableServer from "../server.ts";
import { Holds, keeperOf, LOST_MS } from "../shell/orders.ts";
import { holdOfFiles } from "../writers.ts";
import { FakeBackend, type FakeRun, finishedRun, nested, runningRun, scanResult } from "./fake-backend.ts";
import { CONFIG, RESUME_SCHEMA } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Table = Reference<typeof TableKind.contract>;
type At = Ctx<PiRoamPrincipal>;
type Rung = "editor" | "admin" | "owner";

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
let nights = 0;
const LIGHTS = "/made-up/lights";
const fits = (n: number, name = "light") =>
	Array.from({ length: n }, (_, at) => ({ name: `${name}_${at}.fits`, type: "file" as const }));

beforeEach(async () => {
	// A run of its own for each case: the Pi remembers which one something may still begin in.
	run = finishedRun(`old-${++nights}`);
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	run.config = CONFIG.replace("star_topk: 80", "star_topk: 70");
	backend = await FakeBackend.start(run);
	backend.folders[LIGHTS] = [...fits(40), { name: "notes.txt", type: "file" }];
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	assert.ok(backend.asked.every((request) => !/\/runs\/[^/]+\/status(\?|$)/.test(request)));
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function personAt(name: string, rung: Rung = "admin"): Promise<PagePerson> {
	const one = await k.person(name);
	if (rung === "owner") await k.things.setOwner({ person: one.person, owner: true }, context);
	if (rung === "admin") await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
	return one;
}
async function ready(table: Table, ctx: At) {
	await until(table.config!, ({ state }) => state === "ready", within("the config", ctx));
	await until(table.connection!, ({ state }) => state === "online", within("the runs", ctx));
	await until(table.protocol!, (protocol) => protocol !== null, within("the log", ctx));
}
async function atTable(work: (table: Table, ctx: At) => Promise<void>, rung: Rung = "admin"): Promise<TableId> {
	const table = await k.thingIn(k.pi);
	await k.holding(await personAt("Ann", rung), k.pi, table, async (ref, ctx) => {
		await ready(ref, ctx);
		await ref.setLights!({ input: LIGHTS, runName: "Night" }, ctx);
		await work(ref, ctx);
	});
	return table;
}
const edit = (table: Table, ctx: At, values: Record<string, string>) =>
	table.editParams!({ changes: Object.entries(values).map(([path, typed]) => ({ path, typed })), from: "hand" }, ctx);
const plan = (table: Table, ctx: At, config: "draft" | "saved" = "saved", filter = "") =>
	table.planStart!({ config, filter }, ctx);
const start = (table: Table, ctx: At, { token, config, filter }: StartPlan, besideRun = false) =>
	table.startRun!({ config, filter, token: token || "none", besideRun }, ctx);
const obstacles = (of: StartPlan) => of.obstacles.map(({ code, what }) => [code, what]);
const hints = (of: StartPlan) => of.hints.map(({ code, what }) => [code, what]);
// Called, not read: an assertion on a list would be taken for its type from there on.
const deletes = () => backend.deletes;
const writes = () => backend.writes;
/** As if the answer to what was sent for `what` had stayed out for longer than it is waited for. */
const longAgo = (what: string) =>
	k.host.root(async (inner) => {
		const when = new Date(Date.now() - LOST_MS - 1000).toISOString();
		await keeperOf(await inner.get(Holds, {})).lost(what, inner, when);
	}, context);
const refOf = ({ id, dir }: { id: string; dir: string }) => ({ id, dir });
/** Three filters in one folder, told apart by their files' names. */
async function mono(table: Table, ctx: At) {
	backend.features = ["nested_run_id"];
	backend.folders[LIGHTS] = [...fits(35, "Ha"), ...fits(35, "OIII"), ...fits(35, "SII")];
	await edit(table, ctx, { "data.color_mode": "MONO" });
	for (const name of ["Ha", "OIII", "SII"]) {
		await table.addFilter!(ctx);
		const { id } = (await until(
			table.lights!,
			({ filters }) => filters.some((filter) => filter.name === ""),
			within("the filter", ctx),
		))!.filters.find((filter) => filter.name === "")!;
		await table.setFilter!({ id, name, pattern: `${name.toLowerCase()}_*.fits` }, ctx);
	}
}

describe("a run's name", () => {
	it("is made as the backend makes it", () => {
		assert.equal(sanitized("M 1/Ha ü"), "M_1_Ha");
		assert.equal(sanitized("aüb"), "a__b", "byte by byte");
		assert.deepEqual(["", "  ", "..", "__", "a.b-c_d"].map(runName), ["run", "run", "run", "run", "a.b-c_d"]);
		assert.equal(runId("Night", new Date(2030, 0, 5, 7, 8, 9)), "Night_20300105_070809");
		assert.deepEqual(queueIds("N", ["Ha", "", "Ha", "O III"]), ["N/Ha", "N/item-2", "N/Ha-2", "N/O_III"]);
	});

	it("takes a file for a pattern as the backend does", () => {
		assert.ok(matches("Ha_*.fits", "ha_01.FITS"));
		assert.ok(matches("", "anything"));
		assert.ok(matches("a(1)?.fits", "a(1)x.fits"));
		assert.ok(!matches("Ha.*", "Hax1"));
	});
});

describe("the plan of a start", () => {
	it("tells what is computed from where to where, with which config, and what differs from the last run", async () => {
		await atTable(async (table, ctx) => {
			await edit(table, ctx, { "pcc.k_max": "2.5" });
			const drafted = await plan(table, ctx, "draft");
			assert.equal(drafted.kind, "ready");
			assert.deepEqual(drafted.items, [{ filter: "", folder: LIGHTS, pattern: "", files: 40, flat: "" }]);
			assert.deepEqual(
				[drafted.name, drafted.runsDir, drafted.ownRunsDir, drafted.mode],
				["Night", "/made-up", false, "OSC"],
			);
			assert.deepEqual(drafted.changes, [{ key: "pcc.k_max", before: "3.5", after: "2.5" }]);
			assert.equal(drafted.last?.run, run.id);
			assert.deepEqual(drafted.last?.changes, [
				{ key: "pcc.k_max", before: "3.5", after: "2.5" },
				{ key: "registration.star_topk", before: "70", after: "80" },
			]);
			const saved = await plan(table, ctx, "saved");
			assert.equal(saved.changes.length, 1, "the open changes are told either way");
			assert.deepEqual(
				saved.last?.changes.map(({ key }) => key),
				["registration.star_topk"],
			);
			assert.notEqual(saved.token, drafted.token);
			assert.deepEqual(hints(saved), [["noScan", ""]]);
		});
		assert.deepEqual(writes(), []);
	});

	it("holds the table's own scan against the folder as it is now", async () => {
		await atTable(async (table, ctx) => {
			await table.scanLights!({ folders: [LIGHTS], besideRun: false }, ctx);
			const [job] = [...backend.jobs.keys()];
			assert.deepEqual(hints(await plan(table, ctx)), [
				["noScan", ""],
				["job", "scan"],
			]);
			backend.jobs.set(job!, { type: "scan", state: "ok", data: { result: scanResult(LIGHTS) } });
			await until(table.scan!, ({ state }) => state === "done", within("the scan", ctx));
			const current = await plan(table, ctx);
			assert.deepEqual([current.scan.state, current.scan.frames, hints(current)], ["current", 40, []]);
			backend.folders[LIGHTS]!.push(...fits(2, "later"));
			assert.deepEqual(hints(await plan(table, ctx)), [["scanStale", "42|40"]]);
			await edit(table, ctx, { "data.color_mode": "MONO" });
			assert.ok(hints(await plan(table, ctx, "draft")).some(([code]) => code === "modeDiffers"));
			backend.folders["/made-up/other"] = fits(5);
			await table.setLights!({ input: "/made-up/other" }, ctx);
			assert.deepEqual(hints(await plan(table, ctx)), [
				["fewFrames", "5|30"],
				["scanOther", LIGHTS],
			]);
		});
	});

	it("is blocked by what makes a run impossible, each by its name", async () => {
		await atTable(async (table, ctx) => {
			const at = async (input: string) => {
				await table.setLights!({ input }, ctx);
				const found = await plan(table, ctx);
				assert.equal(found.kind, "blocked");
				assert.equal((await start(table, ctx, found)).kind, "blocked");
				return obstacles(found);
			};
			backend.missing.add("/made-up/gone");
			backend.noFolders.add("/made-up/file.fits");
			backend.folders["/made-up/empty"] = [{ name: "notes.txt", type: "file" }];
			assert.deepEqual(await at(""), [["noInput", ""]]);
			assert.deepEqual(await at("lights"), [["relative", "lights"]]);
			assert.deepEqual(await at("/elsewhere"), [["denied", "/elsewhere"]]);
			backend.instead.set("/api/fs/list", (_request, response) => response.writeHead(500).end("500"));
			assert.deepEqual(await at("/made-up/unreadable"), [["denied", "/made-up/unreadable"]]);
			backend.instead.clear();
			assert.deepEqual(await at("/made-up/gone"), [["missing", "/made-up/gone"]]);
			assert.deepEqual(await at("/made-up/file.fits"), [["noFolder", "/made-up/file.fits"]]);
			assert.deepEqual(await at("/made-up/empty"), [["noFiles", "/made-up/empty"]]);
			await table.setLights!({ input: LIGHTS, runsDir: "/elsewhere" }, ctx);
			assert.deepEqual(obstacles(await plan(table, ctx)), [["runsDirDenied", "/elsewhere"]]);
			await table.setLights!({ runsDir: "" }, ctx);
			backend.check = {
				ok: false,
				errors: ["an invented error"],
				warnings: ["an invented warning"],
				path_issues: [
					{ key: "pcc.catalog", configured: "/gone", message: "not found", blocking: true },
					{ key: "other.path", configured: "/gone", message: "standard used", blocking: false },
				],
			};
			const checked = await plan(table, ctx);
			assert.deepEqual(obstacles(checked), [
				["invalid", ""],
				["path", "pcc.catalog"],
			]);
			assert.deepEqual(
				[checked.errors, checked.warnings, checked.pathIssues.length],
				[["an invented error"], ["an invented warning"], 2],
			);
		});
		assert.deepEqual(writes(), []);
	});

	it("tells what is worth knowing and blocks nothing by it", async () => {
		backend.guardrails.push({ id: "bge_pcc", status: "check" });
		backend.config = CONFIG.replace("use_dark: false", "use_dark: true");
		backend.missing.add("/made-up/new");
		await atTable(async (table, ctx) => {
			await table.setLights!({ runsDir: "/made-up/new", runName: "M 1", framesMin: 50 }, ctx);
			const found = await plan(table, ctx);
			assert.equal(found.kind, "ready");
			assert.deepEqual(hints(found), [
				["fewFrames", "40|50"],
				["runsDirNew", "/made-up/new"],
				["renamed", "M_1"],
				["noScan", ""],
				["noSource", "dark"],
				["guardrail", "bge_pcc"],
			]);
			assert.deepEqual(found.calibration, [{ kind: "dark", source: "" }]);
		});
	});

	it("doesn't take over what someone else saved since the draft was begun, but the saved config goes", async () => {
		await atTable(async (table, ctx) => {
			await edit(table, ctx, { "pcc.k_max": "2.5" });
			backend.config = backend.config.replace("star_topk: 80", "star_topk: 90");
			assert.deepEqual(obstacles(await plan(table, ctx, "draft")), [["foreign", ""]]);
			assert.equal((await plan(table, ctx, "saved")).kind, "ready");
		});
	});

	it("isn't made when something of it can't be read", async () => {
		await atTable(async (table, ctx) => {
			backend.instead.set("/api/guardrails", (_request, response) => response.writeHead(500).end());
			const found = await plan(table, ctx);
			assert.deepEqual([found.kind, found.problem], ["failed", "refused"]);
			assert.equal((await start(table, ctx, found)).kind, "blocked");
		});
		assert.deepEqual(writes(), []);
	});
});

describe("a start", () => {
	it("sends the config with the open changes, saves nothing, and the table follows the run", async () => {
		await atTable(async (table, ctx) => {
			await edit(table, ctx, { "pcc.k_max": "2.5" });
			const shared = backend.config;
			assert.deepEqual(await start(table, ctx, await plan(table, ctx, "draft")), { kind: "started", words: "" });
			assert.equal(backend.starts.length, 1);
			const { body } = backend.starts[0]!;
			assert.deepEqual(Object.keys(body).sort(), ["config_yaml", "input_dir", "run_id"]);
			assert.match(String(body.run_id), /^Night_\d{8}_\d{6}$/);
			assert.match(String(body.config_yaml), /k_max: 2.5/);
			assert.match(String(body.config_yaml), /# the invented stars/, "the text is kept");
			assert.equal(backend.config, shared);
			assert.equal(Object.keys(table.draft!.value.edits).length, 1, "the draft stays");
			const id = String(body.run_id);
			assert.deepEqual(table.choice!.value.watched, { id, dir: `/made-up/${id}` });
			await until(
				table.monitor!,
				(monitor) => monitor?.run.id === id && monitor.state === "live",
				within("it", ctx),
			);
			assert.equal(table.launches!.value.launch?.state, "started");
		});
	});

	it("isn't sent into a folder a tool still writes into, and once it is through is", async () => {
		backend.folders["/made-up/out"] = [];
		await atTable(async (table, ctx) => {
			await table.setLights!({ runsDir: "/made-up/out" }, ctx);
			const planned = await plan(table, ctx);
			assert.equal(planned.kind, "ready");
			// A raw stack that was given the very folder the run's would be made in.
			const stack = { type: "preprocessing_run", data: { run_id: "stack", run_dir: "/made-up/out" } };
			backend.jobs.set("job_9", { ...stack, state: "running" });
			assert.equal((await start(table, ctx, await plan(table, ctx), true)).kind, "blocked");
			assert.deepEqual(backend.starts, []);
			backend.jobs.set("job_9", { ...stack, state: "ok" });
			assert.equal((await start(table, ctx, await plan(table, ctx), true)).kind, "started");
			assert.equal(backend.starts.length, 1);
		});
	});

	it("can be made with the saved config beside open changes, into a folder with any characters", async () => {
		const folder = "/made-up/Nächte & 'Ha' #1?";
		backend.folders[folder] = fits(31);
		backend.folders["/made-up/aus gabe%20"] = [];
		await atTable(async (table, ctx) => {
			await edit(table, ctx, { "pcc.k_max": "2.5" });
			await table.setLights!({ input: folder, runsDir: "/made-up/aus gabe%20" }, ctx);
			assert.equal((await start(table, ctx, await plan(table, ctx, "saved"))).kind, "started");
			const { body } = backend.starts[0]!;
			assert.deepEqual([body.input_dir, body.runs_dir], [folder, "/made-up/aus gabe%20"]);
			assert.equal(body.config_yaml, backend.config);
			const id = String(body.run_id);
			await until(
				table.monitor!,
				(monitor) => monitor?.run.id === id && monitor.state === "live",
				within("it", ctx),
			);
		});
	});

	it("is sent once: pressed twice, by two people, and from two tables", async () => {
		const second = await k.thingIn(k.pi);
		const ben = await personAt("Ben");
		await atTable(async (table, ctx) => {
			await k.holding(ben, k.pi, second, async (other, otherCtx) => {
				await ready(other, otherCtx);
				await other.setLights!({ input: LIGHTS, runName: "Other" }, otherCtx);
				const [planned, theirs] = [await plan(table, ctx), await plan(other, otherCtx)];
				const answers = await Promise.all([
					start(table, ctx, planned),
					start(table, ctx, planned, true),
					start(other, otherCtx, theirs, true),
				]);
				assert.deepEqual(
					answers.map(({ kind }) => kind),
					["started", "moved", "moved"],
				);
			});
		});
		assert.equal(backend.starts.length, 1);
	});

	it("does nothing when what was confirmed is no longer so", async () => {
		await atTable(async (table, ctx) => {
			await edit(table, ctx, { "pcc.k_max": "2.5" });
			const changes = [
				() => edit(table, ctx, { "pcc.k_max": "2.6" }),
				() => table.setLights!({ runName: "Another" }, ctx),
				async () => void backend.folders[LIGHTS]!.push(...fits(1, "later")),
				async () => {
					backend.config += "# a word\n";
				},
			];
			for (const change of changes) {
				const planned = await plan(table, ctx, "draft");
				assert.equal(planned.kind, "ready");
				await change();
				assert.equal((await start(table, ctx, planned)).kind, "moved");
			}
			assert.equal((await start(table, ctx, { ...(await plan(table, ctx)), token: "" })).kind, "moved");
		});
		assert.deepEqual(backend.starts, []);
	});

	it("asks once more while another run is computed, of this table or not", async () => {
		backend.runs.push({ ...runningRun("another"), modified: "2019-01-01T00:00:00Z" });
		backend.jobs.set("job_7", { type: "run", state: "running", run_id: "another", data: {} });
		backend.jobs.set("job_8", { type: "preprocessing", state: "running", data: {} });
		const table = await k.thingIn(k.pi);
		await k.holding(await personAt("Ann"), k.pi, table, async (ref, ctx) => {
			await ready(ref, ctx);
			await ref.setLights!({ input: LIGHTS }, ctx);
			const planned = await plan(ref, ctx);
			assert.deepEqual([planned.kind, planned.others], ["ready", ["another", "preprocessing"]]);
			assert.equal((await start(ref, ctx, planned)).kind, "beside");
			assert.deepEqual(backend.starts, []);
			assert.equal((await start(ref, ctx, planned, true)).kind, "started");
		});
	});

	it("runs no other program than the saved config names before an owner let it, and doesn't have it checked", async () => {
		backend.schema = RESUME_SCHEMA;
		// It comes with the shown run's values: that alone is no owner's word.
		run.config = "astrometry:\n  astap_bin: /made-up/x\n";
		const BIN = "astrometry.astap_bin";
		await atTable(async (table, ctx) => {
			await until(table.monitor!, (monitor) => (monitor?.phases.length ?? 0) > 0, within("the run", ctx));
			await table.loadValues!({ preset: null }, ctx);
			const held = await plan(table, ctx, "draft");
			assert.deepEqual(obstacles(held), [["program", `${BIN}: /made-up/x`]]);
			assert.deepEqual(held.programs, [{ key: BIN, value: "/made-up/x", confirmed: false }]);
			assert.equal((await start(table, ctx, held)).kind, "blocked");
			assert.deepEqual(backend.posts, [], "not even to the check");
			assert.equal((await plan(table, ctx, "saved")).kind, "ready", "the saved one names none");
			await table.confirmProgram!({ path: BIN, value: "/made-up/x" }, ctx);
			assert.equal((await start(table, ctx, await plan(table, ctx, "draft"))).kind, "started");
			const { body } = backend.starts[0]!;
			assert.match(String(body.config_yaml), /astap_bin: "?\/made-up\/x/);
			// The backend takes programs beside the config as well: none is ever named there.
			assert.deepEqual(Object.keys(body).sort(), ["config_yaml", "input_dir", "run_id"]);
		}, "owner");
	});

	it("is of just the files that were shown: others of the same number are another run", async () => {
		await atTable(async (table, ctx) => {
			const planned = await plan(table, ctx);
			backend.folders[LIGHTS] = fits(40, "other");
			assert.equal((await start(table, ctx, planned)).kind, "moved");
			const again = await plan(table, ctx);
			backend.runsDir = "/made-up/elsewhere";
			assert.equal((await start(table, ctx, again)).kind, "moved", "the backend's own output folder");
		});
		assert.deepEqual(backend.starts, []);
	});

	it("without an answer holds the next one past a restart, until a person who saw what is known frees it", async () => {
		backend.onStart = "lose";
		const what = startOf(backend.address);
		const first = await atTable(async (table, ctx) => {
			assert.equal((await start(table, ctx, await plan(table, ctx))).kind, "unclear");
			const { held, kind } = await plan(table, ctx);
			assert.deepEqual([kind, held?.id], ["blocked", table.launches!.value.launch?.id]);
			assert.equal((await table.lookUnclear!({ run: held! }, ctx)).kind, "waiting");
		});
		await k.reload();
		await longAgo(what);
		// At another table, which never saw that start.
		await atTable(async (table, ctx) => {
			const { held, obstacles } = await plan(table, ctx);
			assert.deepEqual(
				obstacles.map(({ code }) => code),
				["unclear"],
			);
			const known = await table.lookUnclear!({ run: held! }, ctx);
			assert.equal(known.kind, "ready");
			assert.equal(
				(await table.releaseUnclear!({ run: held!, token: known.token, gone: false }, ctx)).kind,
				"released",
			);
			assert.equal((await plan(table, ctx)).kind, "ready");
		});
		await k.holding(await personAt("Cleo"), k.pi, first, async (table, ctx) => {
			await until(table.launches!, ({ launch }) => launch?.state === "notFound", within("the end", ctx));
			assert.equal((await plan(table, ctx)).held, null, "what was freed isn't held anew");
		});
		assert.equal(backend.starts.length, 1);
	});

	it("waits for anything without an answer at its backend, also of a run the list doesn't have", async () => {
		await atTable(async (table, ctx) => {
			const hold = (address: string, at: string) =>
				k.host.root(async (inner) => {
					const holds = keeperOf(await inner.get(Holds, {}));
					await holds.mark("/far/away/q/Ha", inner, { address, at, run: "q/Ha" });
				}, context);
			await hold("http://made-up.example", "2030-01-05T20:00:00.000Z");
			assert.equal((await plan(table, ctx)).kind, "ready", "another backend's");
			await hold(backend.address.replace("127.0.0.1", "localhost"), "2030-01-05T20:00:01.000Z");
			const { kind, held } = await plan(table, ctx);
			assert.deepEqual([kind, held], ["blocked", { id: "q/Ha", dir: "/far/away/q/Ha" }]);
			await k.host.root(async (inner) => {
				const holds = keeperOf(await inner.get(Holds, {}));
				// A search that began for an earlier one frees nothing.
				await holds.close("/far/away/q/Ha", inner, "2030-01-05T20:00:00.000Z");
				assert.ok(await holds.isOpen("/far/away/q/Ha", inner));
				await holds.close("/far/away/q/Ha", inner);
			}, context);
		});
	});

	it("that did begin is told as that where it is to be freed, by its id and whatever the clocks say", async () => {
		backend.onStart = "vanish";
		// Its table is closed before it looks.
		let id = "";
		await atTable(async (table, ctx) => {
			await start(table, ctx, await plan(table, ctx));
			id = String(backend.starts[0]!.body.run_id);
		});
		// As if it had not been looked for: held, its job forgotten, the backend's clock an hour behind.
		await k.host.root(async (inner) => {
			const holds = keeperOf(await inner.get(Holds, {}));
			await holds.mark(startOf(backend.address), inner, { address: backend.address, run: id });
		}, context);
		await longAgo(startOf(backend.address));
		backend.jobs.clear();
		for (const event of backend.uiEvents) event.ts = new Date(Date.now() - 3_600_000).toISOString();
		await atTable(async (table, ctx) => {
			const { held } = await plan(table, ctx);
			assert.equal(held?.id, id);
			const known = await table.lookUnclear!({ run: held! }, ctx);
			assert.deepEqual([known.kind, known.run], ["begun", id]);
			assert.equal((await plan(table, ctx)).held, null);
		});
	});

	it("belongs to the backend it was sent to, whatever the table is set to since", async () => {
		const other = await FakeBackend.start(finishedRun("elsewhere"));
		const set = async (table: Table, ctx: At, to: FakeBackend) => table.setAddress!({ address: to.address }, ctx);
		try {
			await atTable(async (table, ctx) => {
				const planned = await plan(table, ctx);
				backend.hold = async (path) => {
					if (!path.endsWith("/start")) return;
					backend.hold = () => undefined;
					await set(table, ctx, other);
				};
				assert.equal((await start(table, ctx, planned)).kind, "started");
				assert.deepEqual([table.launches!.value.launch, table.choice!.value.watched], [null, null]);
				await set(table, ctx, backend);
				await until(table.launches!, ({ launch }) => launch?.state === "started", within("its own", ctx));
				await ready(table, ctx);

				await mono(table, ctx);
				backend.runs = backend.runs.filter(({ status }) => status !== "running");
				backend.jobs.clear();
				await table.askAgain!(ctx);
				await until(table.runs!, (runs) => runs.length === 1, within("the list", ctx));
				assert.equal((await start(table, ctx, await plan(table, ctx, "draft"))).kind, "started");
				const { job } = table.launches!.value.queue!;
				other.jobs.set(job, { type: "run", state: "running", data: { run_id: "theirs" } });
				await set(table, ctx, other);
				assert.equal((await table.stopQueue!({ job }, ctx)).kind, "none");
				assert.deepEqual(other.posts, []);
			}, "owner");
		} finally {
			await other.down();
		}
	});

	for (const how of ["refuse", "taken"] as const) {
		it(`tells a refusal in the backend's words, and lets a person try again (${how})`, async () => {
			backend.onStart = how;
			await atTable(async (table, ctx) => {
				const words = how === "refuse" ? "an invented refusal" : "Run ID collision";
				assert.deepEqual(await start(table, ctx, await plan(table, ctx)), { kind: "refused", words });
				assert.deepEqual([table.launches!.value.launch?.state, table.choice!.value.watched], ["refused", null]);
				backend.onStart = "start";
				assert.equal((await start(table, ctx, await plan(table, ctx))).kind, "started");
			});
		});
	}

	it("is refused for its config whatever status says so", async () => {
		backend.onStart = "refuse";
		await atTable(async (table, ctx) => {
			for (const status of [400, 422, 500]) {
				backend.refusal = status;
				const went = await start(table, ctx, await plan(table, ctx));
				assert.deepEqual(went, { kind: "refused", words: "an invented refusal" }, String(status));
			}
			assert.equal((await plan(table, ctx)).kind, "ready", "nothing is held");
		});
	});

	it("isn't carried out when the backend can't make its job", async () => {
		backend.onStart = "failed";
		await atTable(async (table, ctx) => {
			assert.deepEqual(await start(table, ctx, await plan(table, ctx)), {
				kind: "refused",
				words: "an invented failure",
			});
			assert.equal((await plan(table, ctx)).kind, "ready");
		});
	});

	it("shows the run in the folder the answer names, where it names one", async () => {
		backend.tellsDir = true;
		await atTable(async (table, ctx) => {
			assert.equal((await start(table, ctx, await plan(table, ctx))).kind, "started");
			const { launch } = table.launches!.value;
			assert.equal(table.choice!.value.watched?.dir, `/made-up/${launch?.id}`);
			assert.equal(launch?.runsDir, "/made-up");
		});
	});

	it("isn't carried out when the backend itself says that a run is active", async () => {
		backend.onStart = "active";
		await atTable(async (table, ctx) => {
			assert.equal((await start(table, ctx, await plan(table, ctx))).kind, "active");
			assert.equal(table.launches!.value.launch?.state, "refused");
			assert.ok(!obstacles(await plan(table, ctx)).some(([code]) => code === "unclear"));
		});
		assert.equal(backend.starts.length, 1);
	});

	for (const how of ["vanish", "late"] as const) {
		it(`finds the job of one whose answer was lost (${how}), follows it, and sends no second one`, async () => {
			backend.onStart = how;
			const second = await k.thingIn(k.pi);
			await atTable(async (table, ctx) => {
				const planned = await plan(table, ctx);
				assert.equal((await start(table, ctx, planned)).kind, "unclear");
				// Its job may be found by now: then it is one that was begun.
				assert.ok(["blocked", "moved"].includes((await start(table, ctx, planned)).kind));
				await k.holding(await personAt("Ben"), k.pi, second, async (other, otherCtx) => {
					await until(other.config!, ({ state }) => state === "ready", within("the config", otherCtx));
					await other.setLights!({ input: LIGHTS }, otherCtx);
					const theirs = await plan(other, otherCtx);
					if (table.launches!.value.launch?.state === "unclear") {
						assert.ok(
							obstacles(theirs).some(([code]) => code === "unclear"),
							"another table waits too",
						);
					}
				});
				await until(table.launches!, ({ launch }) => launch?.state === "started", within("the job", ctx));
				const { id } = table.launches!.value.launch!;
				await until(table.choice!, ({ watched }) => watched?.id === id, within("the run", ctx));
			});
			assert.equal(backend.starts.length, 1);
		});
	}

	it("stays unclear without an answer and a job, also over a restart of the Pi, and is never sent again", async () => {
		backend.onStart = "lose";
		const id = await atTable(async (table, ctx) => {
			assert.equal((await start(table, ctx, await plan(table, ctx))).kind, "unclear");
		});
		await k.reload();
		await k.holding(await personAt("Ben"), k.pi, id, async (table, ctx) => {
			await ready(table, ctx);
			assert.equal(table.launches!.value.launch?.state, "unclear");
			await table.askAgain!(ctx);
			await new Promise((done) => setTimeout(done, 500));
			assert.ok(obstacles(await plan(table, ctx)).some(([code]) => code === "unclear"));
		});
		assert.equal(backend.starts.length, 1);
	});

	it("isn't sent when nobody takes the connection", async () => {
		await atTable(async (table, ctx) => {
			const planned = await plan(table, ctx);
			await backend.down();
			assert.equal((await start(table, ctx, planned)).kind, "blocked");
			assert.equal(table.launches!.value.launch, null);
			await backend.up();
		});
		assert.deepEqual(backend.starts, []);
	});
});

describe("a queue", () => {
	const QUEUE = [
		{ filter: "Ha", input_dir: LIGHTS, pattern: "ha_*.fits" },
		{ filter: "OIII", input_dir: LIGHTS, pattern: "oiii_*.fits" },
		{ filter: "SII", input_dir: LIGHTS, pattern: "sii_*.fits" },
	];

	it("isn't started where the backend doesn't say that its runner takes it; each filter alone is", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			backend.features = [];
			const all = await plan(table, ctx, "draft");
			assert.deepEqual([all.kind, obstacles(all)], ["blocked", [["queueIds", ""]]]);
			const [ha, oiii, sii] = all.filters;
			assert.deepEqual(
				all.filters.map(({ name }) => name),
				["Ha", "OIII", "SII"],
			);
			// A run of its own takes all files there: no pattern can go with it.
			assert.deepEqual(obstacles(await plan(table, ctx, "draft", ha!.id)), [["patternAlone", "ha_*.fits"]]);
			backend.folders["/made-up/oiii"] = fits(33, "OIII");
			await table.setFilter!({ id: oiii!.id, folder: "/made-up/oiii" }, ctx);
			await table.setFilter!({ id: sii!.id, name: "S II" }, ctx);
			const one = await plan(table, ctx, "draft", oiii!.id);
			assert.deepEqual([one.kind, one.queue, one.name, one.filter], ["ready", false, "Night_OIII", oiii!.id]);
			assert.equal((await start(table, ctx, one)).kind, "started");
			const { body } = backend.starts[0]!;
			assert.deepEqual([body.input_dir, body.queue], ["/made-up/oiii", undefined]);
			assert.match(String(body.run_id), /^Night_OIII_\d{8}_\d{6}$/);
		});
	});

	it("computes several folders one after the other without filters, and leaves out a row switched off", async () => {
		await atTable(async (table, ctx) => {
			backend.features = ["nested_run_id"];
			const nights = ["/made-up/monday", "/made-up/tuesday", "/made-up/friday"];
			for (const [at, folder] of nights.entries()) backend.folders[folder] = fits(35 + at, "OSC");
			const before = await plan(table, ctx, "draft");
			await table.setLights!({ several: true }, ctx);
			for (const folder of nights) {
				await table.addFilter!(ctx);
				const { id } = (await until(
					table.lights!,
					({ filters }) => filters.some((filter) => filter.folder === ""),
					within("the row", ctx),
				))!.filters.find((filter) => filter.folder === "")!;
				await table.setFilter!({ id, folder }, ctx);
			}
			const [, second, third] = table.lights!.value.filters;
			await table.setFilter!({ id: second!.id, off: true }, ctx);
			const planned = await plan(table, ctx, "draft");
			assert.deepEqual([planned.kind, planned.queue, planned.mode], ["ready", true, before.mode]);
			assert.deepEqual(
				planned.items.map(({ folder, filter }) => [folder, filter]),
				[
					["/made-up/monday", ""],
					["/made-up/friday", ""],
				],
			);
			assert.equal((await start(table, ctx, planned)).kind, "started");
			const queue = backend.starts[0]!.body.queue as { input_dir: string }[];
			assert.deepEqual(
				queue.map(({ input_dir }) => input_dir),
				["/made-up/monday", "/made-up/friday"],
			);

			const [first] = table.lights!.value.filters;
			for (const id of [first!.id, third!.id]) await table.setFilter!({ id, off: true }, ctx);
			assert.ok(obstacles(await plan(table, ctx, "draft")).some(([code]) => code === "allOff"));
			// Without the tick the rows are kept and the one folder is meant again.
			await table.setLights!({ several: false }, ctx);
			assert.equal((await plan(table, ctx, "draft")).queue, false);
		});
	});

	it("takes no name that would lead out of its folder or stand for two runs", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			const [ha, oiii, sii] = table.lights!.value.filters;
			const name = (id: string, name: string) => table.setFilter!({ id, name }, ctx);
			for (const dots of ["..", "."]) {
				await name(ha!.id, dots);
				assert.deepEqual(obstacles(await plan(table, ctx, "draft")), [["filterName", dots]]);
			}
			await name(ha!.id, "Ha");
			await name(oiii!.id, "Ha");
			assert.equal((await plan(table, ctx, "draft")).kind, "ready", "the backend counts them");
			await name(sii!.id, "Ha-2");
			assert.deepEqual(obstacles(await plan(table, ctx, "draft")), [["sameId", "Ha-2"]]);
			await name(sii!.id, "S/II ü");
			const planned = await plan(table, ctx, "draft");
			assert.equal((await start(table, ctx, planned)).kind, "started");
			const queue = backend.starts[0]!.body.queue as { filter: string }[];
			assert.deepEqual(
				queue.map(({ filter }) => filter),
				["Ha", "Ha", "S_II"],
				"as the backend would name it",
			);
			assert.equal(table.launches!.value.queue?.items[2]?.filter, "S/II ü");
		});
	});

	it("is read on after its stop, until none of its runs is called running", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			await start(table, ctx, await plan(table, ctx, "draft"));
			const job = backend.jobs.get("job_1")!;
			// The backend ends the job at once, and its run with the worker's next look.
			backend.instead.set("/cancel", (_request, response) => {
				job.state = "cancelled";
				setTimeout(() => backend.endQueue("job_1", "cancelled"), 250);
				response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true }));
			});
			await table.stopQueue!({ job: "job_1" }, ctx);
			await until(table.launches!, ({ queue }) => queue?.items[0]?.state === "cancelled", within("its run", ctx));
		});
	});

	it("keeps its place and its stop when another start is tried, and isn't joined by a second one", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			await start(table, ctx, await plan(table, ctx, "draft"));
			assert.ok(obstacles(await plan(table, ctx, "draft")).some(([code]) => code === "queueRuns"));
			backend.onStart = "refuse";
			assert.equal((await start(table, ctx, await plan(table, ctx, "saved"), true)).kind, "refused");
			assert.equal(table.launches!.value.queue?.queueState, "running");
			assert.equal((await table.stopQueue!({ job: "job_1" }, ctx)).kind, "requested");
			assert.equal(backend.jobs.get("job_1")?.state, "cancelled");
		});
	});

	it("tells why its stop was refused", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			await start(table, ctx, await plan(table, ctx, "draft"));
			backend.instead.set("/cancel", (_request, response) => {
				response.writeHead(403, { "Content-Type": "application/json" });
				response.end(JSON.stringify({ error: true, code: "NO", message: "an invented no" }));
			});
			await table.stopQueue!({ job: "job_1" }, ctx);
			const { queue } = table.launches!.value;
			assert.deepEqual([queue?.stop, queue?.stopWords], ["refused", "an invented no"]);
		});
	});

	/** Has the backend take flats per filter, as its schema says. */
	function takesFlats() {
		const schema = structuredClone(RESUME_SCHEMA) as {
			properties: { calibration: { properties: Record<string, unknown> } };
		};
		schema.properties.calibration.properties.flat_pattern = { type: "string", default: "" };
		schema.properties.calibration.properties.pattern = { type: "string", default: "*.fit;*.fits" };
		backend.schema = schema;
	}
	/** Three filters with flats on. */
	async function flatted(table: Table, ctx: At) {
		await mono(table, ctx);
		await edit(table, ctx, { "calibration.use_flat": "true" });
		backend.folders["/made-up/flats"] = ["Ha", "OIII", "SII"].flatMap((name) => fits(5, `flat_${name}`));
		return table.lights!.value.filters.map(({ id }) => id) as [string, string, string];
	}
	const flat = (from: "config" | "folder" | "master", path = "", pattern = "") => ({ flat: { from, path, pattern } });

	it("asks for flats of each filter, sends each its own, and has each run's config checked", async () => {
		takesFlats();
		await atTable(async (table, ctx) => {
			const [ha, oiii, sii] = await flatted(table, ctx);
			const set = (id: string, more: ReturnType<typeof flat>) => table.setFilter!({ id, ...more }, ctx);
			assert.deepEqual(obstacles(await plan(table, ctx, "draft")), [["flatMissing", "Ha, OIII, SII"]]);
			await set(ha, flat("folder", "/made-up/flats", "flat_ha_*;x"));
			await set(oiii, flat("config", "", "flat_oiii_*"));
			backend.folders["/made-up/masters"] = [{ name: "other.fits", type: "file" }];
			await set(sii, flat("master", "/made-up/masters/sii.fits"));
			assert.deepEqual(obstacles(await plan(table, ctx, "draft")), [
				["flatNoSource", "OIII"],
				["missing", "/made-up/masters/sii.fits"],
			]);
			backend.folders["/made-up/masters"] = [{ name: "sii.fits", type: "file" }];
			await set(oiii, flat("folder", "/made-up/flats", "none_*"));
			assert.deepEqual(obstacles(await plan(table, ctx, "draft")), [["noFlats", "/made-up/flats: none_*"]]);
			await set(oiii, flat("folder", "/made-up/flats", "flat_*"));
			backend.posts.length = 0;
			const planned = await plan(table, ctx, "draft");
			assert.equal(planned.kind, "ready", JSON.stringify(planned.obstacles));
			assert.deepEqual(
				planned.items.map(({ flat }) => flat),
				["/made-up/flats: flat_ha_*;x", "/made-up/flats: flat_*", "/made-up/masters/sii.fits"],
			);
			assert.deepEqual(planned.calibration, [{ kind: "flat", source: "" }], "the config's own is nobody's");
			assert.ok(!hints(planned).some(([code]) => code === "noSource"));
			const checked = backend.posts.map(({ body }) => String(body.yaml));
			assert.equal(checked.length, 3, "one per run, not the shared one");
			assert.match(checked[2]!, /flat_use_master: true/);
			assert.match(checked[2]!, /flat_master: "\/made-up\/masters\/sii.fits"/);
			assert.equal((await start(table, ctx, planned)).kind, "started");
			const { body } = backend.starts[0]!;
			assert.deepEqual(body.queue, [
				{ ...QUEUE[0], flats_dir: "/made-up/flats", flat_pattern: "flat_ha_*;x" },
				{ ...QUEUE[1], flats_dir: "/made-up/flats", flat_pattern: "flat_*" },
				{ ...QUEUE[2], flat_master: "/made-up/masters/sii.fits" },
			]);
			assert.ok(!String(body.config_yaml).includes("sii.fits"), "the backend puts them in");
		});
	});

	it("is planned anew when a flat came or went, and tells filters divided by the same ones", async () => {
		takesFlats();
		await atTable(async (table, ctx) => {
			const all = await flatted(table, ctx);
			for (const id of all) await table.setFilter!({ id, ...flat("folder", "/made-up/flats") }, ctx);
			const planned = await plan(table, ctx, "draft");
			assert.deepEqual(
				hints(planned).filter(([code]) => code === "sameFlats"),
				[
					["sameFlats", "OIII"],
					["sameFlats", "SII"],
				],
			);
			backend.folders["/made-up/flats"]!.pop();
			assert.equal((await start(table, ctx, planned)).kind, "moved");
			await edit(table, ctx, { "calibration.use_flat": "false" });
			const off = await plan(table, ctx, "draft");
			assert.ok(hints(off).some(([code]) => code === "flatsOff"));
			assert.equal((await start(table, ctx, off)).kind, "started");
			assert.deepEqual(
				backend.starts[0]!.body.queue,
				QUEUE,
				"flats that are off aren't sent: they would be refused",
			);
		});
	});

	it("puts a filter's flats into the config when it is computed alone", async () => {
		takesFlats();
		await atTable(async (table, ctx) => {
			const [ha] = await flatted(table, ctx);
			backend.folders["/made-up/ha"] = fits(33, "Ha");
			await table.setFilter!(
				{ id: ha, folder: "/made-up/ha", pattern: "", ...flat("folder", "/made-up/flats", "flat_ha_*") },
				ctx,
			);
			const one = await plan(table, ctx, "draft", ha);
			assert.deepEqual([one.kind, one.queue], ["ready", false], JSON.stringify(one.obstacles));
			assert.deepEqual(one.calibration, [{ kind: "flat", source: "/made-up/flats: flat_ha_*" }]);
			await start(table, ctx, one);
			const yaml = String(backend.starts[0]!.body.config_yaml);
			assert.match(yaml, /flats_dir: "\/made-up\/flats"/);
			assert.match(yaml, /flat_pattern: "flat_ha_\*"/);
		});
	});

	it("doesn't trust a backend from before with flats per filter", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			await edit(table, ctx, { "calibration.use_flat": "true", "calibration.flats_dir": "/made-up/flats" });
			assert.ok(hints(await plan(table, ctx, "draft")).some(([code, what]) => code === "sameFlats" && what === ""));
			const [ha] = table.lights!.value.filters;
			await table.setFilter!({ id: ha!.id, ...flat("folder", "/made-up/flats") }, ctx);
			assert.deepEqual(obstacles(await plan(table, ctx, "draft")), [["flatOldBackend", ""]]);
		});
	});

	it("is told by what the backend refused it for, whatever status that comes with", async () => {
		const REFUSALS = [
			["FLAT_PER_FILTER_REQUIRED", { filters: ["Ha", "SII"] }, "flatMissing", "Ha, SII"],
			["FLAT_SPEC_INVALID", { filter: "Ha" }, "flatRefused", "Ha"],
			["QUEUE_PATTERN_NO_MATCH", { filter: "Ha", pattern: "x_*", input_dir: "/a" }, "noFiles", "/a: x_*"],
			["QUEUE_DUPLICATE_ID", { run_id: "N/Ha" }, "sameId", "N/Ha"],
			["QUEUE_TARGET_EXISTS", { run_id: "N", run_dir: "/runs/N" }, "targetExists", "/runs/N"],
			["RUN_TARGET_EXISTS", { run_id: "N", run_dir: "/runs/N" }, "runExists", "/runs/N"],
			["MULTIPLE_INPUT_DIRS", { input_dirs: ["/a", "/b"] }, "severalInputs", "/a, /b"],
		] as const;
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			for (const status of [400, 422, 500, 409]) {
				for (const [code, details, against, what] of REFUSALS) {
					const planned = await plan(table, ctx, "draft");
					backend.instead.set("/api/runs/start", (_request, response) => {
						response.writeHead(status, { "Content-Type": "application/json" });
						return response.end(JSON.stringify({ error: { code, message: "invented", details } }));
					});
					const went = await start(table, ctx, planned);
					assert.deepEqual([went.kind, went.against], ["refused", { code: against, what }], `${code} ${status}`);
					backend.instead.clear();
				}
			}
			assert.equal((await plan(table, ctx, "draft")).kind, "ready", "nothing is held");
		});
	});

	it("is one run per filter, and the table goes along from one to the next", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			const planned = await plan(table, ctx, "draft");
			assert.deepEqual(
				[planned.kind, planned.queue, planned.items.map(({ files }) => files)],
				["ready", true, [35, 35, 35]],
			);
			assert.equal((await start(table, ctx, planned)).kind, "started");
			const { body } = backend.starts[0]!;
			assert.deepEqual([body.queue, body.input_dir], [QUEUE, undefined]);
			assert.match(String(body.config_yaml), /color_mode: "MONO"/);
			const root = String(body.run_id);
			assert.equal(table.choice!.value.watched?.id, `${root}/Ha`);
			backend.queueAt("job_1", 1);
			await until(table.choice!, ({ watched }) => watched?.id === `${root}/OIII`, within("the second", ctx));
			const { queue: launch } = table.launches!.value;
			assert.deepEqual(
				launch?.items.map(({ filter, state }) => [filter, state]),
				[
					["Ha", "ok"],
					["OIII", "running"],
					["SII", "pending"],
				],
			);
			// Someone looks at another run: the queue doesn't take them away from it.
			await table.watchRun!({ run: refOf(run) }, ctx);
			backend.queueAt("job_1", 2);
			await until(
				table.launches!,
				({ queue: launch }) => launch?.items[2]?.state === "running",
				within("the third", ctx),
			);
			assert.equal(table.choice!.value.watched?.id, run.id);
			backend.endQueue("job_1", "ok");
			await until(table.launches!, ({ queue: launch }) => launch?.queueState === "ok", within("the end", ctx));
		});
	});

	it("tells which run failed in its middle, and that those behind it didn't begin", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			await start(table, ctx, await plan(table, ctx, "draft"));
			backend.queueAt("job_1", 1);
			backend.endQueue("job_1", "error");
			const { queue: launch } = await until(
				table.launches!,
				({ queue: launch }) => launch?.queueState === "error",
				within("the end", ctx),
			);
			assert.deepEqual(
				launch?.items.map(({ state, error }) => [state, error]),
				[
					["ok", ""],
					["error", "an invented failure"],
					["pending", ""],
				],
			);
		});
	});

	it("is stopped as a whole, once", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			await start(table, ctx, await plan(table, ctx, "draft"));
			assert.equal((await table.stopQueue!({ job: "job_0" }, ctx)).kind, "none");
			const stop = () => table.stopQueue!({ job: "job_1" }, ctx);
			await Promise.all([stop(), stop()]);
			const { queue: launch } = await until(
				table.launches!,
				({ queue: launch }) => launch?.queueState === "cancelled",
				within("the end", ctx),
			);
			assert.deepEqual(
				[launch?.stop, launch?.items.map(({ state }) => state)],
				["requested", ["cancelled", "pending", "pending"]],
			);
		});
		assert.equal(backend.posts.filter(({ path }) => path.endsWith("/cancel")).length, 1);
	});

	it("whose answer was lost is found by its first run", async () => {
		backend.onStart = "vanish";
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			assert.equal((await start(table, ctx, await plan(table, ctx, "draft"))).kind, "unclear");
			await until(table.launches!, ({ queue: launch }) => launch?.queueState === "running", within("the job", ctx));
			await until(table.choice!, ({ watched }) => watched?.id.endsWith("/Ha") === true, within("its run", ctx));
		});
	});

	it("is known as lost when the backend was started anew", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			await start(table, ctx, await plan(table, ctx, "draft"));
			backend.jobs.clear();
			await until(table.launches!, ({ queue: launch }) => launch?.queueState === "lost", within("the loss", ctx));
		});
	});

	it("says which filter has no files, and which take the same ones", async () => {
		await atTable(async (table, ctx) => {
			await mono(table, ctx);
			const [ha, oiii, sii] = table.lights!.value.filters;
			await table.setFilter!({ id: sii!.id, pattern: "nothing_*" }, ctx);
			assert.deepEqual(obstacles(await plan(table, ctx, "draft")), [["noFiles", `${LIGHTS}: nothing_*`]]);
			await table.setFilter!({ id: sii!.id, pattern: "sii_*" }, ctx);
			await table.setFilter!({ id: oiii!.id, pattern: ha!.pattern }, ctx);
			assert.ok(hints(await plan(table, ctx, "draft")).some((hint) => hint.join() === "sameFiles,OIII"));
		});
	});
});

describe("a report", () => {
	it("is made of a run that is over, once, and shown when it is there", async () => {
		await atTable(async (table, ctx) => {
			const make = () => table.makeReport!({ run: refOf(run) }, ctx);
			await until(table.monitor!, (monitor) => monitor?.state === "ended", within("the run", ctx));
			assert.deepEqual(
				(await Promise.all([make(), make()])).map(({ kind }) => kind),
				["started", "active"],
			);
			assert.deepEqual(backend.posts.at(-1)?.body, { run_dir: run.dir });
			backend.report("job_1");
			await until(table.launches!, ({ report }) => report?.state === "done", within("the report", ctx));
			await until(table.monitor!, (monitor) => monitor?.report !== null, within("its file", ctx));
		});
		assert.equal(writes().length, 1);
	});

	it("that fails or whose answer is lost is told, and not asked for again by itself", async () => {
		await atTable(async (table, ctx) => {
			await until(table.monitor!, (monitor) => monitor?.state === "ended", within("the run", ctx));
			backend.onStats = "fail";
			await table.makeReport!({ run: refOf(run) }, ctx);
			await until(table.launches!, ({ report }) => report?.state === "failed", within("the failure", ctx));
			backend.onStats = "vanish";
			assert.equal((await table.makeReport!({ run: refOf(run) }, ctx)).kind, "unclear");
			await until(table.launches!, ({ report }) => report?.state === "running", within("its job", ctx));
		});
		assert.equal(writes().length, 2);
	});
});

describe("a deletion", () => {
	/** Looks and deletes what it saw, as a person does. */
	const remove = async (table: Table, ctx: At, typed = run.id, incomplete = "", of = run) => {
		const { token } = await table.lookDelete!({ run: refOf(of) }, ctx);
		return table.deleteRun!({ run: refOf(of), typed, token, incomplete }, ctx);
	};

	it("is of the run whose name was typed, and takes it off the table", async () => {
		await atTable(async (table, ctx) => {
			await table.watchRun!({ run: refOf(run) }, ctx);
			await table.compare!({ run: refOf(run), on: true }, ctx);
			const look = await table.lookDelete!({ run: refOf(run) }, ctx);
			assert.deepEqual(
				[look.kind, look.files, look.bytes],
				["ready", Object.keys(run.files).length, Object.keys(run.files).length * 10],
			);
			for (const typed of ["", `${run.id} `, "old"]) {
				assert.equal((await remove(table, ctx, typed)).kind, "mistyped");
			}
			assert.deepEqual(deletes(), []);
			assert.equal((await remove(table, ctx)).kind, "deleted");
			assert.deepEqual(
				deletes().map(({ body }) => body),
				[{ run_dir: run.dir }],
			);
			assert.deepEqual(table.choice!.value, { watched: null, compared: [] });
			assert.equal((await remove(table, ctx)).kind, "notListed");
		}, "owner");
		assert.equal(deletes().length, 1);
	});

	it("isn't of a run that is computed, reported, written to, or of another folder", async () => {
		await atTable(async (table, ctx) => {
			const kind = async () => (await remove(table, ctx)).kind;
			const elsewhere = { run: { id: run.id, dir: "/made-up/elsewhere" }, typed: run.id, token: "", incomplete: "" };
			assert.equal((await table.deleteRun!(elsewhere, ctx)).kind, "notListed");
			backend.jobs.set("job_1", { type: "stats", state: "running", data: { run_id: run.id, run_dir: run.dir } });
			assert.equal(await kind(), "active");
			backend.jobs.set("job_1", { type: "resume", state: "running", data: { run_id: run.id, run_dir: "/other" } });
			assert.equal(await kind(), "active");
			backend.jobs.clear();
			Object.assign(run, { status: "aborted", modified: new Date().toISOString() });
			await table.askAgain!(ctx);
			await until(table.runs!, (runs) => runs[0]?.modified === run.modified, within("the list", ctx));
			assert.equal(await kind(), "active", "it may be computed where the backend doesn't look");
		}, "owner");
		assert.deepEqual(deletes(), []);
	});

	it("isn't of a run nobody sees computed though its log just grew, and says so", async () => {
		await atTable(async (table, ctx) => {
			for (const [reason, kind] of [
				["log_recent", "recent"],
				["process_unknown_run", "someRun"],
			] as const) {
				Object.assign(run, { status: "running", activity: reason });
				const look = await table.lookDelete!({ run: { id: run.id, dir: run.dir } }, ctx);
				assert.deepEqual([look.kind, look.what], ["active", kind]);
				Object.assign(run, { status: "completed", activity: undefined });
				backend.onDelete = { code: "RUN_ACTIVE", message: "invented words", details: { reason } };
				assert.equal((await remove(table, ctx)).kind, kind);
				assert.equal(table.launches!.value.deletion?.state, "refused");
			}
		}, "owner");
		assert.equal(backend.runs.length, 1);
	});

	it("is of one that just broke off, once the backend knows that nothing works in its folder", async () => {
		Object.assign(run, { status: "aborted", modified: new Date().toISOString(), result: false });
		await atTable(async (table, ctx) => {
			backend.jobs.set("job_1", { type: "resume", state: "running", data: { run_id: run.id, run_dir: run.dir } });
			assert.equal((await remove(table, ctx)).kind, "active", "a job works on it");
			backend.jobs.clear();
			assert.equal((await remove(table, ctx)).kind, "deleted");
		}, "owner");
		assert.equal(deletes().length, 1);
	});

	it("waits for the live editor's session, a tool, and an order of one without an answer", async () => {
		await atTable(async (table, ctx) => {
			await until(table.monitor!, (monitor) => monitor?.picture != null, within("the picture", ctx));
			await until(table.protocol!, (protocol) => protocol !== null, within("the log", ctx));
			await table.editorOrder!({ order: { kind: "open", sure: true } }, ctx);
			await until(table.editor!, ({ phase }) => phase === "open", within("the editor", ctx));
			const held = await remove(table, ctx);
			assert.deepEqual([held.kind, held.words], ["inUse", `${run.dir}/outputs/live_edit.fits`]);
			await table.editorOrder!({ order: { kind: "close" } }, ctx);
			const data = { output_rgb: `${run.dir}/outputs/x.fits` };
			backend.jobs.set("job_1", { type: "pcc_run", state: "running", data });
			assert.equal((await remove(table, ctx)).kind, "inUse");
			backend.jobs.clear();
			const what = holdOfFiles(backend.address, `${run.dir}/outputs/y`);
			const holds = <T>(act: (keeper: ReturnType<typeof keeperOf>, ctx: At) => Promise<T>) =>
				k.host.root(async (inner) => act(keeperOf(await inner.get(Holds, {})), inner), context);
			await holds((keeper, inner) => keeper.mark(what, inner, { address: backend.address }));
			assert.equal((await remove(table, ctx)).kind, "inUse");
			await holds((keeper, inner) => keeper.close(what, inner));
			assert.deepEqual(deletes(), []);
			assert.equal((await remove(table, ctx)).kind, "deleted");
		}, "owner");
	});

	it("tells each refusal of the backend", async () => {
		const REFUSALS = [
			["RUN_ACTIVE", "active"],
			["RAW_SOURCE_INSIDE_RUN", "rawInside"],
			["RUN_IDENTITY_CONFLICT", "identity"],
			["RUN_ID_ALIAS_CONFLICT", "otherFolder"],
			["LEARNING_SNAPSHOT_FAILED", "snapshot", 503],
			["PATH_NOT_ALLOWED", "refused", 403],
		] as const;
		await atTable(async (table, ctx) => {
			for (const [code, kind, status = 409] of REFUSALS) {
				backend.onDelete = { code, status, message: "invented words" };
				const went = await remove(table, ctx);
				assert.deepEqual([went.kind, went.words], [kind, "invented words"]);
				assert.equal(table.launches!.value.deletion?.state, "refused");
			}
		}, "owner");
		assert.equal(backend.runs.length, 1);
	});

	it("names both folders where the run's id is that of two", async () => {
		const details = { run_dirs: ["/made-up/night-1", "/made-up/else/night-1"] };
		backend.onDelete = { code: "RUN_ID_AMBIGUOUS", message: "invented words", details };
		await atTable(async (table, ctx) => {
			const went = await remove(table, ctx);
			assert.deepEqual([went.kind, went.words], ["twoFolders", details.run_dirs.join(", ")]);
			assert.equal(table.launches!.value.deletion?.state, "refused");
			assert.equal(deletes()[0]?.body.run_dir, run.dir, "asked by its folder");
		}, "owner");
	});

	it("isn't in doubt where the run's folder is a link, and names what it leads to", async () => {
		const details = { run_dir: run.dir, target: "/made-up/disk/night-1" };
		backend.onDelete = { code: "RUN_DIR_IS_LINK", message: "invented words", details };
		await atTable(async (table, ctx) => {
			const went = await remove(table, ctx);
			assert.deepEqual([went.kind, went.words], ["linked", details.target]);
			assert.equal(table.launches!.value.deletion?.state, "refused");
		}, "owner");
		assert.equal(backend.runs.length, 1);
	});

	it("isn't in doubt where a drive is mounted in the run's folder, and names it", async () => {
		backend.onDelete = {
			code: "MOUNT_INSIDE_RUN",
			message: "invented words",
			details: { mount_points: ["/made-up/night-1/disk", "/made-up/night-1/more"] },
		};
		await atTable(async (table, ctx) => {
			const went = await remove(table, ctx);
			assert.deepEqual([went.kind, went.words], ["mounted", "/made-up/night-1/disk, /made-up/night-1/more"]);
			assert.equal(table.launches!.value.deletion?.state, "refused");
		}, "owner");
	});

	it("is told as done in part when a drive was mounted there while the files went", async () => {
		const refusal = (message: string) => ({
			...{ code: "MOUNT_INSIDE_RUN", message },
			details: { mount_points: ["/made-up/night-1/disk"] },
		});
		await atTable(async (table, ctx) => {
			const state = () => table.launches!.value.deletion?.state;
			backend.onDelete = refusal("Deleting was broken off: invented");
			assert.deepEqual([(await remove(table, ctx)).kind, state()], ["mountedLate", "partial"], "by its words");
			backend.instead.set("/delete", (_request, response) => {
				run.files = {};
				response.writeHead(409, { "Content-Type": "application/json" });
				return response.end(JSON.stringify({ error: refusal("other words") }));
			});
			const went = await remove(table, ctx);
			assert.deepEqual([went.kind, went.words], ["mountedLate", "/made-up/night-1/disk"], "by what is left");
			assert.equal(state(), "partial");
		}, "owner");
	});

	it("of a run that can't be archived whole needs a second word, for just what is missing", async () => {
		const missing = (path: string) => ({
			code: "LEARNING_SNAPSHOT_INCOMPLETE",
			message: "invented words",
			details: { capture_issues: [{ path, reason: "size_limit" }] },
		});
		backend.onDelete = missing("config.yaml");
		await atTable(async (table, ctx) => {
			assert.equal((await remove(table, ctx, run.id, "guessed")).kind, "moved");
			assert.deepEqual(deletes(), []);
			const went = await remove(table, ctx);
			assert.deepEqual([went.kind, went.issues], ["incomplete", [{ path: "config.yaml", reason: "size_limit" }]]);
			assert.equal(deletes()[0]?.body.allow_incomplete_snapshot, undefined, "never by itself");
			assert.equal((await remove(table, ctx, "wrong", went.token)).kind, "mistyped");
			assert.equal((await remove(table, ctx, run.id, went.token)).kind, "deleted");
			// First once more without it: what is missing now has to be what was agreed to.
			assert.deepEqual(
				deletes().map(({ body }) => body.allow_incomplete_snapshot),
				[undefined, undefined, true],
			);
		}, "owner");
	});

	it("doesn't take a word for other gaps in the archive than those shown", async () => {
		const missing = (path: string) => ({
			code: "LEARNING_SNAPSHOT_INCOMPLETE",
			message: "invented words",
			details: { capture_issues: [{ path, reason: "size_limit" }] },
		});
		backend.onDelete = missing("config.yaml");
		await atTable(async (table, ctx) => {
			const { token } = await remove(table, ctx);
			backend.onDelete = missing("logs/run_events.jsonl");
			const went = await remove(table, ctx, run.id, token);
			assert.deepEqual([went.kind, went.issues[0]?.path], ["incomplete", "logs/run_events.jsonl"]);
			assert.ok(deletes().every(({ body }) => body.allow_incomplete_snapshot === undefined));
		}, "owner");
	});

	it("goes to the backend it was looked at, or nowhere", async () => {
		const other = await FakeBackend.start({ ...run });
		try {
			await atTable(async (table, ctx) => {
				const { token } = await table.lookDelete!({ run: refOf(run) }, ctx);
				backend.hold = async (path) => {
					if (!path.endsWith("/artifacts")) return;
					backend.hold = () => undefined;
					await table.setAddress!({ address: other.address }, ctx);
				};
				const wanted = { run: refOf(run), typed: run.id, token, incomplete: "" };
				assert.equal((await table.deleteRun!(wanted, ctx)).kind, "moved");
				// Nor is what was seen at one backend good for the other.
				assert.equal((await table.deleteRun!(wanted, ctx)).kind, "moved");
			}, "owner");
			assert.deepEqual([backend.deletes, other.deletes], [[], []]);
		} finally {
			await other.down();
		}
	});

	it("is of just what was shown: one more file, and nothing is deleted", async () => {
		await atTable(async (table, ctx) => {
			const { token, dir, files, input } = await table.lookDelete!({ run: refOf(run) }, ctx);
			assert.deepEqual([dir, files, input], [run.dir, Object.keys(run.files).length, LIGHTS]);
			run.files["outputs/later.fits"] = "fits";
			const wanted = { run: refOf(run), typed: run.id, token, incomplete: "" };
			assert.equal((await table.deleteRun!(wanted, ctx)).kind, "moved");
			assert.equal((await table.deleteRun!({ ...wanted, token: "" }, ctx)).kind, "moved");
		}, "owner");
		assert.deepEqual(deletes(), []);
	});

	it("waits for the process of a run just stopped, where the backend calls its job over at once", async () => {
		const data = { run_id: run.id, run_dir: run.dir };
		const job = { type: "run", state: "cancelled", ended_at: new Date().toISOString(), exit_code: null, data };
		backend.jobs.set("job_stopped", job);
		await atTable(async (table, ctx) => {
			assert.equal((await remove(table, ctx)).kind, "active");
			assert.deepEqual((await plan(table, ctx)).others, [run.id]);
			backend.jobs.set("job_stopped", { ...job, exit_code: -15 });
			assert.equal((await remove(table, ctx)).kind, "deleted");
		}, "owner");
	});

	it("is of the files by their names and sizes, also those the backend's own list leaves out", async () => {
		run.hidden = ["outputs/mine.xisf", "cache/normalized_frames/0.raw"];
		run.files["outputs/a.fits"] = "fits";
		await atTable(async (table, ctx) => {
			const change = async (act: () => void) => {
				const { token } = await table.lookDelete!({ run: refOf(run) }, ctx);
				act();
				const wanted = { run: refOf(run), typed: run.id, token, incomplete: "" };
				return (await table.deleteRun!(wanted, ctx)).kind;
			};
			// One of the same size in another's place.
			const swap = () => {
				delete run.files["outputs/a.fits"];
				run.files["outputs/my_own_work.fits"] = "fits";
			};
			assert.equal(await change(swap), "moved");
			const [first, second] = Object.keys(run.files);
			const resize = () => {
				run.sizes = { [first!]: 9, [second!]: 11 };
			};
			assert.equal(await change(resize), "moved", "the same sum");
			assert.equal(await change(() => run.hidden!.push("notes.tif")), "moved");
			assert.deepEqual(deletes(), []);
			const look = await table.lookDelete!({ run: refOf(run) }, ctx);
			assert.deepEqual(look.foreign, ["notes.tif", "outputs/mine.xisf", "outputs/my_own_work.fits"]);
			assert.deepEqual([look.unsized, look.files], [3, Object.keys(run.files).length + 3]);
		}, "owner");
	});

	it("tells what of the folder nobody saw, and links by where they lead", async () => {
		run.hidden = ["closed/a.tif", "outputs/link"];
		backend.unreadable.add(`${run.dir}/closed`);
		backend.links.set(`${run.dir}/outputs/link`, "/made-up/lights");
		await atTable(async (table, ctx) => {
			const look = await table.lookDelete!({ run: refOf(run) }, ctx);
			assert.deepEqual([look.kind, look.unseen], ["ready", ["closed"]]);
			assert.deepEqual(look.foreign, ["outputs/link -> /made-up/lights"]);
			backend.unreadable.clear();
			const wanted = { run: refOf(run), typed: run.id, token: look.token, incomplete: "" };
			assert.equal((await table.deleteRun!(wanted, ctx)).kind, "moved", "it can be read by now");
		}, "owner");
	});

	it("says that the lights stay only where that was seen", async () => {
		const over = (id: string, input: string, config = CONFIG) => {
			const made = { ...finishedRun(id, { input }), config };
			backend.runs.push(made);
			return made;
		};
		backend.links.set("/closed/link", "/made-up/held/raw");
		backend.links.set("/closed/away", "/elsewhere/raw");
		backend.missing.add("/made-up/gone");
		const win = { ...over("win", "C:\\runs\\win\\raw"), dir: "C:/runs/win" };
		backend.runs.splice(backend.runs.length - 1, 1, win);
		const cases = [
			[over("held", "/closed/link"), "lightsInside", false, []],
			[over("relative", "runs/relative/raw"), "lightsInside", false, []],
			[over("upper", "/Made-Up/UPPER/raw"), "lightsInside", false, []],
			[win, "lightsInside", false, []],
			[over("other", "/closed/away"), "ready", true, []],
			[over("bare", "nights/raw"), "ready", false, ["nights/raw"]],
			[over("lost", "/made-up/gone"), "ready", false, ["/made-up/gone"]],
			[over("dark", LIGHTS, "calibration:\n  darks_dir: darks\n"), "ready", true, ["darks"]],
		] as const;
		await atTable(async (table, ctx) => {
			for (const [of, kind, stays, unsure] of cases) {
				const look = await table.lookDelete!({ run: refOf(of) }, ctx);
				assert.deepEqual([look.kind, look.stays, look.unsure], [kind, stays, unsure], of.id);
			}
			backend.tellsTarget = false;
			const blind = await table.lookDelete!({ run: refOf(cases[4][0]) }, ctx);
			assert.deepEqual([blind.stays, blind.unsure], [false, ["/closed/away"]]);
		}, "owner");
	});

	it("isn't called done while only its drive is away", async () => {
		backend.onDelete = "lose";
		await atTable(async (table, ctx) => {
			assert.equal((await remove(table, ctx)).kind, "unclear");
			// An empty mount point where the runs were.
			backend.missing.add(run.dir);
			const [runs, folders] = [backend.runs, backend.folders];
			backend.runs = [];
			backend.folders = { "/made-up": [] };
			await longAgo(run.dir);
			await until(table.launches!, ({ deletion }) => deletion?.state === "away", within("away", ctx));
			// Back again, with all that was in it: nothing was deleted.
			backend.missing.clear();
			Object.assign(backend, { runs, folders });
			assert.equal((await remove(table, ctx)).kind, "unclear", "it is still held");
			assert.equal(deletes().length, 1);
		}, "owner");
	});

	it("is done once the backend noted it, or once only its folder is gone from among the others", async () => {
		for (const isNoted of [true, false]) {
			const one = { ...finishedRun(`one-${isNoted}`), dir: `/made-up/one-${isNoted}` };
			backend.runs.push(one);
			await atTable(async (table, ctx) => {
				backend.instead.set("/delete", (_request, response) => {
					response.destroy();
					backend.remove(one.dir);
					if (!isNoted) return;
					backend.noteDeleted(one);
					// Nothing beside it could tell.
					backend.missing.add("/made-up");
				});
				assert.equal((await remove(table, ctx, one.id, "", one)).kind, "deleted", String(isNoted));
				backend.missing.clear();
			}, "owner");
		}
	});

	it("isn't taken for done by the note of an earlier one of the same name", async () => {
		backend.noteDeleted(run);
		backend.onDelete = "lose";
		await atTable(async (table, ctx) => {
			assert.equal((await remove(table, ctx)).kind, "unclear");
			// Its drive goes away with all beside it.
			backend.missing.add("/made-up");
			await longAgo(run.dir);
			await until(table.launches!, ({ deletion }) => deletion?.state === "away", within("away", ctx));
		}, "owner");
	});

	it("goes on for all anyone knows when a proxy gave up waiting", async () => {
		await atTable(async (table, ctx) => {
			backend.instead.set("/delete", (_request, response) => {
				response.writeHead(504, { "Content-Type": "text/html" }).end("<h1>Gateway Time-out</h1>");
				setTimeout(() => backend.remove(run.dir), 500);
			});
			assert.equal((await remove(table, ctx)).kind, "unclear");
			await until(table.launches!, ({ deletion }) => deletion?.state === "deleted", within("the end", ctx));
		}, "owner");
	});

	it("isn't of a folder that holds another run, the folder for runs, or lights", async () => {
		const parent = { ...finishedRun("parent"), dir: "/made-up/parent" };
		const inner = { ...finishedRun("inner"), dir: "/made-up/parent/inner" };
		const root = { ...finishedRun("root"), dir: "/made-up" };
		const nested = { ...finishedRun("nested"), dir: "/made-up/nested" };
		nested.files["old/logs/run_events.jsonl"] = "";
		const lights = {
			...finishedRun("lights", { input: "/made-up/lights-run/raw" }),
			id: "lights",
			dir: "/made-up/lights-run",
		};
		const linked = { ...finishedRun("linked", { input: "/link" }), dir: "/made-up/linked" };
		const dark = {
			...finishedRun("dark"),
			dir: "/made-up/dark-run",
			config: "calibration:\n  darks_dir: /made-up/dark-run/d\n",
		};
		backend.links.set("/link", "/made-up/linked/raw");
		for (const one of [parent, inner, root, nested, lights, linked, dark]) backend.runs.push(one);
		await atTable(async (table, ctx) => {
			for (const [of, kind, what] of [
				[parent, "holdsRuns", "inner"],
				[root, "runsRoot", "/made-up"],
				[nested, "holdsRuns", "old/logs/run_events.jsonl"],
				[lights, "lightsInside", "/made-up/lights-run/raw"],
				[linked, "lightsInside", "/link"],
				[dark, "lightsInside", "/made-up/dark-run/d"],
			] as const) {
				const look = await table.lookDelete!({ run: refOf(of) }, ctx);
				assert.deepEqual([look.kind, look.what, look.token], [kind, what, ""], of.id);
				assert.equal((await remove(table, ctx, of.id, "", of)).kind, kind);
			}
		}, "owner");
		assert.deepEqual(deletes(), []);
	});

	it("is told as what it is when it breaks off half-way: gone from the list, its folder still there", async () => {
		await atTable(async (table, ctx) => {
			backend.instead.set("/delete", (_request, response) => {
				backend.runs = [];
				backend.folders[run.dir] = [{ name: "outputs", type: "dir" }];
				response.writeHead(404, { "Content-Type": "application/json" });
				response.end(JSON.stringify(nested("NOT_FOUND", "cannot remove all: Permission denied")));
			});
			const went = await remove(table, ctx);
			assert.deepEqual([went.kind, went.words], ["partial", "outputs"]);
			assert.equal(table.launches!.value.deletion?.state, "partial");
			assert.notDeepEqual(table.choice!.value, undefined);
		}, "owner");
	});

	it("isn't told as not carried out when it broke off after files the backend doesn't list", async () => {
		await atTable(async (table, ctx) => {
			backend.onDelete = { code: "NOT_FOUND", message: "cannot remove all: Permission denied", status: 404 };
			assert.equal((await remove(table, ctx)).kind, "partial");
			assert.equal(table.launches!.value.deletion?.state, "partial");
		}, "owner");
	});

	it("isn't sent again while nobody knows what became of it, by nobody at this Pi", async () => {
		backend.onDelete = "lose";
		const second = await k.thingIn(k.pi);
		await atTable(async (table, ctx) => {
			assert.equal((await remove(table, ctx)).kind, "unclear");
			assert.equal((await remove(table, ctx)).kind, "unclear");
			await k.holding(await personAt("Ben", "owner"), k.pi, second, async (other, otherCtx) => {
				await ready(other, otherCtx);
				assert.equal((await remove(other, otherCtx)).kind, "unclear");
			});
		}, "owner");
		assert.equal(deletes().length, 1);
	});

	it("that was lost is looked for at its own backend, whatever the table is set to since", async () => {
		backend.onDelete = "lose";
		const other = await FakeBackend.start(finishedRun("elsewhere"));
		try {
			await atTable(async (table, ctx) => {
				assert.equal((await remove(table, ctx)).kind, "unclear");
				await table.setAddress!({ address: other.address }, ctx);
				await until(table.launches!, ({ deletion }) => deletion === null, within("the other's", ctx));
				await new Promise((done) => setTimeout(done, 4000));
				await table.setAddress!({ address: backend.address }, ctx);
				await until(table.launches!, ({ deletion }) => deletion !== null, within("its own", ctx));
				assert.equal(table.launches!.value.deletion?.state, "unclear");
			}, "owner");
		} finally {
			await other.down();
		}
	});

	it("whose answer was lost is done once its folder is gone, and not before", async () => {
		await atTable(async (table, ctx) => {
			backend.instead.set("/delete", (_request, response) => {
				response.destroy();
				setTimeout(() => backend.remove(run.dir), 500);
			});
			assert.equal((await remove(table, ctx)).kind, "unclear");
			await until(table.launches!, ({ deletion }) => deletion?.state === "deleted", within("the end", ctx));
		}, "owner");
	});
});

/** Looks where `path` leads and allows that, as a person does. */
const grant = async (table: Table, ctx: At, path: string) => {
	const { path: target } = await table.lookGrant!({ path }, ctx);
	return table.grantFolder!({ path, target }, ctx);
};
describe("a folder", () => {
	it("isn't one of the system's or everyone's, however it is written", async () => {
		await atTable(async (table, ctx) => {
			const kind = async (path: string) => (await grant(table, ctx, path)).kind;
			for (const path of ["/home/..", "/home/someone/../..", "/data/./x"])
				assert.equal(await kind(path), "dots", path);
			for (const path of ["/etc", "/proc/1", "//usr//lib/", "/HOME", "/run/user", "C:\\Windows\\x", "c:/users"]) {
				assert.equal(await kind(path), "system", path);
			}
			for (const path of ["/mnt", "/media/", "/Volumes"]) assert.equal(await kind(path), "system", path);
			for (const path of ["/data/a\n/etc", "/data/\u0007", "/data/\u007f"])
				assert.equal(await kind(path), "control");
			assert.deepEqual(writes(), []);
		}, "owner");
	});

	it("is shown as where it leads before it is allowed, and just that is sent", async () => {
		await atTable(async (table, ctx) => {
			for (const target of ["/", "/etc", "/home"]) {
				backend.links.set("/data/link", target);
				const { kind, path } = await table.lookGrant!({ path: "/data/link" }, ctx);
				assert.deepEqual([kind, path], ["leads", target]);
				assert.equal((await grant(table, ctx, "/data/link")).kind, "leads");
			}
			backend.links.set("/data/link", "/nights/real");
			const look = await table.lookGrant!({ path: "/data//link/" }, ctx);
			assert.deepEqual([look.kind, look.path, look.linked, look.known], ["ready", "/nights/real", true, true]);
			assert.deepEqual(writes(), []);
			// It leads elsewhere by the time it is confirmed.
			backend.links.set("/data/link", "/nights/other");
			const go = () => table.grantFolder!({ path: "/data/link", target: look.path }, ctx);
			assert.deepEqual([(await go()).kind, writes()], ["moved", []]);
			backend.links.set("/data/link", "/nights/real");
			assert.equal((await go()).kind, "granted");
			assert.deepEqual(
				writes().map(({ body }) => body),
				[{ path: "/nights/real" }],
			);
			// Asked only of folders that aren't allowed, and by an id the backend never keeps.
			const asks = backend.asked.filter((one) => one.includes("/logs") && one.includes("link"));
			assert.ok(
				asks.length > 0 &&
					asks.every((one) =>
						Buffer.from(/b64_([\w-]+)/.exec(one)![1]!, "base64url")
							.toString()
							.startsWith("/"),
					),
			);
		}, "owner");
	});

	it("is told as not known to lead anywhere by a backend that doesn't say", async () => {
		backend.tellsTarget = false;
		await atTable(async (table, ctx) => {
			const look = await table.lookGrant!({ path: "/nights//x" }, ctx);
			assert.deepEqual([look.kind, look.path, look.known], ["ready", "/nights/x", false]);
			backend.links.set("/nights/x", "/nights/real");
			backend.onGrant = "vanish";
			// The answer is lost: the folder allowed in fact is told, not the one typed.
			assert.deepEqual(await grant(table, ctx, "/nights/x"), { kind: "linked", path: "/nights/real", words: "" });
		}, "owner");
	});

	it("is allowed once, and told as what it is otherwise", async () => {
		await atTable(async (table, ctx) => {
			const kind = async (path: string) => (await grant(table, ctx, path)).kind;
			const kinds: string[] = [];
			for (const path of ["lights", "/", "//", "C:\\", "/..", LIGHTS]) kinds.push(await kind(path));
			assert.deepEqual(kinds, ["relative", "whole", "whole", "whole", "dots", "already"]);
			backend.unreadable.add("/made-up/closed");
			assert.equal(await kind("/made-up/closed"), "refused", "allowed, but the system keeps it closed");
			assert.deepEqual(writes(), []);
			assert.equal(await kind("/nights/übung 1"), "granted");
			assert.deepEqual(writes().at(-1)?.body, { path: "/nights/übung 1" });
			assert.equal(await kind("/nights/übung 1"), "already");
			backend.instead.set("/api/fs/grant-root", (_request, response) => {
				response.writeHead(400, { "Content-Type": "application/json" });
				return response.end(JSON.stringify({ error: { code: "PATH_INVALID", message: "invented" } }));
			});
			assert.equal((await grant(table, ctx, "/nights")).kind, "control", "as the backend has it");
			backend.instead.clear();
			backend.onGrant = "slide";
			assert.deepEqual(await grant(table, ctx, "/nights/4"), {
				kind: "linked",
				path: "/nights/4/elsewhere",
				words: "",
			});
			backend.onGrant = "vanish";
			assert.equal(await kind("/nights/2"), "granted", "it is there, whatever became of the answer");
			backend.onGrant = "lose";
			assert.equal(await kind("/nights/3"), "unclear");
			backend.onGrant = "grant";
			backend.links.set("/nights/all", "/nights/drives");
			backend.tooWide = ["/nights/drives"];
			const { path, kind: wide } = await grant(table, ctx, "/nights/all");
			assert.deepEqual([wide, path], ["tooWide", "/nights/drives"], "and names where it leads");
			backend.missing.add("/gone");
			assert.equal(await kind("/gone"), "missing");
		}, "owner");
	});
});

describe("what was sent when everyone leaves the table", () => {
	/** Sends by `send`, leaves once the backend has it, comes back later than a table without anyone stays. */
	async function leaving(
		path: string,
		send: (table: Table, ctx: At) => Promise<() => Promise<unknown>>,
		back: (table: Table, ctx: At, answer: () => void) => Promise<void>,
	) {
		let answer = () => {};
		const id = await atTable(async (table, ctx) => {
			const go = await send(table, ctx);
			const held = new Promise<void>((done) => {
				answer = done;
			});
			backend.hold = (one) => (one.endsWith(path) ? held : undefined);
			void go().catch(() => {});
			while (!backend.asked.some((one) => one.startsWith("POST") && one.includes(path)))
				await new Promise((done) => setTimeout(done, 20));
		}, "owner");
		await new Promise((done) => setTimeout(done, 11_500));
		await k.holding(await personAt("Ben", "owner"), k.pi, id, (table, ctx) => back(table, ctx, answer));
	}

	it("a start is noted, and the table opens and others plan meanwhile", async () => {
		await leaving(
			"/start",
			async (table, ctx) => {
				const planned = await plan(table, ctx);
				return () => start(table, ctx, planned);
			},
			async (table, ctx, answer) => {
				await until(table.launches!, ({ launch }) => launch?.state === "sending", within("it is on its way", ctx));
				await ready(table, ctx);
				const { obstacles, kind } = await plan(table, ctx);
				assert.deepEqual([kind, obstacles.map(({ code }) => code)], ["blocked", ["unclear"]]);
				// Nor does it wait for the first one's answer.
				const went = table.startRun!({ config: "saved", filter: "", token: "x", besideRun: true }, ctx);
				assert.equal((await went).kind, "blocked");
				answer();
				await until(table.launches!, ({ launch }) => launch?.state === "started", within("the answer", ctx));
			},
		);
		assert.equal(backend.starts.length, 1);
	});

	it("a deletion is noted", async () => {
		await leaving(
			"/delete",
			async (table, ctx) => {
				const { token } = await table.lookDelete!({ run: refOf(run) }, ctx);
				return () => table.deleteRun!({ run: refOf(run), typed: run.id, token, incomplete: "" }, ctx);
			},
			async (table, ctx, answer) => {
				await until(table.launches!, ({ deletion }) => deletion?.state === "sending", within("on its way", ctx));
				answer();
				await until(table.launches!, ({ deletion }) => deletion?.state === "deleted", within("the answer", ctx));
			},
		);
		assert.equal(deletes().length, 1);
	});

	it("a queue's stop is noted", async () => {
		await leaving(
			"/cancel",
			async (table, ctx) => {
				await mono(table, ctx);
				await start(table, ctx, await plan(table, ctx, "draft"));
				return () => table.stopQueue!({ job: "job_1" }, ctx);
			},
			async (table, ctx, answer) => {
				await until(table.launches!, ({ queue }) => queue?.stop === "sending", within("on its way", ctx));
				answer();
				await until(table.launches!, ({ queue }) => queue?.stop === "requested", within("the answer", ctx));
			},
		);
	});
});

describe("what holds a start back", () => {
	it("is the same backend under another name", () => {
		const names = ["http://localhost:8080", "http://127.0.0.1:8080", "http://[::1]:8080"];
		assert.equal(new Set(names.map(backendOf)).size, 1);
		assert.notEqual(backendOf("http://localhost:8080"), backendOf("http://localhost:8081"));
		assert.notEqual(backendOf("http://localhost:8080"), backendOf("http://192.0.2.1:8080"));
	});
});

describe("who may", () => {
	it("start, queue and report: an Admin of the Pi; delete and allow folders: an owner", async () => {
		const asks = (table: Table, ctx: At) => ({
			plan: () => plan(table, ctx),
			start: () => table.startRun!({ config: "saved", filter: "", token: "x", besideRun: true }, ctx),
			stop: () => table.stopQueue!({ job: "x" }, ctx),
			report: () => table.makeReport!({ run: refOf(run) }, ctx),
			look: () => table.lookDelete!({ run: refOf(run) }, ctx),
			remove: () => table.deleteRun!({ run: refOf(run), typed: run.id, token: "x", incomplete: "" }, ctx),
			grant: () => table.grantFolder!({ path: "/nights", target: "/nights" }, ctx),
		});
		await atTable(async (table, ctx) => {
			const { plan, start, stop, report, look, remove, grant } = asks(table, ctx);
			for (const ask of [plan, start, stop, report]) await refused(ask(), "forbidden", "onlyPiAdmin");
			for (const ask of [look, remove, grant]) await refused(ask(), "forbidden", "onlyOwnerRuns");
		}, "editor");
		const table = await k.thingIn(k.pi);
		await k.holding(await personAt("Ben"), k.pi, table, async (ref, ctx) => {
			const { look, remove, grant } = asks(ref, ctx);
			for (const ask of [look, remove, grant]) await refused(ask(), "forbidden", "onlyOwnerRuns");
		});
		assert.deepEqual(backend.posts, []);
	});

	it("are people alone: an agent is refused, whatever its place", async () => {
		const session = "01a00000-0000-7000-8000-000000000001" as SessionId;
		const workspace = await k.workspace(session);
		await k.role(k.pi, k.pi, { kind: "agent", session }, "admin");
		const id = await k.thingIn(workspace);
		await k.holding({ kind: "worker", session }, workspace, id, async (table, ctx) => {
			const it = { run: refOf(run) };
			for (const ask of [
				() => plan(table, ctx),
				() => table.startRun!({ config: "saved", filter: "", token: "x", besideRun: true }, ctx),
				() => table.stopQueue!({ job: "x" }, ctx),
				() => table.makeReport!(it, ctx),
				() => table.lookDelete!(it, ctx),
				() => table.deleteRun!({ ...it, typed: run.id, token: "x", incomplete: "" }, ctx),
				() => table.lookGrant!({ path: "/nights" }, ctx),
				() => table.grantFolder!({ path: "/nights", target: "/nights" }, ctx),
			]) {
				await assert.rejects(ask, (error: { code?: string }) => error.code === "forbidden");
			}
		});
		assert.deepEqual(backend.posts, []);
	});

	it("is asked again right before it is sent: the right may have gone while the plan was made anew", async () => {
		const table = await k.thingIn(k.pi);
		const ann = await personAt("Ann");
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await ready(ref, ctx);
			await ref.setLights!({ input: LIGHTS }, ctx);
			const planned = await plan(ref, ctx);
			backend.hold = async (path) => {
				if (!path.endsWith("/validate")) return;
				backend.hold = () => undefined;
				await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "editor");
			};
			await assert.rejects(start(ref, ctx, planned));
		});
		assert.deepEqual(backend.starts, []);
	});
});

it("writes nothing by being opened, planned, looked at, reconnected or restarted", async () => {
	const id = await atTable(async (table, ctx) => {
		await edit(table, ctx, { "pcc.k_max": "2.5" });
		for (const config of ["draft", "saved"] as const) await plan(table, ctx, config);
		await table.lookDelete!({ run: refOf(run) }, ctx);
		await mono(table, ctx);
		await plan(table, ctx, "draft");
		await backend.down();
		await until(table.connection!, ({ state }) => state === "offline", within("away", ctx));
		await backend.up();
		await table.askAgain!(ctx);
		await until(table.connection!, ({ state }) => state === "online", within("back", ctx));
	}, "owner");
	await k.reload();
	await k.holding(await personAt("Ben"), k.pi, id, async (table, ctx) => {
		await ready(table, ctx);
		await plan(table, ctx, "draft");
	});
	assert.ok(backend.posts.length > 0 && backend.posts.every(({ path }) => path === "/api/config/validate"));
	assert.deepEqual(writes(), []);
});
