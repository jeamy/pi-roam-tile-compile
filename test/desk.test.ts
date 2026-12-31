// The desk on the server: the shared draft of the config, its way back to the backend without writing over anyone, the
// lights and their scan, and who may reach the machine.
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
import { ids, type KindServer, kindServer, type PagePerson, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { NO_FLAT } from "../config/flats.ts";
import { type TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { FakeBackend, finishedRun, runningRun, scanResult, USUAL } from "./fake-backend.ts";
import { CONFIG } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

type Table = Reference<typeof TableKind.contract>;
type Work = (table: Table, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
beforeEach(async () => {
	backend = await FakeBackend.start(finishedRun("night-1"));
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

/** A person who is `rung` at the Pi. */
async function personAt(name: string, rung: "editor" | "admin"): Promise<PagePerson> {
	const one = await k.person(name);
	if (rung === "admin") await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
	return one;
}

const hand = (path: string, typed: string | null) => ({ changes: [{ path, typed }], from: "hand" as const });
const ready = (table: Table, ctx: Ctx<PiRoamPrincipal>) =>
	until(table.config!, ({ state }) => state === "ready", within("the config", ctx));
const edits = (table: Table) =>
	Object.fromEntries(Object.entries(table.draft!.value.edits).map(([path, { json }]) => [path, json]));
const saves = () => backend.posts.filter(({ path }) => path === "/api/config/save");

/**
 * Lets `send` ask for something at `path`, leaves once the backend has it, and waits: by default longer than a table
 * without anyone stays. Answers what lets the backend answer.
 */
async function leaving(table: TableId, path: string, send: Work, ms = 22_000): Promise<() => void> {
	let answer = () => {};
	const held = new Promise<void>((done) => {
		answer = done;
	});
	await k.holding(await personAt("Ann", "admin"), k.pi, table, async (ref, ctx) => {
		let isThere = false;
		backend.hold = (one) => {
			if (one !== path) return undefined;
			isThere = true;
			return held;
		};
		await send(ref, ctx);
		while (!isThere) await new Promise((done) => setTimeout(done, 5));
	});
	// The desk goes some seconds after those that hold it, and they after the table.
	await new Promise((done) => setTimeout(done, ms));
	return answer;
}

/** A new table held by an Admin of the Pi, its config read. */
async function atTable(work: Work, rung: "editor" | "admin" = "admin"): Promise<TableId> {
	const table = await k.thingIn(k.pi);
	const ann = await personAt("Ann", rung);
	await k.holding(ann, k.pi, table, async (ref, ctx) => {
		await ready(ref, ctx);
		await until(ref.connection!, ({ state }) => state === "online", within("the runs", ctx));
		await work(ref, ctx);
	});
	return table;
}

describe("the draft", () => {
	it("holds the changes alone, each refused that the schema doesn't allow", async () => {
		await atTable(async (table, ctx) => {
			const { params } = await table.catalog!(ctx);
			assert.equal(params.length, 29);
			assert.equal(params.find(({ path }) => path === "pcc.k_max")?.fallback, "3.5", "the runner's default");
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			assert.deepEqual(edits(table), { "registration.star_topk": "120" });
			await refused(table.editParams!(hand("registration.star_topk", "2"), ctx), "invalid", "valueRefused");
			await refused(table.editParams!(hand("bge.sample_quantile", "1"), ctx), "invalid", "valueRefused");
			await refused(table.editParams!(hand("registration.nowhere", "1"), ctx), "invalid", "valueRefused");
			await table.editParams!(hand("registration.star_topk", "80"), ctx);
			assert.deepEqual(edits(table), {}, "back at what the file says");
			assert.deepEqual(table.config!.value.unknown, ["registration.legacy_key"]);
		}, "editor");
	});

	it("takes in what two people change at the same time, and shows both the same", async () => {
		const table = await k.thingIn(k.pi);
		const { held } = await k.holders([await personAt("Ann", "editor"), await personAt("Ben", "editor")], k.pi, table);
		for (const { ref, ctx } of held) await ready(ref, ctx);
		const [ann, ben] = held;
		await Promise.all([
			ann!.ref.editParams!(hand("registration.star_topk", "120"), ann!.ctx),
			ben!.ref.editParams!(hand("pcc.k_max", "2,4"), ben!.ctx),
			ann!.ref.editParams!(hand("bge.method", "classic"), ann!.ctx),
			ben!.ref.editParams!(hand("registration.allow_rotation", "true"), ben!.ctx),
		]);
		for (const { ref, ctx } of held) {
			await until(ref.draft!, ({ edits }) => Object.keys(edits).length === 4, within("all changes", ctx));
		}
		await ann!.ref.editParams!(hand("bge.method", null), ann!.ctx);
		await until(ben!.ref.draft!, ({ edits }) => Object.keys(edits).length === 3, within("one taken back", ben!.ctx));
	});

	it("is there again after a restart, and gone when it is cleared", async () => {
		const table = await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			await table.setLights!({ object: "Invented 1" }, ctx);
		});
		await k.reload();
		await k.holding(await personAt("Ben", "editor"), k.pi, table, async (ref, ctx) => {
			await until(ref.draft!, ({ edits }) => "registration.star_topk" in edits, within("the draft", ctx));
			assert.equal(ref.lights!.value.object, "Invented 1");
			await ready(ref, ctx);
			await ref.clearDraft!(ctx);
			assert.deepEqual(edits(ref), {});
		});
	});

	it("takes a situation's values, takes them back with it, and leaves to people what two disagree on", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.reject_cc_min_abs", "0.4"), ctx);
			await table.setSituation!({ situation: "altaz", on: true }, ctx);
			// `transform_model` is what the file says anyway; paths the schema lacks are left out.
			assert.deepEqual(edits(table), {
				"registration.reject_cc_min_abs": "0.4",
				"registration.star_topk": "180",
				"registration.allow_rotation": "true",
			});
			await table.setSituation!({ situation: "lowSignal", on: true }, ctx);
			assert.equal(edits(table)["registration.star_topk"], undefined, "180 or 250: nobody chose");
			assert.equal(edits(table)["registration.reject_cc_min_abs"], "0.4", "a person's own value stays");
			await table.setSituation!({ situation: "altaz", on: false }, ctx);
			assert.equal(edits(table)["registration.star_topk"], "250");
			assert.equal(edits(table)["registration.allow_rotation"], undefined);
		});
	});

	it("takes a preset's or the shown run's values in as changes, and names the keys it left out", async () => {
		await atTable(async (table, ctx) => {
			const loaded = await table.loadValues!({ preset: "wide.yaml" }, ctx);
			assert.deepEqual(loaded, { changed: 2, unknown: ["bge.gone_key"], programs: [] });
			assert.deepEqual(edits(table), { "registration.star_topk": "200", "bge.method": '"autobge"' });
			await until(table.config!, ({ run }) => run?.name === "night-1", within("the run's config", ctx));
			await table.loadValues!({ preset: null }, ctx);
			assert.equal(edits(table)["registration.star_topk"], "105");
			await refused(table.loadValues!({ preset: "/etc/passwd" }, ctx), "invalid", "valuesNotRead");
			assert.deepEqual(saves(), []);
		});
	});
});

