// Which programs the backend's machine runs is for an owner of the Pi to say: nobody else writes them into the draft, and
// however a value got there, it isn't sent with a save or a resume until an owner let it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Caller,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, type PagePerson, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { isOwner } from "../admin.ts";
import { TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { programChanges, programsOf } from "../programs.ts";
import tableServer from "../server.ts";
import { FakeBackend, type FakeRun, finishedRun } from "./fake-backend.ts";
import { RESUME_SCHEMA } from "./fake-config.ts";

const BIN = "astrometry.astap_bin";
const DIR = "astrometry.astap_data_dir";

describe("what a text has run", () => {
	it("is read where the runner reads it, however the text writes it", () => {
		assert.deepEqual(programsOf("a: &a { astap_bin: /made-up/x }\nastrometry: *a\n"), {
			[BIN]: "/made-up/x",
			[DIR]: "",
		});
		assert.deepEqual(programsOf("astrometry:\n  astap_bin:\n  astap_data_dir: null\n"), { [BIN]: "", [DIR]: "" });
		// A key with a dot is another key to the runner.
		assert.equal(programsOf('"astrometry.astap_bin": /made-up/x\n')[BIN], "");
	});

	it("is named where it differs from the saved text, and held back unless an owner let it or it runs already", () => {
		const [saved, next] = [programsOf("{}"), programsOf("astrometry: { astap_bin: /made-up/x }")];
		const change = { key: BIN, value: "/made-up/x" };
		assert.deepEqual(programChanges(next, saved, {}), [{ ...change, confirmed: false }]);
		assert.deepEqual(programChanges(next, saved, { [BIN]: "/made-up/y" }), [{ ...change, confirmed: false }]);
		assert.deepEqual(programChanges(next, saved, { [BIN]: "/made-up/x" }), [{ ...change, confirmed: true }]);
		assert.deepEqual(programChanges(next, saved, {}, [next]), [{ ...change, confirmed: true }]);
		assert.deepEqual(programChanges(saved, saved, {}), []);
	});
});

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Table = Reference<typeof TableKind.contract>;
let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
let tables = 0;

describe("a program of the config", () => {
	beforeEach(async () => {
		run = finishedRun(`programs-${++tables}`);
		run.config = "bge:\n  method: auto\n";
		run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
		run.modified = run.modified.replace("2030-", "2020-");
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

	async function personAt(name: string, rung: "editor" | "admin" | "owner"): Promise<PagePerson> {
		const one = await k.person(name);
		if (rung !== "editor") await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
		if (rung === "owner") await k.things.setOwner({ person: one.person, owner: true }, context);
		return one;
	}
	async function at(
		rung: "editor" | "admin" | "owner",
		table: Awaited<ReturnType<typeof k.thingIn>>,
		work: (table: Table, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
	) {
		await k.holding(await personAt(`${rung}-${++tables}`, rung), k.pi, table, async (ref, ctx) => {
			await until(ref.config!, ({ state }) => state === "ready", within("the config", ctx));
			await until(ref.monitor!, (monitor) => (monitor?.phases.length ?? 0) > 0, within("the run", ctx));
			await work(ref, ctx);
		});
	}
	const hand = (path: string, typed: string | null) => ({ changes: [{ path, typed }], from: "hand" as const });
	const edits = (table: Table) => Object.keys(table.draft!.value.edits);
	const saves = () => backend.posts.filter(({ path }) => path === "/api/config/save");

	it("is written into the draft by an owner alone: not by an Editor, an Admin or an agent", async () => {
		const table = await k.thingIn(k.pi);
		for (const rung of ["editor", "admin"] as const) {
			await at(rung, table, async (ref, ctx) => {
				for (const path of [BIN, DIR]) {
					await refused(ref.editParams!(hand(path, "/made-up/x"), ctx), "forbidden", "onlyOwnerProgram");
				}
				await refused(
					ref.confirmProgram!({ path: BIN, value: "/made-up/x" }, ctx),
					"forbidden",
					"onlyOwnerProgram",
				);
				// What the saved config says, and taking a change back, start nothing else.
				await ref.editParams!(hand(BIN, ""), ctx);
				await ref.editParams!(hand(BIN, null), ctx);
				assert.deepEqual(edits(ref), []);
			});
		}
		// An agent has no tool to edit with; should one come, it is no person and no owner, whatever its role.
		const agent = { kind: "agent", session: ids.session("s1") } as unknown as Caller;
		assert.equal(await isOwner(agent, undefined as never), false);
		await at("owner", table, async (ref, ctx) => {
			await ref.editParams!(hand(BIN, "/made-up/x"), ctx);
			assert.deepEqual(edits(ref), [BIN]);
		});
	});

	it("that came with a run's or a preset's values isn't taken by others, and isn't sent for an owner unasked", async () => {
		run.config += "astrometry:\n  astap_bin: /made-up/of-the-run\n";
		const table = await k.thingIn(k.pi);
		await at("admin", table, async (ref, ctx) => {
			const loaded = await ref.loadValues!({ preset: null }, ctx);
			assert.deepEqual([loaded.programs, edits(ref).includes(BIN)], [[BIN], false]);
		});
		await at("owner", table, async (ref, ctx) => {
			await ref.loadValues!({ preset: null }, ctx);
			assert.ok(edits(ref).includes(BIN));
		});
		await at("admin", table, async (ref, ctx) => {
			const review = await ref.review!(ctx);
			const change = { key: BIN, value: "/made-up/of-the-run", confirmed: false };
			assert.deepEqual([review.kind, review.programs], ["unconfirmed", [change]]);
			assert.equal((await ref.saveConfig!({ rev: review.rev }, ctx)).kind, "unconfirmed");
			assert.equal(saves().length, 0);
			assert.ok(
				backend.posts.every(({ body }) => !String(body.yaml).includes("of-the-run")),
				"not even checked",
			);
		});
		await at("owner", table, async (ref, ctx) => {
			await ref.confirmProgram!({ path: BIN, value: "/made-up/of-the-run" }, ctx);
		});
		await at("admin", table, async (ref, ctx) => {
			const review = await ref.review!(ctx);
			assert.deepEqual([review.kind, review.programs.map(({ confirmed }) => confirmed)], ["ready", [true]]);
			assert.equal((await ref.saveConfig!({ rev: review.rev }, ctx)).kind, "saved");
		});
		assert.match(backend.config, /astap_bin: "?\/made-up\/of-the-run/);
	});

	it("isn't sent with a resume while no owner let it, and is named with the plan", async () => {
		const table = await k.thingIn(k.pi);
		await at("owner", table, async (ref, ctx) => {
			await ref.editParams!(hand(BIN, "/made-up/x"), ctx);
		});
		// Another backend's paths are another machine's: what was let is forgotten with the address.
		const wanted = { run: { id: run.id, dir: run.dir }, paths: [BIN], from: "ASTROMETRY" as const };
		const change = { key: BIN, value: "/made-up/x", confirmed: true };
		await at("admin", table, async (ref, ctx) => {
			const plan = await ref.planResume!(wanted, ctx);
			assert.deepEqual([plan.kind, plan.programs], ["ready", [change]]);
		});
		const elsewhere = await FakeBackend.start(run);
		try {
			await at("owner", table, async (ref, ctx) => {
				await ref.setAddress!({ address: elsewhere.address }, ctx);
				await ref.setAddress!({ address: "" }, ctx);
			});
		} finally {
			await elsewhere.down();
		}
		await at("admin", table, async (ref, ctx) => {
			const plan = await ref.planResume!(wanted, ctx);
			assert.deepEqual(
				[plan.kind, plan.obstacles.map(({ code, what }) => [code, what])],
				["blocked", [["program", `${BIN}: /made-up/x`]]],
			);
			assert.deepEqual(plan.programs, [{ ...change, confirmed: false }]);
			const started = await ref.startResume!({ ...wanted, token: "any", besideRun: false }, ctx);
			assert.equal(started.kind, "blocked");
		});
		assert.ok(backend.posts.every(({ body }) => body.dry_run === true || body.from_phase === undefined));
	});
});
