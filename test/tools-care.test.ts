// Where the tools have to be careful: which picture is saved, whose job is one's own, what is let go, that an answer isn't
// lost with the page, and which files are never a target.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	obj,
	type PiRoamPrincipal,
	type Reference,
	str,
	until,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, type PagePerson, within } from "@earendil-works/pi-roam/v1/testing";
import { type TableId, TableKind } from "../contract.ts";
import { messages } from "../messages.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { Holds, keeperOf, LOST_MS } from "../shell/orders.ts";
import { type Order, orderOf, resultJob, type ToolJob, type ToolPlan } from "../tools/model.ts";
import { cleaned } from "../tools/paths.ts";
import { holdOfFiles } from "../writers.ts";
import { FakeBackend, type FakeRun, finishedRun } from "./fake-backend.ts";
import { TOOLS_SCHEMA } from "./fake-config.ts";
import { isOrder } from "./fake-tools.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Table = Reference<typeof TableKind.contract>;
type At = Ctx<PiRoamPrincipal>;

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
let nth = 0;
const folder = () => `/made-up/care-${nth}`;
const picture = (name: string) => `${folder()}/${name}.fits`;
async function backendOfOwn(): Promise<FakeBackend> {
	const one = await FakeBackend.start(run);
	one.schema = TOOLS_SCHEMA;
	one.tools.astap = { program: "/made-up/astap/astap_cli", dataDir: "/made-up/astap", catalogs: ["d50"] };
	for (const name of ["a", "b"]) one.tools.disk.add(picture(name));
	return one;
}
beforeEach(async () => {
	nth += 1;
	run = finishedRun("night-1", { input: `${folder()}/lights` });
	backend = await backendOfOwn();
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

const orders = (at = backend) => at.posts.filter(({ path }) => isOrder(path));
let ann: PagePerson | undefined;
async function atTable(work: (table: Table, ctx: At) => Promise<void>, made?: TableId): Promise<TableId> {
	const table = made ?? (await k.thingIn(k.pi));
	if (made === undefined) {
		ann = await k.person("Ann");
		await k.things.setOwner({ person: ann.person, owner: true }, context);
	}
	await k.holding(ann!, k.pi, table, async (ref, ctx) => {
		await until(ref.connection!, ({ state }) => state === "online", within("the backend", ctx));
		await until(ref.config!, ({ state }) => state === "ready", within("the config", ctx));
		await until(ref.monitor!, (monitor) => monitor !== null, within("the run", ctx));
		await until(ref.address!, (address) => address !== "", within("the address", ctx));
		await work(ref, ctx);
	});
	return table;
}
const plan = (table: Table, ctx: At, order: Order) => table.planTool!({ order }, ctx);
const codes = ({ obstacles }: ToolPlan) => [...new Set(obstacles.map(({ code }) => code))];
async function go(table: Table, ctx: At, order: Order) {
	const { token, obstacles } = await plan(table, ctx, order);
	assert.notEqual(token, "", JSON.stringify(obstacles));
	return table.startTool!({ order, token, agreed: { replace: true, intoRun: true, besideRun: true } }, ctx);
}
const jobIs = (table: Table, ctx: At, target: string, state: ToolJob["state"]) =>
	until(
		table.tools!,
		({ jobs }) => jobs.some((job) => job.target === target && job.state === state),
		within(`${target} ${state}`, ctx),
	).then(({ jobs }) => jobs.find((job) => job.target === target)!);
const wcs = (image: string) => image.replace(".fits", ".wcs");
const solution = (image: string) => ({ result: { ...backend.tools.solution, wcs_path: wcs(image) } });
/** As if the answer had stayed out for longer than it is waited for. */
const longAgo = (what: string, address = backend.address, at?: string) =>
	k.host.root(async (ctx) => {
		const keeper = keeperOf(await ctx.get(Holds, {}));
		if (!(await keeper.isOpen(what, ctx))) await keeper.mark(what, ctx, { address, at });
		await keeper.lost(what, ctx, new Date(Date.now() - LOST_MS - 1000).toISOString());
	}, context);
const isHeld = (what: string) =>
	k.host.root(async (ctx) => keeperOf(await ctx.get(Holds, {})).isOpen(what, ctx), context);

describe("saving", () => {
	it("is of the picture that is shown, also when an earlier one is found late", async () => {
		const [a, b] = [picture("a"), picture("b")];
		await atTable(async (table, ctx) => {
			backend.tools.onOrder = "lose";
			await table.setToolForm!({ image: a }, ctx);
			assert.equal((await go(table, ctx, orderOf("solve"))).kind, "unclear");
			backend.tools.onOrder = "do";
			await table.setToolForm!({ image: b }, ctx);
			await go(table, ctx, orderOf("solve"));
			backend.tools.end("astrometry_solve", "ok", solution(b), [wcs(b)]);
			await jobIs(table, ctx, b, "done");
			// The first one began after all.
			backend.tools.begin("astrometry_solve", { solve_file: a, wcs_path: wcs(a), command: ["x", a] });
			await jobIs(table, ctx, a, "running");
			backend.tools.end("astrometry_solve", "ok", solution(a), [wcs(a)]);
			const first = await jobIs(table, ctx, a, "done");

			const job = resultJob(table.tools!.value.jobs, "solve", table.address!.value)!;
			assert.equal(job.target, b, "what the page shows");
			const order = orderOf("saveSolved", { target: picture("saved"), of: job.at });
			assert.deepEqual((await plan(table, ctx, order)).reads, [b, wcs(b)], "and says what it is of");
			await go(table, ctx, order);
			assert.equal(orders().at(-1)?.body.input_path, b);
			for (const other of [first.at, ""]) {
				assert.deepEqual(codes(await plan(table, ctx, { ...order, of: other })), ["otherResult"]);
			}
		});
	});

	it("is noted although everyone left before the answer came, and the table opens meanwhile", async () => {
		const image = picture("a");
		let answer = () => {};
		const table = await atTable(async (table, ctx) => {
			await table.setToolForm!({ image }, ctx);
			await go(table, ctx, orderOf("solve"));
			backend.tools.end("astrometry_solve", "ok", solution(image), [wcs(image)]);
			const { at } = await jobIs(table, ctx, image, "done");
			const held = new Promise<void>((done) => {
				answer = done;
			});
			backend.hold = (path) => (path.endsWith("/save-solved") ? held : undefined);
			void go(table, ctx, orderOf("saveSolved", { target: picture("saved"), of: at })).catch(() => {});
			await jobIs(table, ctx, picture("saved"), "sending");
			while (!backend.asked.some((one) => one.includes("save-solved"))) {
				await new Promise((done) => setTimeout(done, 20));
			}
			// From now on it answers nothing at all.
			backend.hold = () => held;
		});
		// Longer than a table without anyone stays.
		await new Promise((done) => setTimeout(done, 11_500));
		await k.holding(ann!, k.pi, table, async (table, ctx) => {
			await jobIs(table, ctx, picture("saved"), "sending");
			answer();
			await jobIs(table, ctx, picture("saved"), "done");
		});
		assert.equal(await isHeld(holdOfFiles(backend.address, `${folder()}/saved`)), false);
		assert.equal(orders().length, 2);
	});
});

describe("an order without an answer", () => {
	it("is freed where it was looked at, though the table asks another backend by the end", async () => {
		const elsewhere = await backendOfOwn();
		const stem = `${folder()}/a`;
		const [here, there] = [holdOfFiles(backend.address, stem), holdOfFiles(elsewhere.address, stem)];
		try {
			await atTable(async (table, ctx) => {
				// Sent in the same moment, too.
				const at = new Date(Date.now() - LOST_MS - 5000).toISOString();
				await longAgo(here, backend.address, at);
				await longAgo(there, elsewhere.address, at);
				const what = { kind: "solve" as const, stem, address: "" };
				const { token, kind } = await table.lookUnclearTool!(what, ctx);
				assert.equal(kind, "ready");
				let isAsked = () => {};
				const asked = new Promise<void>((done) => {
					isAsked = done;
				});
				let open = () => {};
				const held = new Promise<void>((done) => {
					open = done;
				});
				backend.hold = (path) => {
					if (path !== "/api/jobs") return undefined;
					isAsked();
					return held;
				};
				const freed = table.releaseTool!({ ...what, token, gone: false }, ctx);
				await asked;
				// The table itself may have asked first.
				await new Promise((done) => setTimeout(done, 500));
				await table.setAddress!({ address: elsewhere.address }, ctx);
				open();
				assert.equal((await freed).kind, "released");
			});
			assert.deepEqual([await isHeld(here), await isHeld(there)], [false, true]);
		} finally {
			await elsewhere.down();
		}
	});

	it("can be freed at an address the backend has moved away from, after a word for that", async () => {
		const image = picture("a");
		const old = backend;
		const table = await atTable(async (table, ctx) => {
			old.tools.onOrder = "lose";
			await table.setToolForm!({ image }, ctx);
			await go(table, ctx, orderOf("solve"));
		});
		await longAgo(holdOfFiles(old.address, `${folder()}/a`));
		await old.down();
		backend = await backendOfOwn();
		process.env.TILE_COMPILE_ADDRESS = backend.address;
		await k.reload();
		await atTable(async (table, ctx) => {
			const job = await jobIs(table, ctx, image, "unclear");
			const what = { kind: "solve" as const, stem: job.stem, address: job.address };
			assert.equal(job.address, old.address);
			const { kind, gone, token } = await table.lookUnclearTool!(what, ctx);
			assert.deepEqual([kind, gone], ["ready", old.address]);
			assert.equal((await table.releaseTool!({ ...what, token, gone: false }, ctx)).kind, "moved");
			assert.equal((await table.releaseTool!({ ...what, token, gone: true }, ctx)).kind, "released");
			await jobIs(table, ctx, image, "freed");
			// An address nothing is held at isn't asked, whatever is given.
			const foreign = { ...what, address: "http://127.0.0.1:9" };
			assert.equal((await table.lookUnclearTool!(foreign, ctx)).kind, "none");
		}, table);
	});

	it("isn't taken for another's that writes to the same name, nor that one's result for its own", async () => {
		const [a, b] = [picture("a"), picture("b")];
		for (const one of [a, b]) backend.tools.disk.add(wcs(one));
		const output = picture("out");
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ pccImage: a, wcs: wcs(a), output }, ctx);
			backend.tools.onOrder = "lose";
			await go(table, ctx, orderOf("pcc"));
			const theirs = { input_rgb: b, output_rgb: output, wcs_file: wcs(b) };
			backend.tools.begin("pcc_run", { ...theirs, payload: theirs });
			await new Promise((done) => setTimeout(done, 5500));
			assert.equal((await jobIs(table, ctx, output, "unclear")).job, "");
			const mine = { input_rgb: a, output_rgb: output, wcs_file: wcs(a) };
			backend.tools.begin("pcc_run", { ...mine, payload: mine });
			await jobIs(table, ctx, output, "running");
			backend.tools.end("pcc_run", "ok", { result: { ...backend.tools.calibration, input_rgb: b } });
			assert.equal((await jobIs(table, ctx, output, "unreadable")).calibrated, null);
		});
	});
});