describe("a save", () => {
	it("writes the changed values alone, names the text it was made from, and leaves the draft empty", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			await table.editParams!(hand("pcc.k_max", "2.40"), ctx);
			const review = await table.review!(ctx);
			assert.equal(review.kind, "ready");
			assert.deepEqual(review.changes, [
				{ key: "pcc.k_max", before: "3.5", after: "2.4" },
				{ key: "registration.star_topk", before: "80", after: "120" },
			]);
			assert.deepEqual(saves(), [], "a look saves nothing");
			assert.equal((await table.saveConfig!({ rev: review.rev }, ctx)).kind, "saved");
			assert.equal(backend.config, `${CONFIG.replace("star_topk: 80 ", "star_topk: 120 ")}pcc:\n  k_max: 2.40\n`);
			assert.match(String(saves()[0]?.body.expected_source_sha256), /^sha256:/);
			assert.deepEqual(edits(table), {});
			await until(table.config!, ({ values }) => values["pcc.k_max"] === "2.4", within("the saved value", ctx));
			assert.equal((await table.review!(ctx)).kind, "nothing");
		});
	});

	it("loses nothing when someone else saved meanwhile: it stops, shows theirs, and goes on from there", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			await table.editParams!(hand("bge.method", "classic"), ctx);
			const { rev } = await table.review!(ctx);
			const theirs = CONFIG.replace("star_topk: 80", "star_topk: 99").replace("use_dark: false", "use_dark: true");
			backend.config = theirs;
			assert.equal((await table.saveConfig!({ rev }, ctx)).kind, "foreign");
			assert.equal(backend.config, theirs);
			assert.equal(Object.keys(edits(table)).length, 2);
			await until(table.config!, ({ foreign }) => foreign?.length === 2, within("their changes", ctx));
			assert.deepEqual(table.config!.value.foreign, [
				{ key: "calibration.use_dark", before: "false", after: "true" },
				{ key: "registration.star_topk", before: "80", after: "99" },
			]);
			assert.equal((await table.review!(ctx)).kind, "foreign");
			// Theirs for the stars, mine for the rest.
			await table.rebase!({ theirs: ["registration.star_topk"] }, ctx);
			const again = await table.review!(ctx);
			assert.deepEqual(again.changes, [{ key: "bge.method", before: '"auto"', after: '"classic"' }]);
			assert.equal((await table.saveConfig!({ rev: again.rev }, ctx)).kind, "saved");
			assert.equal(backend.config, theirs.replace("method: auto", 'method: "classic"'));
		});
	});

	it("is stopped by the backend's 409 when the other save comes between the look and the save", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = await table.review!(ctx);
			const theirs = CONFIG.replace("use_dark: false", "use_dark: true");
			backend.instead.set("/api/config/save", () => {
				backend.instead.clear();
				backend.config = theirs;
				return USUAL;
			});
			assert.equal((await table.saveConfig!({ rev }, ctx)).kind, "foreign");
			assert.equal(backend.config, theirs);
			assert.deepEqual(edits(table), { "registration.star_topk": "120" });
		});
	});

	it("shows early that someone else saved, before anyone presses", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			backend.config = CONFIG.replace("use_dark: false", "use_dark: true");
			await table.askAgain!(ctx);
			await until(table.config!, ({ foreign }) => foreign !== null, within("their change", ctx));
			// A change of the comments alone is none.
			backend.config = `${CONFIG}# a note\n`;
			await table.askAgain!(ctx);
			await until(table.config!, ({ foreign }) => foreign === null, within("no conflict", ctx));
		});
	});

	it("isn't sent twice when its answer is lost: the file says whether it was carried out", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = await table.review!(ctx);
			backend.onSave = "lose";
			assert.equal((await table.saveConfig!({ rev }, ctx)).kind, "notSaved");
			assert.deepEqual(edits(table), { "registration.star_topk": "120" });
			backend.onSave = "vanish";
			assert.equal((await table.saveConfig!({ rev }, ctx)).kind, "saved");
			assert.equal(saves().length, 2);
			assert.deepEqual(edits(table), {});
		});
	});

	it("is known as the table's own when the page closed before the answer", async () => {
		const table = await k.thingIn(k.pi);
		const ann = await personAt("Ann", "admin");
		backend.onSave = "late";
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await ready(ref, ctx);
			await ref.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = await ref.review!(ctx);
			void ref.saveConfig!({ rev }, ctx).catch(() => {});
			while (saves().length === 0) await new Promise((done) => setTimeout(done, 5));
		});
		await new Promise((done) => setTimeout(done, 600));
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await until(ref.config!, ({ values }) => values["registration.star_topk"] === "120", within("the save", ctx));
			assert.equal(ref.config!.value.foreign, null);
			assert.deepEqual(edits(ref), {});
		});
	});

	for (const how of ["save", "refuse"] as const) {
		it(`is seen through although everyone left, and the table opens meanwhile (${how})`, async () => {
			const table = await k.thingIn(k.pi);
			let sent = "";
			const answer = await leaving(table, "/api/config/save", async (ref, ctx) => {
				await ready(ref, ctx);
				await ref.editParams!(hand("registration.star_topk", "120"), ctx);
				const { rev } = await ref.review!(ctx);
				if (how === "refuse") backend.onSave = "refuse";
				void ref.saveConfig!({ rev }, ctx).catch(() => {});
			});
			await k.holding(await personAt("Ben", "admin"), k.pi, table, async (ref, ctx) => {
				await ready(ref, ctx);
				// Nothing is called saved while nobody knows.
				assert.deepEqual(edits(ref), { "registration.star_topk": "120" });
				assert.equal(ref.config!.value.values["registration.star_topk"], "80");
				answer();
				if (how === "save") {
					await until(ref.draft!, ({ edits }) => Object.keys(edits).length === 0, within("the save", ctx));
					assert.equal(ref.config!.value.values["registration.star_topk"], "120");
					assert.equal(ref.config!.value.foreign, null);
					return;
				}
				while (saves().length === 0) await new Promise((done) => setTimeout(done, 5));
				await new Promise((done) => setTimeout(done, 300));
				assert.deepEqual(edits(ref), { "registration.star_topk": "120" }, "it stays to be saved");
				// The no was noted: the same text saved by someone else is theirs.
				sent = String(saves()[0]!.body.yaml);
				await ref.editParams!(hand("registration.star_topk", null), ctx);
				await ref.editParams!(hand("pcc.k_max", "2"), ctx);
				backend.config = sent;
				await ref.askAgain!(ctx);
				await until(ref.config!, ({ foreign }) => foreign?.length === 1, within("their change", ctx));
			});
			assert.equal(saves().length, 1);
		});
	}

	it("is told by the backend it was sent to, not by the one the table asks since", async () => {
		const other = await FakeBackend.start(finishedRun("elsewhere"));
		try {
			const table = await k.thingIn(k.pi);
			const ann = await personAt("Ann", "admin");
			await k.things.setOwner({ person: ann.person, owner: true }, context);
			await k.holding(ann, k.pi, table, async (ref, ctx) => {
				await ready(ref, ctx);
				await ref.editParams!(hand("registration.star_topk", "120"), ctx);
				const { rev } = await ref.review!(ctx);
				backend.onSave = "lose";
				backend.hold = async (path) => {
					if (path !== "/api/config/save") return;
					// The very text it is about, at the other one.
					other.config = backend.config.replace("star_topk: 80", "star_topk: 120");
					await ref.setAddress!({ address: other.address }, ctx);
					await until(ref.config!, ({ values }) => values["registration.star_topk"] === "120", within("it", ctx));
				};
				assert.equal((await ref.saveConfig!({ rev }, ctx)).kind, "notSaved");
			});
			assert.deepEqual([backend.config.includes("120"), other.posts], [false, []]);
		} finally {
			await other.down();
		}
	});

	it("is known as the table's own when neither the answer nor the file could be read, also after a restart", async () => {
		const table = await k.thingIn(k.pi);
		const ann = await personAt("Ann", "admin");
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await ready(ref, ctx);
			await ref.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = await ref.review!(ctx);
			backend.onSave = "vanish";
			backend.instead.set("/api/config/save", () => {
				backend.instead.set("/api/config/current", (_request, response) => response.destroy());
				return USUAL;
			});
			assert.equal((await ref.saveConfig!({ rev }, ctx)).kind, "unclear");
			await ref.editParams!(hand("pcc.k_max", "2"), ctx);
		});
		await k.reload();
		backend.instead.clear();
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await ready(ref, ctx);
			assert.equal(ref.config!.value.foreign, null);
			assert.deepEqual(edits(ref), { "pcc.k_max": "2" }, "what was changed since stays");
			// Someone else's save after ours is one.
			backend.config = backend.config.replace("use_dark: false", "use_dark: true");
			await ref.askAgain!(ctx);
			await until(ref.config!, ({ foreign }) => foreign?.length === 1, within("their change", ctx));
		});
	});

	it("is told from another one that follows it at once", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = await table.review!(ctx);
			backend.instead.set("/api/config/current", () => {
				// The first read after the save: someone else was faster.
				if (backend.config.includes("120"))
					backend.config = backend.config.replace("use_dark: false", "use_dark: true");
				return USUAL;
			});
			assert.equal((await table.saveConfig!({ rev }, ctx)).kind, "saved");
			await table.editParams!(hand("pcc.k_max", "2"), ctx);
			assert.deepEqual(edits(table), { "pcc.k_max": "2" });
			await until(table.config!, ({ foreign }) => foreign === null, within("no own change among theirs", ctx));
		});
	});

	it("is forgotten once refused: the same text saved by someone else is theirs", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = await table.review!(ctx);
			backend.onSave = "refuse";
			assert.equal((await table.saveConfig!({ rev }, ctx)).kind, "notSaved");
			const sent = String(saves()[0]!.body.yaml);
			await table.editParams!(
				{
					changes: [...hand("pcc.k_max", "2").changes, { path: "registration.star_topk", typed: null }],
					from: "hand",
				},
				ctx,
			);
			backend.config = sent;
			await table.askAgain!(ctx);
			await until(table.config!, ({ foreign }) => foreign?.length === 1, within("their change", ctx));
			assert.deepEqual(edits(table), { "pcc.k_max": "2" });
		});
	});

	it("is forgotten once the draft goes on from another version: going back to it is a change of theirs", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = await table.review!(ctx);
			backend.onSave = "vanish";
			backend.instead.set("/api/config/save", () => {
				backend.instead.set("/api/config/current", (_request, response) => response.destroy());
				return USUAL;
			});
			assert.equal((await table.saveConfig!({ rev }, ctx)).kind, "unclear");
			const sent = backend.config;
			backend.config = sent.replace("use_dark: false", "use_dark: true");
			backend.instead.clear();
			await table.askAgain!(ctx);
			await until(table.config!, ({ foreign }) => foreign !== null, within("the other version", ctx));
			await table.rebase!({ theirs: [] }, ctx);
			await table.editParams!(hand("pcc.k_max", "2"), ctx);
			assert.equal(table.config!.value.foreign, null);
			backend.config = sent;
			await table.askAgain!(ctx);
			await until(table.config!, ({ foreign }) => foreign?.length === 1, within("their way back", ctx));
			assert.deepEqual(edits(table), { "pcc.k_max": "2" });
		});
	});

	it("says which value the file can't take, and why", async () => {
		backend.config = `stars: &stars 80\n${CONFIG.replace("star_topk: 80 ", "star_topk: *stars ")}`;
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			const review = await table.review!(ctx);
			assert.equal(review.kind, "unwritable");
			assert.deepEqual(review.blocked, { path: "registration.star_topk", why: "alias" });
			assert.deepEqual(saves(), []);
		});
	});

	it("isn't made of a draft someone changed since it was looked at, or of one with errors", async () => {
		await atTable(async (table, ctx) => {
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = await table.review!(ctx);
			await table.editParams!(hand("pcc.k_max", "2"), ctx);
			assert.equal((await table.saveConfig!({ rev }, ctx)).kind, "moved");
			backend.check = {
				ok: false,
				errors: ["an invented error"],
				warnings: ["an invented warning"],
				path_issues: [{ key: "calibration.dark_master", configured: "/gone.fits", message: "not found" }],
			};
			const review = await table.review!(ctx);
			assert.equal(review.kind, "invalid");
			assert.deepEqual(review.errors, ["an invented error"]);
			assert.deepEqual(review.pathIssues, ["calibration.dark_master: /gone.fits: not found"]);
			assert.equal((await table.saveConfig!({ rev: review.rev }, ctx)).kind, "invalid");
			backend.check = { ok: true, errors: [], warnings: [], path_issues: [] };
			backend.onSave = "refuse";
			const no = await table.saveConfig!({ rev: review.rev }, ctx);
			assert.deepEqual([no.kind, no.errors], ["notSaved", ["invented no"]]);
			assert.equal(backend.config, CONFIG);
		});
	});
});

