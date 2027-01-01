// The table on the server: who may do what, what a table keeps, its backend's address, and the one feed everyone shares.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, memberNames, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, type PagePerson, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { defaultAddress, readAddress } from "../backend/address.ts";
import { type TableId, TableKind } from "../contract.ts";
import { arranged } from "../grid/arranged.ts";
import { START_LAYOUT, startOn } from "../grid/geometry.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { FakeBackend, finishedRun, runningRun } from "./fake-backend.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
beforeEach(async () => {
	backend = await FakeBackend.start(finishedRun("night-2", { day: 7 }), finishedRun("night-1"));
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

type Rung = Parameters<typeof k.role>[3];

/** A new table and a person who is `rung` on it. */
async function tableWith(rung: Rung): Promise<{ ann: PagePerson; table: TableId }> {
	const ann = await k.person("Ann");
	const table = await k.thingIn(k.pi);
	await k.role(k.pi, table, { kind: "person", person: ann.person }, rung);
	return { ann, table };
}

it("gives a Viewer everything to read and nothing to change", async () => {
	const { ann, table } = await tableWith("viewer");
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		await until(ref.runs!, (runs) => runs.length === 2, within("the runs", ctx));
		await until(ref.monitor!, (monitor) => monitor?.state === "ended", within("the run", ctx));
		await ref.askAgain!(ctx);
		for (const member of ["move", "fold", "tidy", "watchRun", "compare", "setAddress"] as const) {
			assert.equal(ref[member], undefined, member);
		}
	});
});

it("lets an Editor arrange and choose, but not set the address", async () => {
	const { ann, table } = await tableWith("editor");
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		assert.equal(ref.setAddress, undefined);
		await Promise.all([
			ref.move!({ tile: "runs", x: 700, y: -30 }, ctx),
			ref.fold!({ tile: "runs", folded: true }, ctx),
			ref.move!({ tile: "monitor", x: 50, y: 60 }, ctx),
		]);
		await until(ref.layout!, ({ runs }) => runs.x === 700 && runs.folded, within("the layout", ctx));
		assert.deepEqual(ref.layout!.value.monitor, { x: 50, y: 60, folded: false });
		await ref.tidy!({ heights: { monitor: 700 } }, ctx);
		await until(ref.layout!, ({ monitor }) => monitor.y === 0, within("the tidied layout", ctx));
		const { monitor, runs, lights, editor } = ref.layout!.value;
		assert.ok(lights.x < monitor.x && monitor.x < editor.x, "along the work");
		assert.deepEqual([runs.x, runs.folded, runs.y > 700], [monitor.x, true, true]);
	});
});

it("arranges a phone and a tablet for themselves, and the desktop's tiles stay", async () => {
	const { ann, table } = await tableWith("editor");
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		await until(ref.touchLayouts!, ({ phone }) => phone === null, within("nobody's arrangement", ctx));
		await ref.move!({ tile: "runs", x: 700, y: -30, on: "phone" }, ctx);
		await until(ref.touchLayouts!, ({ phone }) => phone?.runs.x === 700, within("the phone's", ctx));
		const { phone, tablet } = ref.touchLayouts!.value;
		assert.deepEqual(phone, { ...startOn("phone"), runs: { ...startOn("phone").runs, x: 700, y: -30 } });
		assert.equal(tablet, null);
		await ref.fold!({ tile: "monitor", folded: true, on: "tablet" }, ctx);
		await until(ref.touchLayouts!, ({ tablet }) => tablet?.monitor.folded === true, within("the tablet's", ctx));
		await ref.tidy!({ heights: { lights: 900 }, on: "phone" }, ctx);
		await until(ref.touchLayouts!, ({ phone }) => phone!.runs.x !== 700, within("the tidied one", ctx));
		const { lights, calibration, parameters, monitor } = ref.touchLayouts!.value.phone!;
		assert.ok(calibration.y >= 900 && parameters.y > calibration.y, "below each other");
		assert.deepEqual([calibration.x, parameters.x, monitor.y], [lights.x, lights.x, 0]);
		assert.equal(ref.touchLayouts!.value.tablet?.monitor.folded, true);
		assert.deepEqual(ref.layout!.value, START_LAYOUT);
	});
});

