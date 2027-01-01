// Going back: an older version of the shared config or all defaults, taken into the draft as changes, never written
// into the file by the taking.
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
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { FakeBackend, finishedRun } from "./fake-backend.ts";
import { RESUME_SCHEMA } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHARED = "/made-up/an_invented_folder_with_a_long_name_that_goes_on_and_on/config.yaml";
type Table = Reference<typeof TableKind.contract>;

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
beforeEach(async () => {
	backend = await FakeBackend.start(finishedRun("night-1"));
	// With the keys that name a program.
	backend.schema = RESUME_SCHEMA;
	backend.config = "registration:\n  star_topk: 80\npcc:\n  k_max: 2.5\n";
	const version = (id: string, path: string, config: string) => ({
		...{ revision_id: id, path, source: "save_config", created_at: "2020-01-05T20:00:00Z", config },
	});
	backend.versions = [
		version("cfg_a", SHARED, "registration:\n  star_topk: 120\n  nowhere: 1\n"),
		version("cfg_run", "/made-up/night-1/config.yaml", "pcc:\n  k_max: 9\n"),
		version("cfg_program", SHARED, "astrometry:\n  astap_bin: /made-up/other\n"),
	];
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
	await k.holding(await k.person("Ann"), k.pi, table, async (ref, ctx) => {
		await until(ref.config!, ({ state }) => state === "ready", within("the config", ctx));
		await work(ref, ctx);
	});
}
const edits = (table: Table) =>
	Object.fromEntries(Object.entries(table.draft!.value.edits).map(([path, { json }]) => [path, json]));

describe("older versions of the shared config", () => {
	it("are listed without those of runs, and one is taken in as a whole, as changes", async () => {
		await atTable(async (table, ctx) => {
			const listed = await table.versions!(ctx);
			assert.deepEqual(
				listed.map(({ id }) => id),
				["cfg_a", "cfg_program"],
			);
			const taken = await table.restore!({ version: "cfg_a" }, ctx);
			assert.deepEqual(taken, { changed: 2, unknown: ["registration.nowhere"], programs: [] });
			// What the version didn't say goes back to its default.
			assert.deepEqual(edits(table), { "registration.star_topk": "120", "pcc.k_max": "3.5" });
			await refused(table.restore!({ version: "cfg_gone" }, ctx), "invalid", "valuesNotRead");
		});
		assert.ok(
			backend.posts.every(({ path }) => path !== "/api/config/save"),
			"nothing is written",
		);
	});

	it("leaves a program as it is for who isn't an owner", async () => {
		await atTable(async (table, ctx) => {
			const taken = await table.restore!({ version: "cfg_program" }, ctx);
			assert.deepEqual(taken.programs, ["astrometry.astap_bin"]);
			assert.equal(edits(table)["astrometry.astap_bin"], undefined);
		});
	});

	it("includes all defaults", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!({ changes: [{ path: "bge.method", typed: "classic" }], from: "hand" }, ctx);
			const taken = await table.restore!({ version: null }, ctx);
			assert.equal(taken.changed, 3);
			assert.deepEqual(edits(table), { "pcc.k_max": "3.5", "registration.star_topk": "150" });
		});
	});
});

describe("a template of one's own", () => {
	it("is the draft under a name in the presets' folder; one that exists is replaced only when said", async () => {
		const table = await k.thingIn(k.pi);
		const ann = await k.person("Ann");
		await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "admin");
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await until(ref.config!, ({ state }) => state === "ready", within("the config", ctx));
			await ref.editParams!({ changes: [{ path: "pcc.k_max", typed: "1.5" }], from: "hand" }, ctx);
			const save = (name: string, replace = false) => ref.saveTemplate!({ name, replace }, ctx);
			assert.deepEqual(await save("narrow band"), {
				...{ kind: "saved", path: "/made-up/presets/narrow band.yaml", errors: [] },
			});
			assert.equal((await save("Wide")).kind, "exists");
			assert.equal((await save("wide", true)).kind, "saved");
			for (const name of ["../x", ".hidden", "a/b", " "]) assert.equal((await save(name)).kind, "badName", name);
		});
		const written = backend.posts.filter(({ path }) => path === "/api/config/save").map(({ body }) => body);
		assert.deepEqual(
			written.map(({ path, expected_source_sha256 }) => [path, expected_source_sha256 !== undefined]),
			[
				["/made-up/presets/narrow band.yaml", false],
				["/made-up/presets/wide.yaml", true],
			],
		);
		assert.match(String(written[0]?.yaml), /k_max: 1\.5/);
		assert.equal(backend.config.includes("1.5"), false, "the shared config is untouched");
	});
});