/** The folder most scans here are of. */
const LIGHTS = ["/made-up/lights"];

describe("a scan of the lights", () => {
	it("is noted although everyone left before the backend named its job", async () => {
		const table = await k.thingIn(k.pi);
		const answer = await leaving(
			table,
			"/api/scan",
			async (ref, ctx) => {
				await ready(ref, ctx);
				await until(ref.connection!, ({ state }) => state === "online", within("the runs", ctx));
				await ref.setLights!({ input: LIGHTS[0]! }, ctx);
				void ref.scanLights!({ folders: LIGHTS, besideRun: false }, ctx).catch(() => {});
				// The backend is waited for 20 s at most.
			},
			11_500,
		);
		await k.holding(await personAt("Ben", "admin"), k.pi, table, async (ref, ctx) => {
			await ready(ref, ctx);
			assert.equal(ref.scan!.value.state, "unclear");
			await refused(ref.scanLights!({ folders: LIGHTS, besideRun: false }, ctx), "invalid", "scanGoesOn");
			answer();
			await until(ref.scan!, ({ state }) => state === "running", within("the job", ctx));
		});
	});

	it("isn't noted at a table that asks another backend since", async () => {
		const other = await FakeBackend.start(finishedRun("elsewhere"));
		try {
			const table = await k.thingIn(k.pi);
			const ann = await personAt("Ann", "admin");
			await k.things.setOwner({ person: ann.person, owner: true }, context);
			await k.holding(ann, k.pi, table, async (ref, ctx) => {
				await ready(ref, ctx);
				await until(ref.connection!, ({ state }) => state === "online", within("the runs", ctx));
				await ref.setLights!({ input: LIGHTS[0]! }, ctx);
				backend.hold = async (path) => {
					if (path === "/api/scan") await ref.setAddress!({ address: other.address }, ctx);
				};
				await ref.scanLights!({ folders: LIGHTS, besideRun: false }, ctx);
				assert.equal(ref.scan!.value.state, "none");
			});
		} finally {
			await other.down();
		}
	});

	const finish = (id: string, result: object, state = "ok") =>
		backend.jobs.set(id, { type: "scan", state, data: { result } });

	it("asks what the backend reads, and takes the result of its own job alone", async () => {
		await atTable(async (table, ctx) => {
			await refused(table.scanLights!({ folders: LIGHTS, besideRun: false }, ctx), "invalid", "noInput");
			await table.setLights!({ input: "/made-up/lights", object: "Invented 1", framesMin: 20 }, ctx);
			await table.scanLights!({ folders: LIGHTS, besideRun: false }, ctx);
			assert.deepEqual(backend.posts.at(-1)?.body, {
				input_dir: "/made-up/lights",
				object_name: "Invented 1",
				frames_min: 20,
				with_checksums: false,
			});
			await refused(table.scanLights!({ folders: LIGHTS, besideRun: false }, ctx), "invalid", "scanGoesOn");
			// Someone else's, later one: its result isn't ours.
			finish("job_other", { ...scanResult("/made-up/other"), frames_detected: 7 });
			finish("job_1", scanResult("/made-up/lights"));
			await until(table.scan!, ({ state }) => state === "done", within("the result", ctx));
			const { result } = table.scan!.value;
			assert.deepEqual([result?.frames, result?.bayer, result?.width], [40, "RGGB", 1000]);
			assert.deepEqual(result?.exposure, { low: 5, high: 5 });
			assert.equal(result?.temperature, null, "no header names one");
			assert.equal(result?.namedGain, null, "and no name a gain");
			assert.equal(result?.namedExposure, 5);
			assert.ok(backend.asked.every((request) => !request.includes("/api/scan/latest")));
		});
	});

	it("asks first while a run goes on", async () => {
		backend.runs.unshift(runningRun("night-2"));
		await atTable(async (table, ctx) => {
			await table.setLights!({ input: "/made-up/lights" }, ctx);
			await until(table.runs!, (runs) => runs.length === 2, within("the runs", ctx));
			await refused(table.scanLights!({ folders: LIGHTS, besideRun: false }, ctx), "invalid", "runGoesOn");
			assert.deepEqual(backend.posts, []);
			await table.scanLights!({ folders: LIGHTS, besideRun: true }, ctx);
			assert.equal(backend.posts.length, 1);
		});
	});

	it("asks first too while it isn't known whether a run goes on", async () => {
		backend.instead.set("/api/runs", (_request, response) => response.writeHead(500).end());
		const table = await k.thingIn(k.pi);
		await k.holding(await personAt("Ann", "admin"), k.pi, table, async (ref, ctx) => {
			await ready(ref, ctx);
			await ref.setLights!({ input: "/made-up/lights" }, ctx);
			await refused(ref.scanLights!({ folders: LIGHTS, besideRun: false }, ctx), "invalid", "runsUnknown");
			assert.deepEqual(backend.posts, []);
			await ref.scanLights!({ folders: LIGHTS, besideRun: true }, ctx);
			assert.equal(backend.posts.length, 1);
		});
	});

	it("isn't made of another folder than the one the person saw", async () => {
		await atTable(async (table, ctx) => {
			await table.setLights!({ input: "/made-up/other" }, ctx);
			await refused(table.scanLights!({ folders: LIGHTS, besideRun: false }, ctx), "invalid", "foldersChanged");
			assert.deepEqual(backend.posts, []);
		});
	});

	it("scans a folder per filter for monochrome lights, and says when the backend forgot it", async () => {
		await atTable(async (table, ctx) => {
			await table.setLights!({ input: "/made-up/lights" }, ctx);
			await Promise.all([table.addFilter!(ctx), table.addFilter!(ctx), table.addFilter!(ctx)]);
			const [first, second, third] = table.lights!.value.filters;
			await Promise.all([
				table.setFilter!({ id: first!.id, name: "Ha" }, ctx),
				table.setFilter!({ id: first!.id, folder: "/made-up/ha" }, ctx),
				table.setFilter!({ id: second!.id, name: "L", pattern: "L_*.fits" }, ctx),
				table.removeFilter!({ id: third!.id }, ctx),
			]);
			assert.deepEqual(
				table.lights!.value.filters.map(({ id: _id, ...filter }) => filter),
				[
					{ name: "Ha", folder: "/made-up/ha", pattern: "", flat: NO_FLAT },
					{ name: "L", folder: "", pattern: "L_*.fits", flat: NO_FLAT },
				],
			);
			await table.editParams!(hand("data.color_mode", "MONO"), ctx);
			await table.scanLights!({ folders: ["/made-up/ha", "/made-up/lights"], besideRun: false }, ctx);
			assert.deepEqual(backend.posts.at(-1)?.body.input_dirs, ["/made-up/ha", "/made-up/lights"]);
			backend.jobs.clear();
			await until(table.scan!, ({ state }) => state === "lost", within("the loss", ctx));
		});
	});

	it("is given up when its state can't be read though the backend answers, and only then", async () => {
		await atTable(async (table, ctx) => {
			await table.setLights!({ input: "/made-up/lights" }, ctx);
			await table.scanLights!({ folders: LIGHTS, besideRun: false }, ctx);
			await backend.down();
			await new Promise((done) => setTimeout(done, 9000));
			assert.equal(table.scan!.value.state, "running", "a backend that is away says nothing about the scan");
			await backend.up();
			backend.instead.set("/api/jobs/job_1", (_request, response) => response.writeHead(500).end());
			await until(table.scan!, ({ state }) => state === "lost", within("the end", ctx));
			backend.instead.clear();
			await table.scanLights!({ folders: LIGHTS, besideRun: false }, ctx);
			await until(table.scan!, ({ state }) => state === "running", within("a new scan", ctx));
		});
	});

	it("isn't sent again when its answer is lost", async () => {
		await atTable(async (table, ctx) => {
			await table.setLights!({ input: "/made-up/lights" }, ctx);
			backend.instead.set("/api/scan", (_request, response) => response.destroy());
			await table.scanLights!({ folders: LIGHTS, besideRun: false }, ctx);
			assert.equal(table.scan!.value.state, "unclear");
			assert.equal(backend.asked.filter((request) => request === "POST /api/scan").length, 1);
		});
	});
});