it("moves a tile from where the page put them all, until somebody arranged them", async () => {
	const { ann, table } = await tableWith("editor");
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		const size = { width: 1280, height: 750 };
		const from = arranged(START_LAYOUT, {}, size, "desktop").layout;
		await until(ref.layout!, () => true, within("the layout", ctx));
		await ref.move!({ tile: "runs", x: 700, y: -30, from }, ctx);
		await until(ref.layout!, ({ runs }) => runs.x === 700, within("the move", ctx));
		const first = { ...from, runs: { ...from.runs, x: 700, y: -30 } };
		assert.deepEqual(ref.layout!.value, first);
		const other = arranged(START_LAYOUT, {}, { width: 2560, height: 700 }, "desktop").layout;
		await ref.fold!({ tile: "lights", folded: true, from: other }, ctx);
		await until(ref.layout!, ({ lights }) => lights.folded, within("the fold", ctx));
		assert.deepEqual(ref.layout!.value, { ...first, lights: { ...first.lights, folded: true } });
		await ref.tidy!({ heights: {}, size }, ctx);
		await until(ref.layout!, ({ runs }) => runs.x !== 700, within("the tidied one", ctx));
		const now = ref.layout!.value;
		assert.deepEqual(now, arranged(now, {}, size, "desktop").layout);
	});
});

it("names every way to change a run, so that another one doesn't come by the way", () => {
	const { state, methods, events } = memberNames(TableKind.contract);
	const members = [...state, ...methods, ...events];
	assert.ok(members.includes("watchRun"));
	const runs = members.filter((name) => /start|stop|resume|delete/i.test(name)).sort();
	// `startTool` starts a raw stack, never the pipeline: its kinds are `tools/model.ts`'s.
	assert.deepEqual(runs, [
		...["deleteRun", "lookDelete", "lookStop", "planResume", "planStart"],
		...["startResume", "startRun", "startTool", "stopQueue", "stopRun"],
	]);
});

it("shows a chosen run after a restart too, and takes at most two into the comparison", async () => {
	const { ann, table } = await tableWith("editor");
	const [newer, older] = backend.runs.map(({ id, dir }) => ({ id, dir }));
	backend.runs.push(finishedRun("night-0", { day: 2 }));
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		await until(ref.runs!, (runs) => runs.length === 3, within("the runs", ctx));
		await ref.watchRun!({ run: older! }, ctx);
		await until(ref.monitor!, (monitor) => monitor?.run.id === "night-1", within("the chosen run", ctx));
		for (const { id, dir } of backend.runs) await ref.compare!({ run: { id, dir }, on: true }, ctx);
		await until(ref.choice!, ({ compared }) => compared.length === 2, within("the choice", ctx));
		assert.deepEqual(
			ref.choice!.value.compared.map(({ id }) => id),
			["night-1", "night-0"],
		);
		await refused(ref.watchRun!({ run: { ...newer!, dir: "/elsewhere" } }, ctx), "invalid", "noSuchRun");
	});
	await k.reload();
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		await until(ref.monitor!, (monitor) => monitor?.run.id === "night-1", within("the chosen run", ctx));
	});
});

