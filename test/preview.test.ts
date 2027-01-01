// The previews: what is sent for which values, one computation at a time, and who may ask for one and who may look.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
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
import { BackendFailure } from "../backend/failure.ts";
import { type TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { measuredOf, pictureOf, renderStretch } from "../preview/calls.ts";
import { atGate } from "../preview/gate.ts";
import type { PreviewKind } from "../preview/model.ts";
import { TablePreview } from "../preview/own.ts";
import { bodyOf, boundsOf, pathsOf, previewOf, shortOf, withoutPreview } from "../preview/params.ts";
import tableServer from "../server.ts";
import { FakeBackend, type FakeRun, finishedRun, runningRun } from "./fake-backend.ts";
import { RESUME_SCHEMA } from "./fake-config.ts";

describe("the parameters", () => {
	it("are sent by the names and in the groups the backend reads", () => {
		const bge = bodyOf("bge", {
			"bge.method": '"autobge"',
			"bge.autobge.poly_degree": "3",
			"bge.autobge.exclusion_polygons": "[[[0,0],[1,0],[1,1]]]",
		});
		assert.deepEqual(bge, {
			params: { poly_degree: 3 },
			exclusion_polygons: [
				[
					[0, 0],
					[1, 0],
					[1, 1],
				],
			],
			manual_sample_points: [],
		});
		const hms = { "hypermetric_stretch.target_bg": "0.2", "hypermetric_stretch.local_contrast.strength": "1" };
		assert.deepEqual(bodyOf("hms", hms), { params: { target_bg: 0.2, local_contrast: { strength: 1 } } });
	});

	it("have their bounds, and lead to the preview they show in", () => {
		assert.deepEqual(boundsOf("hms", "hypermetric_stretch.protect_b"), [0.1, 15]);
		assert.equal(boundsOf("bge", "bge.method"), undefined);
		assert.equal(previewOf("bge.autobge.poly_degree"), "bge");
		assert.equal(previewOf("hypermetric_stretch.local_contrast.radius_px"), "hms");
		for (const path of ["bge.fit.method", "hypermetric_stretch.color_cast_correction.enabled", "pcc.k_max"]) {
			assert.equal(previewOf(path), undefined, path);
		}
		assert.equal(new Set(pathsOf("bge")).size, pathsOf("bge").length);
	});

	it("say when the run takes another way, and what the preview leaves out", () => {
		const of = (values: Record<string, string>) => (path: string) => values[path];
		assert.equal(withoutPreview("bge", of({ "bge.method": '"classic"' })), "method");
		assert.equal(withoutPreview("bge", of({ "bge.method": '"auto"' })), undefined);
		assert.equal(withoutPreview("hms", of({ "hypermetric_stretch.enabled": "false" })), "off");
		assert.deepEqual(shortOf("bge", of({ "bge.method": '"auto"', "luma_denoise.enabled": "true" })), [
			"size",
			"auto",
			"denoise",
		]);
		const early = { "chroma_denoise.mode": '"auto"', "chroma_denoise.apply_stage": '"post_stack_linear"' };
		assert.deepEqual(shortOf("bge", of(early)), ["size", "denoise"]);
		assert.deepEqual(shortOf("hms", of({ "hypermetric_stretch.color_cast_correction.enabled": "true" })), [
			"size",
			"colorCast",
		]);
	});
});

it("sends places and areas as pairs, however the config writes them", () => {
	const bge = bodyOf("bge", {
		"bge.autobge.user_sample_points": '[{"x":0.1,"y":0.2},[0.3,0.4]]',
		"bge.autobge.exclusion_polygons": '[[{"x":0,"y":0},{"x":1,"y":0},[1,1]]]',
	});
	assert.deepEqual(bge.manual_sample_points, [
		[0.1, 0.2],
		[0.3, 0.4],
	]);
	assert.deepEqual(bge.exclusion_polygons, [
		[
			[0, 0],
			[1, 0],
			[1, 1],
		],
	]);
});

it("takes its own time limit for an answer that didn't come, which the backend may still be computing", async () => {
	const silent = createServer(() => {});
	await new Promise<void>((done) => silent.listen(0, "127.0.0.1", done));
	const address = `http://127.0.0.1:${(silent.address() as AddressInfo).port}`;
	try {
		const ask = { address, run: { id: "a", dir: "/made-up/a" }, values: {}, signal: AbortSignal.timeout(100) };
		await assert.rejects(
			renderStretch(ask),
			(error) => error instanceof BackendFailure && error.problem === "timeout",
		);
	} finally {
		silent.closeAllConnections();
		silent.close();
	}
});

it("reads the backend's measures, each sampled place once", () => {
	const told = measuredOf({
		success: false,
		failure_reason: "invented",
		channels: [{ channel: "R", samples: 3, fit_rms: 0.1, guard_rejected: true, guard_reason: "" }],
		sample_points: [{ x: 0.5, y: 0.5 }, { x: 0.50001, y: 0.5 }, { x: "no" }],
	});
	assert.deepEqual([told.applied, told.failure, told.points], [false, "invented", [{ x: 0.5, y: 0.5 }]]);
	assert.deepEqual([told.channels[0]?.rejected, told.channels[0]?.flatBefore], ["guard", null]);
	assert.throws(() => pictureOf(new Uint8Array(100)), BackendFailure);
});

describe("the gate", () => {
	const held = () => {
		let open = () => {};
		const until = new Promise<void>((resolve) => {
			open = resolve;
		});
		return { until, open };
	};

	it("lets one compute at a time, of each asker the last question", async () => {
		const [first, began] = [held(), [] as string[]];
		const ask = (asker: string, name: string, wait?: Promise<void>) =>
			atGate("one", asker, async () => {
				began.push(name);
				await wait;
				return name;
			});
		const answers = [ask("a", "a1", first.until), ask("a", "a2"), ask("b", "b1"), ask("a", "a3")];
		await Promise.resolve();
		assert.deepEqual(began, ["a1"]);
		assert.equal(await atGate("two", "a", async () => "other"), "other", "another backend is free");
		first.open();
		assert.deepEqual(await Promise.all(answers), ["a1", undefined, "b1", "a3"]);
		assert.deepEqual(began, ["a1", "b1", "a3"]);
	});

	it("goes on after a failure, and waits after an answer that didn't come: it may still be computed", async () => {
		await assert.rejects(atGate("three", "a", () => Promise.reject(new BackendFailure("refused", "no"))));
		assert.equal(await atGate("three", "a", async () => 1), 1);
		const lost = () => Promise.reject(new BackendFailure("timeout", "late"));
		await assert.rejects(atGate("three", "a", lost, 100));
		const since = Date.now();
		assert.equal(await atGate("three", "a", async () => 2), 2);
		assert.ok(Date.now() - since >= 80);
	});
});

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Table = Reference<typeof TableKind.contract>;
let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;

describe("a preview", () => {
	beforeEach(async () => {
		run = finishedRun("night-1");
		run.config = "bge:\n  method: autobge\n  autobge:\n    poly_degree: 3\nhypermetric_stretch:\n  target_bg: 0.2\n";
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
	async function personAt(name: string, rung: "viewer" | "editor" | "admin"): Promise<PagePerson> {
		const one = await k.person(name);
		if (rung === "admin") await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
		return one;
	}
	async function atTable(
		work: (table: Table, ctx: Ctx<PiRoamPrincipal>, id: TableId) => Promise<void>,
		rung: "editor" | "admin" = "admin",
	) {
		const id = await k.thingIn(k.pi);
		await k.holding(await personAt("Ann", rung), k.pi, id, async (table, ctx) => {
			await until(table.config!, ({ state }) => state === "ready", within("the config", ctx));
			await until(table.monitor!, (monitor) => (monitor?.phases.length ?? 0) > 0, within("the run", ctx));
			await work(table, ctx, id);
		});
	}
	const render = (
		table: Table,
		ctx: Ctx<PiRoamPrincipal>,
		kind: PreviewKind,
		values: Record<string, string> = {},
		besideRun = false,
	) => table.renderPreview!({ kind, run: { id: run.id, dir: run.dir }, values, besideRun }, ctx);
	const over = (table: Table, ctx: Ctx<PiRoamPrincipal>) =>
		until(table.monitor!, (monitor) => monitor?.state === "ended", within("the end", ctx));

	it("of the background is of the run's own values but those tried, with its model and measures", async () => {
		await atTable(async (table, ctx, id) => {
			await over(table, ctx);
			const { kind } = await render(table, ctx, "bge", { "bge.autobge.rbf_smooth": "4,5" });
			assert.equal(kind, "done");
			assert.deepEqual(
				backend.previews.map(({ body }) => body.view),
				["diagnostics", "corrected", "background", "original"],
			);
			assert.deepEqual(backend.previews[0]?.body, {
				...{ run_dir: run.dir, params: { poly_degree: 3, rbf_smooth: 4.5, patch_size: 35 }, view: "diagnostics" },
				...{ exclusion_polygons: [], manual_sample_points: [], edge: 1600 },
			});
			const shown = (await until(table.previews!, ({ bge }) => bge !== null, within("the preview", ctx))).bge!;
			assert.deepEqual([shown.width, shown.height, shown.channels.length, shown.points.length], [160, 100, 3, 40]);
			assert.equal(shown.channels[2]?.rejected, "made up");
			assert.equal(new Set([shown.before, shown.after, shown.model]).size, 3);

			await render(table, ctx, "bge", { "bge.autobge.rbf_smooth": "5" });
			assert.equal(backend.previews.length, 7, "the picture before is had already");
			await k.host.root(async (inner) => {
				const preview = await inner.get(TablePreview, { table: id });
				assert.ok(((await preview.picture({ key: shown.after }, inner))?.byteLength ?? 0) > 100);
				assert.equal(await preview.picture({ key: "another" }, inner), null);
			}, context);
		});
		assert.ok(run.config.includes("poly_degree: 3"));
		assert.ok(
			backend.posts.every(({ path }) => path.endsWith("-preview")),
			"nothing else is sent",
		);
	});

	it("shown at the table keeps its pictures, however many the other kind makes", async () => {
		await atTable(async (table, ctx, id) => {
			await over(table, ctx);
			await render(table, ctx, "bge");
			const { bge } = await until(table.previews!, ({ bge }) => bge !== null, within("the preview", ctx));
			for (let n = 0; n < 14; n += 1) {
				await render(table, ctx, "hms", { "hypermetric_stretch.target_bg": String(0.2 + n / 100) });
			}
			await k.host.root(async (inner) => {
				const preview = await inner.get(TablePreview, { table: id });
				for (const key of [bge!.before, bge!.after, bge!.model]) {
					assert.notEqual(await preview.picture({ key }, inner), null, key);
				}
			}, context);
		});
	});

	it("of the stretch stands beside the one with the run's own values", async () => {
		await atTable(async (table, ctx) => {
			await over(table, ctx);
			await render(table, ctx, "hms", { "hypermetric_stretch.target_bg": "0.3" });
			assert.deepEqual(
				backend.previews.map(({ body }) => (body.params as { target_bg: number }).target_bg),
				[0.2, 0.3],
			);
			const { hms } = await until(table.previews!, ({ hms }) => hms !== null, within("the preview", ctx));
			assert.deepEqual(
				hms?.facts.find(({ key }) => key === "logD"),
				{ key: "logD", value: "2.5" },
			);
			await render(table, ctx, "hms", { "hypermetric_stretch.target_bg": "0.4" });
			assert.equal(backend.previews.length, 3);
			assert.equal(table.draft!.value.edits["hypermetric_stretch.target_bg"], undefined);
		});
	});

	it("is computed one at a time, also for two tables, and what was overtaken not at all", async () => {
		let open = () => {};
		const held = new Promise<void>((resolve) => {
			open = resolve;
		});
		backend.previewHold = () => held;
		const second = await k.thingIn(k.pi);
		await atTable(async (table, ctx) => {
			await over(table, ctx);
			await k.holding(await personAt("Ben", "admin"), k.pi, second, async (other, otherCtx) => {
				await until(other.config!, ({ state }) => state === "ready", within("the config", otherCtx));
				await over(other, otherCtx);
				const tried = (value: string) => render(table, ctx, "hms", { "hypermetric_stretch.target_bg": value });
				const first = tried("0.21");
				while (backend.previewing.now === 0) await new Promise((done) => setTimeout(done, 5));
				const rest = [tried("0.22"), render(other, otherCtx, "bge"), tried("0.23")];
				await new Promise((done) => setTimeout(done, 100));
				open();
				const answers = await Promise.all([first, ...rest]);
				assert.deepEqual(
					answers.map(({ kind }) => kind),
					["done", "old", "done", "done"],
				);
			});
		});
		assert.equal(backend.previewing.most, 1);
		const targets = backend.previews.map(({ body }) => (body.params as { target_bg?: number }).target_bg);
		assert.ok(!targets.includes(0.22));
	});

	it("isn't computed of a run that is computed, and beside another one only when asked so", async () => {
		await atTable(async (table, ctx) => {
			await over(table, ctx);
			backend.runs.push({ ...runningRun("another"), modified: "2020-01-01T00:00:00Z" });
			await table.watchRun!({ run: { id: run.id, dir: run.dir } }, ctx);
			await table.askAgain!(ctx);
			await until(table.runs!, (runs) => runs.length === 2, within("the other run", ctx));
			assert.equal((await render(table, ctx, "hms")).kind, "beside");
			assert.equal(backend.previews.length, 0);
			assert.equal((await render(table, ctx, "hms", {}, true)).kind, "done");
			backend.begin(run, "BGE");
			await table.askAgain!(ctx);
			await until(table.monitor!, (monitor) => monitor?.state === "live", within("the resume", ctx));
			assert.equal((await render(table, ctx, "hms", {}, true)).kind, "own");
		});
	});

	it("tells a refusal in the backend's words, and refuses values that are none", async () => {
		backend.previewRefusal = "an invented bound";
		await atTable(async (table, ctx) => {
			await over(table, ctx);
			for (const status of [400, 422, 500]) {
				backend.refusal = status;
				const went = await render(table, ctx, "bge");
				assert.deepEqual(went, { kind: "refused", words: "an invented bound", id: "" }, String(status));
			}
			assert.equal(table.previews!.value.busy, "");
			await refused(render(table, ctx, "bge", { "bge.autobge.poly_degree": "9" }), "invalid", "valueRefused");
			await refused(render(table, ctx, "bge", { "pcc.k_max": "2" }), "invalid", "valueRefused");
			const sent = backend.previews.length;
			await backend.down();
			assert.equal((await render(table, ctx, "bge")).kind, "away");
			await backend.up();
			assert.equal(backend.previews.length, sent);
		});
	});

	it("is an Admin's of the Pi to ask for, and everyone's to look at", async () => {
		await atTable(async (table, ctx, id) => {
			await over(table, ctx);
			await render(table, ctx, "hms");
			await k.holding(await personAt("Ben", "editor"), k.pi, id, async (other, otherCtx) => {
				await until(other.previews!, ({ hms }) => hms !== null, within("the preview", otherCtx));
				await refused(render(other, otherCtx, "hms"), "forbidden", "onlyPiAdmin");
			});
		});
		assert.equal(backend.previews.length, 2);
	});
});