describe("the machine behind the table", () => {
	it("is an Admin's of the Pi: not an Editor's, nor an Admin's of a place of their own", async () => {
		const ben = await personAt("Ben", "editor");
		const below = await k.workspace(ids.session("s1"));
		await k.role(below, below, { kind: "person", person: ben.person }, "admin");
		const own = await k.thingIn(below);
		await k.role(below, own, { kind: "person", person: ben.person }, "admin");
		await k.holding(ben, below, own, async (table, ctx) => {
			await ready(table, ctx);
			await table.setLights!({ input: "/made-up/lights" }, ctx);
			await table.editParams!(hand("registration.star_topk", "120"), ctx);
			const { rev } = table.draft!.value;
			await refused(table.browse!({ path: null, files: false }, ctx), "forbidden", "onlyPiAdmin");
			await refused(table.scanLights!({ folders: LIGHTS, besideRun: true }, ctx), "forbidden", "onlyPiAdmin");
			await refused(table.review!(ctx), "forbidden", "onlyPiAdmin");
			await refused(table.saveConfig!({ rev }, ctx), "forbidden", "onlyPiAdmin");
			assert.deepEqual(backend.posts, []);
			assert.ok(backend.asked.every((request) => !request.includes("/api/fs/")));
		});
	});

	it("shows its folders as far as the backend may read them", async () => {
		await atTable(async (table, ctx) => {
			const top = await table.browse!({ path: null, files: false }, ctx);
			assert.deepEqual(top.items, [{ name: "/made-up", path: "/made-up", folder: true }]);
			const darks = await table.browse!({ path: "/made-up/darks", files: true }, ctx);
			assert.deepEqual([darks.items[0]?.folder, darks.parent], [false, "/made-up"]);
			assert.equal((await table.browse!({ path: "/elsewhere", files: false }, ctx)).kind, "denied");
		});
	});
});

