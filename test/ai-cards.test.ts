// Cards of the AI that start, resume or stop a run, on the server: what is sent goes by the table's own way and never by
// the card's, a card counts once in the whole Pi, and one that isn't open any more sends nothing.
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
import { type KindServer, kindServer, type PagePerson, within } from "@earendil-works/pi-roam/v1/testing";
import { AiTalk } from "../ai/own.ts";
import { type TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { actionCard, cardId, type Message, talkId } from "./fake-ai.ts";
import { FakeBackend, type FakeRun, finishedRun } from "./fake-backend.ts";
import { RESUME_SCHEMA } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LIGHTS = "/made-up/lights";
type Table = Reference<typeof TableKind.contract>;
type At = Ctx<PiRoamPrincipal>;
type Held = { readonly table: Table; readonly ctx: At; readonly id: TableId };

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let run: FakeRun;
let nights = 0;
const night = () => {
	const one = finishedRun(`card-${++nights}`);
	one.events = JSON.parse(JSON.stringify(one.events).replaceAll("2030-", "2020-"));
	one.modified = one.modified.replace("2030-", "2020-");
	return one;
};
const made = async (...runs: FakeRun[]) => {
	const one = await FakeBackend.start(...runs);
	one.schema = RESUME_SCHEMA;
	one.folders[LIGHTS] = Array.from({ length: 40 }, (_, n) => ({ name: `light_${n}.fits`, type: "file" as const }));
	return one;
};
beforeEach(async () => {
	run = night();
	backend = await made(run);
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context);
});
afterEach(async () => {
	assert.ok(
		backend.ai.calls.every(({ call }) => !call.endsWith("/anwenden")),
		"the backend is never asked to carry one out",
	);
	await k.close();
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function admin(name: string): Promise<PagePerson> {
	const one = await k.person(name);
	await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
	return one;
}
async function ready({ table, ctx }: Held): Promise<void> {
	await until(table.config!, ({ state }) => state === "ready", within("the config", ctx));
	await until(table.monitor!, (monitor) => monitor !== null, within("the run", ctx));
	await until(table.protocol!, (protocol) => protocol !== null, within("the log", ctx));
	await table.setLights!({ input: LIGHTS, runName: "Night" }, ctx);
}
async function atTable(work: (held: Held) => Promise<void>, who?: PagePerson): Promise<void> {
	const id = await k.thingIn(k.pi);
	await k.holding(who ?? (await admin("Ann")), k.pi, id, async (table, ctx) => {
		await ready({ table, ctx, id });
		await work({ table, ctx, id });
	});
}
const put = (n: number, tool: string, args: Message, state = "wartet") => {
	backend.ai.put(actionCard(n, tool, args), state);
	return cardId(n);
};
const resumeCard = (more: Message = {}, state?: string) =>
	put(1, "tc_lauf_fortsetzen", { lauf: run.id, ab_phase: "PCC", ...more }, state);
const startCard = (state?: string) => put(2, "tc_lauf_starten", { eingabe_ordner: [LIGHTS] }, state);
const stateOf = (card: string) => backend.ai.cards.get(card)?.state;
const refOf = ({ id, dir }: FakeRun) => ({ id, dir });

async function resume({ table, ctx }: Held, card: string, of = run) {
	const wanted = { run: refOf(of), paths: [], from: "PCC" as const };
	const { token } = await table.planResume!(wanted, ctx);
	return table.startResume!({ ...wanted, token: token || "none", besideRun: true, card }, ctx);
}
async function start({ table, ctx }: Held, card: string) {
	const wanted = { config: "saved" as const, filter: "" };
	const { token } = await table.planStart!(wanted, ctx);
	return table.startRun!({ ...wanted, token: token || "none", besideRun: true, card }, ctx);
}
/** The AI's conversation of the table, which holds `card`, as it shows there. */
async function talkWith({ ctx, id }: Held, card: string) {
	const stored = talkId(7);
	backend.ai.store(stored, "Cards", [{ ask: "And now?", answer: [{ typ: "text", text: "This." }] }]);
	Object.assign(backend.ai.talks.get(stored)!, { karten: [backend.ai.cards.get(card)!.card] });
	const ai = await ctx.get(AiTalk, { pi: k.pi, workspace: k.pi, table: id });
	await ai.open({ conversation: stored }, ctx);
	const shows = (state: string) =>
		until(ai.talk, ({ cards }) => cards[0]?.state === state, within(`the card as ${state}`, ctx));
	return { ai, shows };
}

describe("a card", () => {
	it("to resume a run is dismissed once the resume was sent by the table's own way", async () => {
		const card = resumeCard();
		await atTable(async (held) => {
			const { shows } = await talkWith(held, card);
			await shows("waiting");
			assert.deepEqual(await resume(held, card), { kind: "started", words: "", card: "dismissed" });
			await shows("dismissed");
		});
		assert.equal(backend.resumes.length, 1);
		assert.equal(backend.resumes[0]?.body.from_phase, "PCC");
		assert.equal(stateOf(card), "verworfen");
	});

	it("to start one as well, and the answer names the run", async () => {
		const card = startCard();
		await atTable(async (held) => {
			const { kind, card: became, run: id } = await start(held, card);
			assert.deepEqual([kind, became, id], ["started", "dismissed", backend.starts[0]?.body.run_id]);
		});
		assert.equal(backend.starts.length, 1);
		assert.equal(stateOf(card), "verworfen");
	});

	it("to stop one as well, of that run alone", async () => {
		backend.begin(run, "BGE");
		const card = put(3, "tc_lauf_stoppen", { lauf: run.id });
		const other = put(4, "tc_lauf_stoppen", { lauf: "another" });
		await atTable(async ({ table, ctx }) => {
			const { job } = await table.lookStop!({ run: refOf(run) }, ctx);
			const wanted = { run: refOf(run), job };
			assert.deepEqual(await table.stopRun!({ ...wanted, card: other }, ctx), {
				...{ kind: "card", words: "", card: "other" },
			});
			assert.deepEqual(backend.stops, []);
			assert.deepEqual(await table.stopRun!({ ...wanted, card }, ctx), {
				...{ kind: "requested", words: "", card: "dismissed" },
			});
		});
		assert.equal(backend.stops.length, 1);
		assert.deepEqual([stateOf(card), stateOf(other)], ["verworfen", "wartet"]);
	});

	it("stays open when the backend refused, and may be used again", async () => {
		const card = resumeCard();
		backend.onResume = "refuse";
		await atTable(async (held) => {
			const { shows } = await talkWith(held, card);
			assert.deepEqual((await resume(held, card)).kind, "refused");
			assert.equal(stateOf(card), "wartet");
			await shows("waiting");
			backend.onResume = "start";
			assert.equal((await resume(held, card)).kind, "started");
		});
		assert.equal(stateOf(card), "verworfen");
	});

	it("without an answer to what was sent is dismissed: it may have been carried out", async () => {
		const card = startCard();
		backend.onStart = "lose";
		await atTable(async (held) => {
			const { kind, card: became } = await start(held, card);
			assert.deepEqual([kind, became], ["unclear", "dismissed"]);
		});
		assert.equal(stateOf(card), "verworfen");
	});

	it("stays open when something else is sent than it proposes, and may be used for that then", async () => {
		const card = startCard();
		await atTable(async (held) => {
			const { table, ctx } = held;
			await table.editParams!({ changes: [{ path: "pcc.k_max", typed: "2.5" }], from: "hand" }, ctx);
			const wanted = { config: "draft" as const, filter: "" };
			const { token } = await table.planStart!(wanted, ctx);
			const { kind, card: became } = await table.startRun!({ ...wanted, token, besideRun: true, card }, ctx);
			assert.deepEqual([kind, became, stateOf(card)], ["started", "differs", "wartet"], "with open changes");
			await table.setLights!({ input: "/made-up" }, ctx);
			backend.folders["/made-up"] = backend.folders[LIGHTS]!;
			assert.equal((await start(held, card)).card, "differs", "over another folder");
			await table.setLights!({ input: `${LIGHTS}/` }, ctx);
			backend.folders[`${LIGHTS}/`] = backend.folders[LIGHTS]!;
			assert.equal((await start(held, card)).card, "dismissed");
		});
		assert.equal(backend.starts.length, 3);
	});

	it("to resume stays open when another phase is resumed from", async () => {
		const card = resumeCard({ ab_phase: "BGE" });
		await atTable(async (held) => {
			assert.deepEqual(await resume(held, card), { kind: "started", words: "", card: "differs" });
		});
		assert.equal(stateOf(card), "wartet");
		assert.deepEqual(backend.ai.calls, []);
	});

	it("is used once, however often it is confirmed", async () => {
		const card = startCard();
		await atTable(async (held) => {
			const first = await Promise.all([start(held, card), start(held, card)]);
			assert.deepEqual(first.map(({ kind }) => kind).filter((kind) => kind === "started").length, 1);
			// Planned anew, so that nothing but the card speaks against it.
			assert.deepEqual(await start(held, card), { kind: "card", words: "", card: "dismissed" });
		});
		assert.equal(backend.starts.length, 1);
	});

	it("is used once also when it can't be dismissed, and is dismissed as soon as that works", async () => {
		const card = startCard();
		backend.ai.dismisses = false;
		await atTable(async (held) => {
			const { ai, shows } = await talkWith(held, card);
			assert.equal((await start(held, card)).card, "open");
			await shows("sent");
			assert.equal(stateOf(card), "wartet");
			assert.deepEqual(await start(held, card), { kind: "card", words: "", card: "sent" });
			backend.ai.dismisses = true;
			await ai.refresh(held.ctx);
			await shows("dismissed");
		});
		assert.equal(backend.starts.length, 1);
		assert.equal(stateOf(card), "verworfen");
	});

	it("stays used past a restart of the Pi, and is dismissed after it", async () => {
		const card = startCard();
		backend.ai.dismisses = false;
		await atTable(async (held) => {
			assert.equal((await start(held, card)).card, "open");
		});
		await k.reload();
		await atTable(
			async (held) => {
				assert.deepEqual(await start(held, card), { kind: "card", words: "", card: "sent" });
				backend.ai.dismisses = true;
				await (await talkWith(held, card)).shows("dismissed");
			},
			await admin("Ben"),
		);
		assert.equal(backend.starts.length, 1);
		assert.equal(stateOf(card), "verworfen");
	});

	it("used at one table is so at every other, at once", async () => {
		const card = startCard();
		const ben = await admin("Ben");
		await atTable(async (held) => {
			await atTable(async (other) => {
				const { shows } = await talkWith(other, card);
				await shows("waiting");
				const begun = Date.now();
				const both = await Promise.all([start(held, card), start(other, card)]);
				assert.equal(both.filter(({ kind }) => kind === "started").length, 1);
				await shows("dismissed");
				assert.ok(Date.now() - begun < 10_000, "it is told, not found by the next look");
				assert.deepEqual(await start(other, card), { kind: "card", words: "", card: "dismissed" });
			}, ben);
		});
		assert.equal(backend.starts.length, 1);
	});

	it("isn't one of another backend the table is turned to", async () => {
		const card = startCard();
		const other = await made(night());
		try {
			const ann = await admin("Ann");
			await k.things.setOwner({ person: ann.person, owner: true }, context);
			await atTable(async (held) => {
				const { table, ctx } = held;
				const wanted = { config: "saved" as const, filter: "" };
				const { token } = await table.planStart!(wanted, ctx);
				await table.setAddress!({ address: other.address }, ctx);
				await until(table.connection!, ({ state }) => state === "online", within("the other backend", ctx));
				const old = await table.startRun!({ ...wanted, token, besideRun: true, card }, ctx);
				assert.notEqual(old.kind, "started", "what was seen at the first one");
				await until(table.config!, ({ state }) => state === "ready", within("its config", ctx));
				assert.deepEqual(await start(held, card), { kind: "card", words: "", card: "gone" });
			}, ann);
			assert.deepEqual([backend.starts, other.starts], [[], []]);
			assert.equal(stateOf(card), "wartet");
		} finally {
			await other.down();
		}
	});

	it("that ran out, was dismissed or applied sends nothing", async () => {
		await atTable(async (held) => {
			for (const [state, said] of [
				["abgelaufen", "expired"],
				["verworfen", "dismissed"],
				["angewendet", "applied"],
				["laeuft", "running"],
			] as const) {
				assert.deepEqual(await resume(held, resumeCard({}, state)), { kind: "card", words: "", card: said });
			}
			assert.deepEqual(await resume(held, cardId(99)), { kind: "card", words: "", card: "gone" });
			assert.deepEqual(await resume(held, "../x"), { kind: "card", words: "", card: "gone" });
		});
		assert.deepEqual(backend.resumes, []);
		assert.deepEqual(backend.ai.calls, []);
	});

	it("that brings a config has just that sent, and stays open when another one is", async () => {
		const own = `${run.config}pcc:\n  k_max: 4.5\n`;
		const card = resumeCard({ yaml: own });
		await atTable(async ({ table, ctx }) => {
			const send = async (text: string) => {
				const wanted = { run: refOf(run), paths: [], from: "PCC" as const, text };
				const { token, obstacles } = await table.planResume!(wanted, ctx);
				assert.deepEqual(obstacles, []);
				return table.startResume!({ ...wanted, token, besideRun: false, card }, ctx);
			};
			assert.equal(await table.cardConfig!({ card, run: refOf(run) }, ctx), own);
			backend.onResume = "refuse";
			assert.equal((await send(own.replace("4.5", "5.5"))).kind, "refused");
			assert.equal(stateOf(card), "wartet");
			backend.onResume = "start";
			assert.deepEqual(await send(own), { kind: "started", words: "", card: "dismissed" });
		});
		assert.equal(backend.resumes.at(-1)?.body.config_yaml, own);
	});

	it("that names a version of the run's config shows that one", async () => {
		const config = `${run.config}pcc:\n  k_max: 2.5\n`;
		run.versions = [{ revision_id: "r1", created_at: "2030-01-01T00:00:00Z", source: "resume", config }];
		await atTable(async ({ table, ctx }) => {
			const of = refOf(run);
			assert.equal(await table.cardConfig!({ card: resumeCard({ config_revision: "r1" }), run: of }, ctx), config);
			await assert.rejects(table.cardConfig!({ card: resumeCard({ config_revision: "r9" }), run: of }, ctx));
			await assert.rejects(table.cardConfig!({ card: resumeCard(), run: of }, ctx));
			// What nobody would see in the text isn't decided on.
			await assert.rejects(table.cardConfig!({ card: resumeCard({ yaml: "a: 1 # \u202e\n" }), run: of }, ctx));
		});
	});

	it("that starts a run with a config of its own tells what it changes, and no program without an owner", async () => {
		const own = `${backend.config}pcc:\n  k_max: 4.5\n`;
		const card = put(2, "tc_lauf_starten", { eingabe_ordner: [LIGHTS], yaml: own });
		await atTable(async ({ table, ctx }) => {
			const text = await table.cardConfig!({ card, run: null }, ctx);
			const wanted = { config: "text" as const, filter: "", text };
			const plan = await table.planStart!(wanted, ctx);
			assert.deepEqual(plan.changes, [{ key: "pcc.k_max", before: "3.5", after: "4.5" }]);
			const evil = `${text}\nastrometry:\n  astap_bin: /made-up/other\n`;
			const blocked = await table.planStart!({ ...wanted, text: evil }, ctx);
			assert.ok(
				blocked.obstacles.some(({ code }) => code === "program"),
				JSON.stringify(blocked.obstacles),
			);
			const went = await table.startRun!({ ...wanted, token: plan.token, besideRun: true, card }, ctx);
			assert.deepEqual([went.kind, went.card], ["started", "dismissed"]);
		});
		assert.equal(backend.starts[0]?.body.config_yaml, own);
	});

	it("that asks for something else, or whose config isn't the one sent, sends nothing", async () => {
		await atTable(async (held) => {
			for (const card of [resumeCard({ lauf: "another" }), startCard()]) {
				assert.deepEqual(await resume(held, card), { kind: "card", words: "", card: "other" });
			}
			assert.deepEqual(await start(held, resumeCard()), { kind: "card", words: "", card: "other" });
		});
		assert.deepEqual([backend.resumes, backend.starts], [[], []]);
	});

	it("whose run is one of two with the same id sends nothing", async () => {
		const twin = { ...night(), id: run.id, dir: `/made-up/elsewhere/${run.id}` };
		backend.runs = [run, twin];
		await atTable(async (held) => {
			await until(held.table.runs!, (runs) => runs.length === 2, within("both runs", held.ctx));
			await held.table.watchRun!({ run: refOf(run) }, held.ctx);
			const { kind, card } = await resume(held, resumeCard());
			assert.ok(kind === "blocked" || (kind === "card" && card === "RUN_AMBIGUOUS"), kind);
		});
		assert.deepEqual(backend.resumes, []);
	});
});