describe("never a target", () => {
	const pcc = (output: string) => ({ pccImage: picture("a"), wcs: wcs(picture("a")), output });
	beforeEach(() => {
		backend.tools.disk.add(wcs(picture("a")));
	});

	it("is a path that differs from the picture's or an original's in capitals alone", async () => {
		await atTable(async (table, ctx) => {
			await table.setToolForm!(pcc(picture("a").replace("/made-up/", "/MADE-UP/")), ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["otherCase"]);
			await table.setLights!({ input: `${folder()}/raw` }, ctx);
			backend.tools.disk.add(`${folder()}/raw/l.fits`);
			await table.setToolForm!(pcc(`${folder()}/RAW/l.fits`), ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["original"]);
		});
	});

	it("is a light of the shown run, nor one of the folders the raw stack begins with", async () => {
		backend.tools.disk.add(`${folder()}/lights/l_1.fits`);
		backend.tools.disk.add(`${folder()}/preset/d_1.fits`);
		backend.tools.stackBase.config.darks_dir = `${folder()}/preset`;
		await atTable(async (table, ctx) => {
			for (const file of ["lights/l_1.fits", "preset/d_1.fits"]) {
				await table.setToolForm!(pcc(`${folder()}/${file}`), ctx);
				assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["original"], file);
			}
		});
	});

	it("is a run that is computed, however its folder is written", async () => {
		assert.deepEqual(["/a//b/", "/a/./b", "/a/c/../b", "a/b", "C:\\a\\.\\b"].map(cleaned), [
			...["/a/b", "/a/b", "/a/b", "", "C:\\a\\b"],
		]);
		const stack = `${folder()}/stack`;
		backend.tools.disk.add(`${stack}/outputs/x.fits`);
		const run_dir = `${folder()}//other/../stack`;
		backend.jobs.set("job_70", { type: "preprocessing_run", state: "running", data: { run_id: "stack", run_dir } });
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image: `${stack}/outputs/x.fits` }, ctx);
			assert.deepEqual(codes(await plan(table, ctx, orderOf("solve"))), ["runBusy"]);
		});
	});

	it("is a light of a raw stack that is shown, by the config it wrote; and where nothing tells them, that is said", async () => {
		const stack = `${folder()}/stack`;
		run.dir = `${stack}/artifacts/preprocess`;
		run.events = [
			{ type: "run_start", process: "preprocessing", run_dir: stack, ts: "2030-01-01T00:00:00Z" },
			...run.events.slice(1),
		];
		const config = { lights_dir: `${folder()}//raw/`, darks_dir: `${folder()}/darks` };
		for (const file of ["raw/l.fits", "darks/d.fits"]) backend.tools.disk.add(`${folder()}/${file}`);
		await atTable(async (table, ctx) => {
			run.files["effective_config.json"] = config;
			for (const file of ["raw/l.fits", "darks/d.fits"]) {
				await table.setToolForm!(pcc(`${folder()}/${file}`), ctx);
				const planned = await plan(table, ctx, orderOf("pcc"));
				assert.deepEqual(codes(planned), ["original"], file);
				assert.ok(planned.notes.every(({ code }) => code !== "lightsUnknown"));
			}
			delete run.files["effective_config.json"];
			await table.setToolForm!(pcc(picture("new")), ctx);
			const planned = await plan(table, ctx, orderOf("pcc"));
			assert.equal(planned.kind, "ready", JSON.stringify(planned.obstacles));
			assert.deepEqual(planned.notes.find(({ code }) => code === "lightsUnknown")?.what, "stack");
		});
	});

	it("is a file another job writes, or may still: its channels too, and by the name in other capitals", async () => {
		const image = picture("a");
		const out = picture("out");
		await atTable(async (table, ctx) => {
			await table.setToolForm!({ image }, ctx);
			await go(table, ctx, orderOf("solve"));
			backend.tools.end("astrometry_solve", "ok", solution(image), [wcs(image)]);
			const { at: of } = await jobIs(table, ctx, image, "done");
			const saving = (name: string) =>
				plan(table, ctx, orderOf("saveSolved", { target: `${folder()}/${name}`, of }));
			const held = ["out.fits", "OUT.fits", "out_R.fit"];
			const taken = async (name: string) => codes(await saving(name));

			// Someone else's that runs.
			const theirs = { input_rgb: picture("b"), output_rgb: out, wcs_file: wcs(picture("b")) };
			const job = backend.tools.begin("pcc_run", { ...theirs, payload: theirs });
			assert.ok(job);
			for (const name of held) assert.deepEqual(await taken(name), ["fileBusy"], name);
			assert.deepEqual(await taken("free.fits"), []);
			backend.tools.end("pcc_run", "ok", {});
			assert.deepEqual(await taken("out.fits"), []);

			// One's own nobody answered: by the same name the order itself is held.
			backend.tools.onOrder = "lose";
			await table.setToolForm!(pcc(out), ctx);
			await go(table, ctx, orderOf("pcc"));
			assert.deepEqual(await taken("out.fits"), ["unclear"]);
			assert.deepEqual(await taken("out_R.fit"), ["fileBusy"]);
			assert.deepEqual(await taken("free.fits"), []);
		});
	});

	it("while it is being sent a second press says so, not that no answer came", async () => {
		await atTable(async (table, ctx) => {
			let answer = () => {};
			const held = new Promise<void>((done) => {
				answer = done;
			});
			backend.hold = (path) => (path.endsWith("/pcc/run") ? held : undefined);
			await table.setToolForm!(pcc(picture("out")), ctx);
			const first = go(table, ctx, orderOf("pcc"));
			await jobIs(table, ctx, picture("out"), "sending");
			assert.deepEqual(codes(await plan(table, ctx, orderOf("pcc"))), ["sending"]);
			answer();
			assert.equal((await first).kind, "started");
			assert.equal(orders().length, 1);
		});
	});

	it("and an original of another kind of file keeps nothing else back", async () => {
		backend.tools.disk.add(`${folder()}/master.xisf`);
		await atTable(async (table, ctx) => {
			const typed = `${folder()}/master.xisf`;
			await table.editParams!({ changes: [{ path: "calibration.dark_master", typed }], from: "hand" }, ctx);
			await table.setToolForm!(pcc(picture("new")), ctx);
			const planned = await plan(table, ctx, orderOf("pcc"));
			assert.equal(planned.kind, "ready", JSON.stringify(planned.obstacles));
		});
	});
});

