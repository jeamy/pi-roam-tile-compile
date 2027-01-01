// A resume with the run's config written by hand: checked and shown as what it changes, refused where a change would do
// nothing or a program needs an owner's word, and sent as it was written.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { FakeBackend, type FakeRun, finishedRun } from "./fake-backend.ts";
import { RESUME_SCHEMA } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OWN = "# the run's own\nregistration:\n  star_topk: 105\nbge:\n  method: auto\npcc:\n  k_max: 3.5\n";
type Table = Reference<typeof TableKind.contract>;

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
beforeEach(async () => {
	run = finishedRun("night-text");
	run.config = OWN;
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	run.versions = [
		{ revision_id: "cfg_1", created_at: "2020-01-05T10:00:00Z", source: "run_start", config: "pcc:\n  k_max: 2\n" },
	];
	backend = await FakeBackend.start(run);
	backend.schema = RESUME_SCHEMA;
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function atTable(work: (table: Table, ctx: Ctx<PiRoamPrincipal>) => Promise<void>) {
	const table = await k.thingIn(k.pi);
	const ann = await k.person("Ann");
	await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		await until(ref.config!, ({ state }) => state === "ready", within("the config", ctx));
		await until(ref.monitor!, (monitor) => monitor?.state === "ended", within("the run", ctx));
		await until(ref.protocol!, (protocol) => protocol !== null, within("the log", ctx));
		await work(ref, ctx);
	});
}
const plan = (table: Table, ctx: Ctx<PiRoamPrincipal>, text: string) =>
	table.planResume!({ run: { id: run.id, dir: run.dir }, paths: [], from: null, text }, ctx);

it("offers the run's config and its versions, and resumes with the text as written", async () => {
	await atTable(async (table, ctx) => {
		const at = { run: { id: run.id, dir: run.dir } };
		assert.equal(await table.runConfig!({ ...at, version: null }, ctx), OWN);
		const [version] = await table.runVersions!(at, ctx);
		assert.deepEqual(version, { id: "cfg_1", at: "2020-01-05T10:00:00Z", source: "run_start" });
		assert.equal(await table.runConfig!({ ...at, version: "cfg_1" }, ctx), "pcc:\n  k_max: 2\n");

		const text = OWN.replace("k_max: 3.5", "k_max: 2.5 # looser");
		const planned = await plan(table, ctx, text);
		assert.deepEqual([planned.kind, planned.from, planned.writesConfig], ["ready", "PCC", true]);
		assert.deepEqual(
			planned.options.map(({ key, before, after, chosen }) => [key, before, after, chosen]),
			[["pcc.k_max", "3.5", "2.5", true]],
		);
		const wanted = { ...at, paths: [], from: planned.from, token: planned.token, besideRun: false, text };
		assert.equal((await table.startResume!(wanted, ctx)).kind, "started");
		assert.equal(run.config, text, "with its comment, as written");
	});
});

it("is blocked where the text is no config, changes what a resume can't, or names another program", async () => {
	await atTable(async (table, ctx) => {
		const codes = async (text: string) =>
			(await plan(table, ctx, text)).obstacles.map(({ code, what }) => [code, what]);
		assert.deepEqual(await codes("pcc: [\n"), [["noText", ""]]);
		assert.deepEqual(await codes(OWN.replace("star_topk: 105", "star_topk: 200").replace("3.5", "2.5")), [
			["textUseless", "registration.star_topk"],
		]);
		const program = `${OWN}astrometry:\n  astap_bin: /made-up/other\n`;
		assert.deepEqual(await codes(program), [["program", "astrometry.astap_bin: /made-up/other"]]);
		const blocked = await plan(table, ctx, program);
		const wanted = { run: { id: run.id, dir: run.dir }, paths: [], from: blocked.from, token: "x", besideRun: false };
		assert.equal((await table.startResume!({ ...wanted, text: program }, ctx)).kind, "blocked");
	});
	assert.deepEqual(backend.resumes, []);
});