describe("the help texts", () => {
	it("come from the backend when they are asked for, once for everyone, and are none when it has none", async () => {
		await atTable(async (table, ctx) => {
			const help = await table.help!({ language: "de" }, ctx);
			assert.equal(help["registration.star_topk"]?.label, "Invented stars");
			assert.equal(Object.keys(help).length, 2);
			await table.help!({ language: "de" }, ctx);
			assert.equal(backend.asked.filter((request) => request.includes("/ui/i18n/")).length, 1);
			backend.help = undefined;
			assert.deepEqual(await table.help!({ language: "en" }, ctx), {});
		});
	});
});

it("has no way to start, stop, resume or delete, and never uses the calls that save unguarded", async () => {
	assert.ok(!["start", "stop", "resume", "deleteRun"].some((name) => name in TableKind.contract));
	await atTable(async (table, ctx) => {
		await table.editParams!(hand("registration.star_topk", "120"), ctx);
		const { rev } = await table.review!(ctx);
		await table.saveConfig!({ rev }, ctx);
	});
	const allowed = ["/api/config/validate", "/api/config/save", "/api/scan"];
	assert.ok(backend.posts.every(({ path }) => allowed.includes(path)));
	assert.ok(saves().every(({ body }) => typeof body.expected_source_sha256 === "string"));
});