it("takes a catalog for incomplete as long as its archive is there, whatever lies beside it", async () => {
	for (const name of ["d20_star_database.zip", "d20_0101.1476"]) backend.tools.disk.add(`/made-up/astap/${name}`);
	await atTable(async (table, ctx) => {
		await table.lookTool!({ what: "astap" }, ctx);
		assert.deepEqual(table.tools!.value.astap?.leftovers, ["d20"]);
		assert.deepEqual(codes(await plan(table, ctx, orderOf("catalog", { catalog: "d20" }))), ["leftover"]);
		const anew = orderOf("catalog", { catalog: "d20", restart: true });
		assert.equal((await go(table, ctx, anew)).kind, "started");
	});
});

it("trusts nothing an unreleased version kept of the tools: neither ASTAP's folder nor its jobs", async () => {
	await k.close();
	const Old = obj({ form: obj({ dataDir: str(), program: str() }) });
	const OldKind = tileCompilePlugin.thing("table", {
		version: 4,
		state: { tools: Old },
		methods: { put: method(Old) },
		ticks: { read: { label: messages.message("tickRead"), gives: ["tools", "put"], atLeast: viewer } },
	});
	const OldValue = tileCompilePlugin.thingValue(OldKind, "tools", {
		version: 1,
		schema: Old,
		empty: { form: { dataDir: "", program: "" } },
	});
	const oldServer = defineFacet((host) => {
		thingServer(host, OldKind, {
			values: [OldValue],
			implement: ({ thing, self }) => {
				const tools = OldValue.at(self, thing);
				return {
					tools: () => tools.value,
					put: async (stored, ctx) => {
						await tools.update(() => stored, ctx);
						return null;
					},
				};
			},
		});
	});
	const before = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: oldServer }, OldKind, context);
	try {
		const ben = await before.person("Ben");
		const table = await before.thingIn(before.pi, "Old");
		await before.holding(ben, before.pi, table, async (ref, ctx) => {
			await ref.put!({ form: { dataDir: "/made-up/planted", program: "/made-up/planted/astap" } }, ctx);
		});
		await before.world.reload(tileCompilePlugin.name, context, tableServer);
		await before.host.root(
			async (ctx) => {
				const ref = await ctx.get(TableKind.contract, { workspace: before.pi, thing: table as unknown as TableId });
				const { form, jobs } = ref.tools!.value;
				assert.deepEqual([form.dataDir, form.program, jobs], ["", "", []]);
			},
			context,
			{ principal: ben },
		);
	} finally {
		await before.close();
		k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
	}
});
