// A run's files and its log: only what the backend lists for a run the table lists is fetched, and the folder is only
// opened on the backend's own machine.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { keyFor, partsOf, sentAs } from "../run-files.ts";
import { isLoopbackAddress } from "../same-machine.ts";
import tableServer from "../server.ts";
import { FakeBackend, type FakeRun, finishedRun } from "./fake-backend.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
beforeEach(async () => {
	run = finishedRun("night-files");
	backend = await FakeBackend.start(run);
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

it("lists a run's files for an Admin, and tells a page's path from a listed one", async () => {
	const table = await k.thingIn(k.pi);
	const ann = await k.person("Ann");
	await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		await until(ref.runs!, (runs) => runs.length > 0, within("the runs", ctx));
		const at = { id: run.id, dir: run.dir };
		const files = await ref.runFiles!({ run: at }, ctx);
		assert.deepEqual(
			files.map(({ path }) => path),
			Object.keys(run.files),
		);
		assert.deepEqual(await ref.runFiles!({ run: { id: "other", dir: run.dir } }, ctx), []);
		// The fake backend is on a loopback address: the folder is asked of it.
		assert.equal(await ref.openRunFolder!({ run: at }, ctx), true);
		assert.deepEqual(backend.posts.at(-1), { path: "/api/fs/open", body: { path: run.dir } });
	});
});

it("shows what a browser can and saves the rest under its name", () => {
	assert.deepEqual(sentAs("outputs/a.png"), { mime: "image/png", shown: true, name: "a.png" });
	assert.equal(sentAs("logs/run.jsonl").mime, "text/plain; charset=utf-8");
	assert.deepEqual(sentAs("outputs/stacked.fits"), {
		mime: "application/octet-stream",
		shown: false,
		name: "stacked.fits",
	});
	assert.deepEqual(partsOf(keyFor("a/b", "c", "../d")), ["a/b", "c", "../d"]);
	assert.equal(partsOf("no-key"), undefined);
	assert.equal(isLoopbackAddress("http://127.0.0.1:8080"), true);
	assert.equal(isLoopbackAddress("http://192.168.1.4:8080"), false);
});

it("tells where a run came from, and reads the reports of both compared runs", async () => {
	const other = finishedRun("night-other", { day: 4 });
	for (const one of [run, other]) one.files["artifacts/report.html"] = `<h1>${one.id}</h1>`;
	run.origin = { source: "mcp", aktionen: [{ aktion: "start_run", source: "mcp", zeit: "2030-01-05T20:00:00Z" }] };
	backend.runs.push(other);
	const table = await k.thingIn(k.pi);
	const ann = await k.person("Ann");
	await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		const runs = await until(ref.runs!, (list) => list.length === 2, within("the runs", ctx));
		assert.deepEqual(runs.find(({ id }) => id === run.id)?.origin, {
			source: "mcp",
			actions: [{ what: "start_run", source: "mcp", at: "2030-01-05T20:00:00Z" }],
		});
		assert.equal(runs.find(({ id }) => id === other.id)?.origin, undefined);
		for (const one of [run, other]) await ref.compare!({ run: { id: one.id, dir: one.dir }, on: true }, ctx);
		const both = await until(ref.comparison!, ({ state }) => state === "ready", within("the comparison", ctx));
		assert.equal(both.runs.filter(({ report }) => report != null).length, 2);
	});
});