describe("the live editor", () => {
	const opened = (table: Table, ctx: Ctx<PiRoamPrincipal>) =>
		until(table.monitor!, (monitor) => monitor?.picture != null, within("the result", ctx));
	const step = { type: "contrast", params: '{"amount":0.2}' };

	it("is an Admin's of the Pi, as each step writes into the run's folder; everyone else sees it", async () => {
		await atTable(async (table, ctx) => {
			await opened(table, ctx);
			await refused(table.editorOrder!({ order: { kind: "open", sure: true } }, ctx), "forbidden", "onlyPiAdmin");
			await refused(table.editorPreview!({ seen: "", step }, ctx), "forbidden", "onlyPiAdmin");
			await refused(table.editorSuggest!({ seen: "", command: "levels" }, ctx), "forbidden", "onlyPiAdmin");
			assert.equal(table.editor!.value.phase, "closed");
			assert.deepEqual(backend.posts, []);
		}, "editor");
	});

	it("keeps its steps over a restart, and shows both people the same", async () => {
		const table = await atTable(async (table, ctx) => {
			await opened(table, ctx);
			assert.equal((await table.editorOrder!({ order: { kind: "open", sure: true } }, ctx)).kind, "done");
			await until(table.editor!, ({ phase }) => phase === "open", within("the editor", ctx));
			const seen = table.editor!.value.picture;
			assert.equal((await table.editorOrder!({ order: { kind: "apply", seen, step } }, ctx)).kind, "done");
			await until(table.editor!, ({ steps }) => steps.length === 1, within("the step", ctx));
		});
		await k.reload();
		// Nobody is at it: its session is ended.
		const end = Date.now() + 5000;
		while (backend.editor.sessions.size > 0 && Date.now() < end) await new Promise((done) => setTimeout(done, 20));
		assert.equal(backend.editor.sessions.size, 0);
		const { held } = await k.holders([await personAt("Ben", "editor"), await personAt("Cem", "admin")], k.pi, table);
		for (const { ref, ctx } of held) {
			await until(ref.editor!, ({ steps, busy }) => steps.length === 1 && busy === "", within("the steps", ctx));
			assert.deepEqual([ref.editor!.value.phase, ref.editor!.value.steps], ["paused", [step]]);
		}
	});

	it("sends no picture through the table's state", async () => {
		await atTable(async (table, ctx) => {
			await opened(table, ctx);
			await table.editorOrder!({ order: { kind: "open", sure: true } }, ctx);
			await until(table.editor!, ({ picture }) => picture !== "", within("the picture", ctx));
			assert.ok(JSON.stringify(table.editor!.value).length < 1000);
		});
	});
});