it("lets the owner set another backend, which drops the runs chosen of the first", async () => {
	const other = await FakeBackend.start(finishedRun("elsewhere"));
	try {
		const { ann, table } = await tableWith("admin");
		await k.things.setOwner({ person: ann.person, owner: true }, context);
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await until(ref.runs!, (runs) => runs.length === 2, within("the runs", ctx));
			const { id, dir } = backend.runs[1]!;
			await ref.watchRun!({ run: { id, dir } }, ctx);
			await refused(ref.setAddress!({ address: "file:///etc" }, ctx), "invalid", "badAddress");
			await ref.setAddress!({ address: `${other.address}/` }, ctx);
			await until(ref.monitor!, (monitor) => monitor?.run.id === "elsewhere", within("the other's run", ctx));
			assert.equal(ref.address!.value, other.address);
			assert.equal(ref.choice!.value.watched, null);
		});
	} finally {
		await other.down();
	}
});

it("goes back to the default address when the owner leaves it empty", async () => {
	const other = await FakeBackend.start(finishedRun("elsewhere"));
	try {
		const { ann, table } = await tableWith("admin");
		await k.things.setOwner({ person: ann.person, owner: true }, context);
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await ref.setAddress!({ address: other.address }, ctx);
			await until(ref.monitor!, (monitor) => monitor?.run.id === "elsewhere", within("the other's run", ctx));
			await ref.setAddress!({ address: "" }, ctx);
			await until(ref.address!, (address) => address === backend.address, within("the default", ctx));
			await until(ref.monitor!, (monitor) => monitor?.run.id === "night-2", within("the default's run", ctx));
		});
	} finally {
		await other.down();
	}
});

it("says that the default address is unusable, and calls none in its place", async () => {
	process.env.TILE_COMPILE_ADDRESS = "backend:8080/ui";
	const { ann, table } = await tableWith("admin");
	await k.things.setOwner({ person: ann.person, owner: true }, context);
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		await until(ref.connection!, ({ problem }) => problem === "badDefault", within("the problem", ctx));
		assert.equal(ref.connection!.value.state, "offline");
		assert.equal(ref.address!.value, "");
		await ref.askAgain!(ctx);
		await ref.setAddress!({ address: backend.address }, ctx);
		await until(ref.runs!, (runs) => runs.length === 2, within("the runs of a table's own address", ctx));
	});
});

it("keeps the address from everyone else: an Admin of the Pi, and an Editor who is Admin of a place below it", async () => {
	const { ann, table } = await tableWith("admin");
	await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "admin");
	const ben = await k.person("Ben");
	const below = await k.workspace(ids.session("s1"));
	await k.role(below, below, { kind: "person", person: ben.person }, "admin");
	const own = await k.thingIn(below);
	for (const [who, where, one] of [
		[ann, k.pi, table],
		[ben, below, own],
	] as const) {
		await k.holding(who, where, one, async (ref, ctx) => {
			await refused(ref.setAddress!({ address: "http://10.0.0.1" }, ctx), "forbidden", "onlyOwner");
			assert.equal(ref.address!.value, backend.address);
		});
	}
});

it("follows a run once however many have the table open", async () => {
	backend.runs = [runningRun("night-3")];
	const table = await k.thingIn(k.pi);
	const people = [await k.person("Ann"), await k.person("Ben"), await k.person("Cem")];
	const { held } = await k.holders(people, k.pi, table);
	for (const { ref, ctx } of held) {
		await until(ref.monitor!, (monitor) => monitor?.state === "live", within("the run", ctx));
	}
	assert.equal(backend.connections, 1);
	assert.equal(backend.asked.filter((request) => request.startsWith("WS")).length, 1);
});

it("takes a plain origin as an address and nothing else", () => {
	assert.equal(readAddress(" http://pc.example:8080/ "), "http://pc.example:8080");
	for (const text of ["", "pc:8080", "ftp://pc", "http://a:b@pc", "http://pc/x", "http://pc/?q", "javascript:1"]) {
		assert.equal(readAddress(text), undefined, text);
	}
	process.env.TILE_COMPILE_ADDRESS = "pc:8080";
	assert.equal(defaultAddress(), undefined);
	delete process.env.TILE_COMPILE_ADDRESS;
	assert.equal(defaultAddress(), "http://127.0.0.1:8080");
});
