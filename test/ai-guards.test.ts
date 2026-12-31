// What keeps the AI's ways to a backend apart when something changes between a look and a press: another backend, another
// provider's address, a draft begun meanwhile, a caller who left; and what a card can't bring past the draft.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, type PagePerson, refused, within } from "@earendil-works/pi-roam/v1/testing";
import type { Question } from "../ai/model.ts";
import { AiValue } from "../ai/own.server.ts";
import { AiSettings, AiTalk } from "../ai/own.ts";
import { TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { cardId, configCard, usualScript } from "./fake-ai.ts";
import { FakeBackend, finishedRun } from "./fake-backend.ts";
import { RESUME_SCHEMA } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const KEY = "sk-invented-0123456789abcdef";

type Ai = Reference<typeof AiTalk>;
type Settings = Reference<typeof AiSettings>;
type Table = Reference<typeof TableKind.contract>;
type C = Ctx<PiRoamPrincipal>;

/** `ctx` for a caller who leaves with `signal`. Cast: a derived context keeps what the call needs. */
const leavingWith = (ctx: C, signal: AbortSignal) => withAbortSignal(signal, ctx) as C;

/** Tells the moment a question is written down, before it is sent. */
const watching = plugin("test.watching");
const Written = watching.local("written", { version: 1, params: { table: TableId }, members: { watch: method() } });
let onWritten: () => void = () => {};
const watchingServer = defineFacet((host) => {
	host.serve(Written, ({ table }, self) => {
		const kept = AiValue.at(self, table);
		self.on(kept.value, ({ value }) => {
			if (value.asked !== null) onWritten();
		});
		return { watch: async () => null };
	});
});

let k: KindServer<typeof TableKind>;
let backend: FakeBackend;
let other: FakeBackend;
beforeEach(async () => {
	onWritten = () => {};
	backend = await FakeBackend.start(finishedRun("night-1"));
	other = await FakeBackend.start(finishedRun("night-9"));
	process.env.TILE_COMPILE_ADDRESS = backend.address;
	k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: tableServer }, TableKind, context, [
		{ name: watching.name, facet: watchingServer },
	]);
});
afterEach(async () => {
	await k.close();
	await Promise.all([backend.down(), other.down()]);
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function personAt(rung: "admin" | "owner"): Promise<PagePerson> {
	const one = await k.person("Ann");
	await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
	if (rung === "owner") await k.things.setOwner({ person: one.person, owner: true }, context);
	return one;
}

async function at(
	rung: "admin" | "owner",
	work: (held: { ai: Ai; table: Table; id: TableId; ctx: C }) => Promise<void>,
): Promise<void> {
	const id = await k.thingIn(k.pi);
	await k.host.root(
		async (ctx) => {
			const table = await ctx.get(TableKind.contract, { workspace: k.pi, thing: id });
			const ai = await ctx.get(AiTalk, { pi: k.pi, workspace: k.pi, table: id });
			await until(ai.usage, (usage) => usage !== null, within("the usage", ctx));
			await until(table.config!, ({ state }) => state === "ready", within("the config", ctx));
			await work({ ai, table, id, ctx });
		},
		context,
		{ principal: await personAt(rung) },
	);
}

let named = 0;
const question = (more: Partial<Question> = {}): Question => ({
	...{ once: `guarded-${++named}`, text: "What is it?", conversation: "", about: null, language: "en" },
	seen: { backend: backend.address, offer: "invented", model: "model-a", effort: "medium", free: false },
	...more,
});
const stored = (ai: Ai, ctx: C) => until(ai.answer, (answer) => answer?.stored === true, within("the stored one", ctx));
/** Has the table ask `to`, and waits until its AI was read there. */
async function turn({ ai, table, ctx }: { ai: Ai; table: Table; ctx: C }, to: FakeBackend): Promise<void> {
	await table.setAddress!({ address: to.address }, ctx);
	await until(ai.setup, (setup) => setup?.backend === to.address, within("the other backend", ctx));
	await until(ai.usage, (usage) => usage !== null, within("its usage", ctx));
}
const wrote = (to: FakeBackend) => to.ai.calls.map(({ call }) => call);

describe("the settings seen at one backend", () => {
	const seenOf = async (settings: Settings, ctx: C) => {
		const { backend, stamp } = await settings.read(ctx);
		return { backend, stamp };
	};

	it("are not carried to the one the table asks by now, a key least of all", async () => {
		await at("owner", async (held) => {
			const { ctx, id } = held;
			const settings = await ctx.get(AiSettings, { table: id });
			const seen = await seenOf(settings, ctx);
			assert.equal(seen.backend, backend.address);
			await turn(held, other);
			const offer = "invented";
			assert.equal((await settings.setKey({ seen, offer, key: KEY }, ctx)).kind, "moved");
			assert.equal((await settings.removeKey({ seen, offer }, ctx)).kind, "moved");
			assert.equal(
				(await settings.change({ seen, change: { part: "budget" as const, budget: 5 } }, ctx)).kind,
				"moved",
			);
			assert.equal((await settings.models({ seen, offer }, ctx)).code, "MOVED");
			assert.equal((await settings.probe({ seen, offer, model: "model-a", confirmed: true }, ctx)).code, "MOVED");
			// The stamp alone tells it as well: both backends have the very same settings.
			const theirs = await seenOf(settings, ctx);
			assert.notEqual(theirs.stamp, seen.stamp);
			const mixed = { ...theirs, stamp: seen.stamp };
			assert.equal((await settings.setKey({ seen: mixed, offer, key: KEY }, ctx)).kind, "moved");
			assert.deepEqual([wrote(backend), wrote(other)], [[], []]);
		});
	});

	it("don't bind a key to a provider's address that was changed since", async () => {
		await at("owner", async ({ ctx, id }) => {
			const settings = await ctx.get(AiSettings, { table: id });
			const seen = await seenOf(settings, ctx);
			backend.ai.settings.angebote[0]!.adresse = "https://elsewhere.example";
			assert.equal((await settings.setKey({ seen, offer: "invented", key: KEY }, ctx)).kind, "moved");
			assert.deepEqual(wrote(backend), []);
			const now = await seenOf(settings, ctx);
			assert.equal((await settings.setKey({ seen: now, offer: "invented", key: KEY }, ctx)).kind, "saved");
			assert.equal(backend.ai.keys.get("invented"), KEY);
		});
	});

	it("send a key to this machine alone", async () => {
		await at("owner", async ({ table, ctx, id }) => {
			// Of the addresses kept for examples: nobody answers there, and nobody is asked.
			const far = "http://192.0.2.1:8080";
			await table.setAddress!({ address: far }, ctx);
			const settings = await ctx.get(AiSettings, { table: id });
			const seen = { backend: far, stamp: "any" };
			assert.equal((await settings.setKey({ seen, offer: "invented", key: KEY }, ctx)).kind, "notLocal");
		});
	});

	it("say no part of a key back, however long the backend's words around it are", async () => {
		await at("owner", async ({ ctx, id }) => {
			const settings = await ctx.get(AiSettings, { table: id });
			const seen = await seenOf(settings, ctx);
			for (const before of [560, 590, 598]) {
				backend.instead.set("/api/ki/key/invented", (_request, response) => {
					response.writeHead(400, { "Content-Type": "application/json" });
					const message = `${"x".repeat(before)}${KEY} and more`;
					return response.end(JSON.stringify({ error: { code: "INVALID_ARGUMENTS", message } }));
				});
				const { words } = await settings.setKey({ seen, offer: "invented", key: KEY }, ctx);
				assert.ok(!words.includes("sk"), words.slice(-60));
			}
		});
	});

	it("are for no agent, whatever its role", async () => {
		const table = await k.thingIn(k.pi);
		const session = ids.session("s1");
		await k.workspace(session);
		await k.role(k.pi, k.pi, { kind: "agent", session }, "admin");
		const forbidden = (error: { code?: string }) => error.code === "forbidden";
		await k.host.root(
			async (ctx) => {
				await assert.rejects(ctx.get(AiSettings, { table }), forbidden);
				await assert.rejects(ctx.get(AiTalk, { pi: k.pi, workspace: k.pi, table }), forbidden);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	});
});

describe("a question", () => {
	it("goes to no other backend than the one it was looked at with", async () => {
		await at("owner", async (held) => {
			const { ai, ctx } = held;
			const prepared = question();
			await turn(held, other);
			assert.deepEqual(await ai.ask(prepared, ctx), { kind: "moved", code: "BACKEND", words: "" });
			await new Promise((done) => setTimeout(done, 100));
			assert.deepEqual([backend.ai.questions, other.ai.questions], [[], []]);
		});
	});

	it("goes nowhere when the backend changes while it is prepared", async () => {
		await at("owner", async (held) => {
			const { ai, table, ctx } = held;
			let release = () => {};
			let reached = () => {};
			const asked = new Promise<void>((done) => {
				reached = done;
			});
			backend.hold = (path) => {
				if (!path.endsWith("/verbrauch")) return undefined;
				reached();
				return new Promise<void>((done) => {
					release = done;
				});
			};
			const answer = ai.ask(question(), ctx).catch(() => ({ kind: "notSent" }));
			await asked;
			await table.setAddress!({ address: other.address }, ctx);
			release();
			assert.ok(["moved", "notSent"].includes((await answer).kind));
			await new Promise((done) => setTimeout(done, 100));
			assert.deepEqual([backend.ai.questions, other.ai.questions], [[], []]);
		});
	});

	it("isn't said to be asked when the backend changes before it could leave", async () => {
		await at("owner", async (held) => {
			const { ai, ctx } = held;
			const connected = new Promise<void>((reached) => {
				backend.ai.holdReady = () => {
					reached();
					return new Promise(() => {});
				};
			});
			const one = question();
			const answer = ai.ask(one, ctx);
			await connected;
			await turn(held, other);
			assert.deepEqual(await answer, { kind: "moved", code: "BACKEND", words: "" });
			assert.equal(ai.answer.value, null);
			assert.deepEqual([backend.ai.questions, other.ai.questions], [[], []]);
			// It never left, so the very same one may still be asked.
			backend.ai.holdReady = undefined;
			await turn(held, backend);
			assert.equal((await ai.ask(one, ctx)).kind, "asked");
			await stored(ai, ctx);
			assert.equal(backend.ai.questions.length, 1);
		});
	});

	it("under way as the backend changes leaves a word of where its answer is, and none of the answer", async () => {
		backend.ai.script = ({ say }) => say({ typ: "text", text: "Half of it" });
		await at("owner", async (held) => {
			const { ai, ctx } = held;
			assert.equal((await ai.ask(question(), ctx)).kind, "asked");
			await until(ai.answer, (answer) => answer?.parts.length === 1, within("the first half", ctx));
			await turn(held, other);
			await until(ai.answer, (answer) => answer?.end === "elsewhere", within("the word", ctx));
			const { question: asked, parts, cost, conversation } = ai.answer.value!;
			assert.deepEqual([asked, parts, cost, conversation], ["What is it?", [], null, ""]);
			// The other backend can be asked at once, and its answer takes the word's place.
			const seen = { ...question().seen, backend: other.address };
			assert.equal((await ai.ask(question({ seen }), ctx)).kind, "asked");
			await stored(ai, ctx);
			assert.deepEqual([backend.ai.questions.length, other.ai.questions.length], [1, 1]);
		});
	});

	it("keeps its name past a change of the backend and back", async () => {
		await at("owner", async (held) => {
			const { ai, ctx } = held;
			const one = question();
			assert.equal((await ai.ask(one, ctx)).kind, "asked");
			await stored(ai, ctx);
			await turn(held, other);
			await turn(held, backend);
			assert.equal((await ai.ask(one, ctx)).kind, "repeated");
			assert.deepEqual([backend.ai.questions.length, other.ai.questions.length], [1, 0]);
		});
	});

	it("isn't sent for who left between its writing down and its sending", async () => {
		await at("admin", async ({ ai, id, ctx }) => {
			await k.host.root(async (own) => {
				await (await own.get(Written, { table: id })).watch(own);
				const leaving = new AbortController();
				let written = 0;
				onWritten = () => {
					written += 1;
					leaving.abort();
				};
				const one = question();
				await ai.ask(one, leavingWith(ctx, leaving.signal)).catch(() => {});
				await new Promise((done) => setTimeout(done, 300));
				assert.equal(written, 1, "it was written down");
				assert.equal(backend.ai.questions.length, 0);
				assert.equal(ai.answer.value, null);
				onWritten = () => {};
				// Nothing is left under way, and the very same one may be asked: it was never sent.
				assert.equal((await ai.ask(one, ctx)).kind, "asked");
				await stored(ai, ctx);
				assert.equal(backend.ai.questions.length, 1);
			}, context);
		});
	});

	it("refused late stays with its words, for the person was told that it is asked", async () => {
		await at("admin", async ({ ai, ctx }) => {
			// Longer than the page waits to hear that it was taken.
			backend.ai.hesitates = 16_000;
			backend.ai.isBusy = true;
			assert.equal((await ai.ask(question(), ctx)).kind, "asked");
			await until(ai.answer, (answer) => answer?.end !== "", within("the end", ctx));
			const { end, code, question: asked } = ai.answer.value!;
			assert.deepEqual([end, code, asked], ["failed", "GESPRAECH_BESCHAEFTIGT", "What is it?"]);
		});
	});

	it("without a model chosen is answered by the program, which is free", async () => {
		backend.ai.settings.wahl = { angebot: "invented", modell: "", effort: "" };
		backend.ai.script = ({ say }) => {
			say({ typ: "text", text: "No model is chosen." });
			say({ typ: "fertig", grund: "lokal" });
		};
		await at("admin", async ({ ai, ctx }) => {
			const seen = { backend: backend.address, offer: "invented", model: "", effort: "", free: true };
			assert.equal((await ai.ask(question({ seen }), ctx)).kind, "asked");
			await stored(ai, ctx);
			assert.equal(ai.answer.value?.end, "program");
		});
	});

	it("keeps an answer without an end to a bound", async () => {
		backend.ai.script = (asked) => {
			for (let n = 0; n < 30; n += 1) asked.say({ typ: "text", text: "x".repeat(50_000) });
			for (let n = 0; n < 3000; n += 1) {
				asked.say({ typ: "werkzeug_aufruf", aufruf_id: `c${n}`, werkzeug: "tc_scan", kurz: "{}" });
			}
			asked.say({ typ: "fertig", grund: "ende" });
		};
		await at("admin", async ({ ai, ctx }) => {
			await ai.ask(question(), ctx);
			await until(ai.answer, (answer) => answer !== null && answer.end !== "", within("the end", ctx));
			const { parts } = ai.answer.value!;
			assert.ok(JSON.stringify(parts).length < 700_000, `${JSON.stringify(parts).length}`);
			assert.ok(parts.length <= 1001);
		});
	});
});

describe("a card", () => {
	const card = cardId(1);
	const applies = () => backend.ai.calls.filter(({ call }) => call.endsWith("/anwenden"));
	/** Has the AI propose `changes`, and works with that card. */
	const withCard = (
		changes: Parameters<typeof configCard>[1],
		work: (held: { ai: Ai; table: Table; ctx: C }) => Promise<void>,
		rung: "admin" | "owner" = "admin",
	) => {
		backend.schema = RESUME_SCHEMA;
		backend.ai.script = (asked) => {
			asked.say({ typ: "werkzeug_aufruf", aufruf_id: "call_1", werkzeug: "tc_config_vorschlag", kurz: "{}" });
			asked.say({ typ: "werkzeug_ergebnis", aufruf_id: "call_1", ok: true, code: "OK", kurz: "" });
			asked.say(configCard(1, changes));
			return usualScript(asked);
		};
		return at(rung, async (held) => {
			await held.ai.ask(question(), held.ctx);
			await stored(held.ai, held.ctx);
			await until(held.ai.talk, ({ cards }) => cards[0]?.state === "waiting", within("the card", held.ctx));
			await work(held);
		});
	};

	it("isn't saved past a draft begun while it was looked at", () =>
		withCard([{ pfad: "pcc.k_max", wert: 2.5 }], async ({ ai, table, ctx }) => {
			let release = () => {};
			const reached = new Promise<void>((done) => {
				backend.hold = (path) => {
					if (!path.includes("/karten/")) return undefined;
					done();
					return new Promise<void>((go) => {
						release = go;
					});
				};
			});
			const applying = ai.apply({ card, once: "confirm-1" }, ctx);
			await reached;
			await table.editParams!({ changes: [{ path: "bge.method", typed: "none" }], from: "hand" }, ctx);
			backend.hold = () => undefined;
			release();
			assert.equal((await applying).kind, "draftOpen");
			assert.deepEqual(applies(), []);
		}));

	it("with a value too long to show is shown as that, and neither taken nor saved", () => {
		const changes = [
			{ pfad: "calibration.flats_dir", wert: "/made-up/".repeat(600) },
			{ pfad: "pcc.k_max", wert: 2.5 },
		];
		return withCard(changes, async ({ ai, table, ctx }) => {
			const [shown] = ai.talk.value.cards;
			assert.equal(shown?.locked, "long");
			assert.deepEqual(
				shown?.changes.map(({ path, long }) => [path, long]),
				[
					["calibration.flats_dir", true],
					["pcc.k_max", false],
				],
			);
			for (const { json } of shown?.changes ?? []) JSON.parse(json);
			assert.equal((await ai.take({ card, paths: ["pcc.k_max", "calibration.flats_dir"] }, ctx)).kind, "locked");
			assert.equal((await ai.take({ card, paths: ["pcc.k_max"] }, ctx)).kind, "locked");
			assert.equal((await ai.apply({ card, once: "confirm-1" }, ctx)).kind, "locked");
			assert.deepEqual(table.draft!.value.edits, {});
			assert.deepEqual(applies(), []);
			assert.equal((await ai.dismiss({ card }, ctx)).kind, "dismissed");
		});
	});

	// The backend splits a path at its dots, leaves empty parts out, and takes an object for a whole group.
	for (const [how, change] of [
		["by its path", { pfad: "astrometry.astap_bin", wert: "/made-up/x" }],
		["by its folder's path", { pfad: "astrometry.astap_data_dir", wert: "/made-up" }],
		["by a path written otherwise", { pfad: ".astrometry..astap_bin", wert: "/made-up/x" }],
		["by its group", { pfad: "astrometry", wert: { astap_bin: "/made-up/x" } }],
	] as const) {
		it(`that names a program ${how} isn't saved directly by anyone`, async () => {
			for (const rung of ["admin", "owner"] as const) {
				await withCard(
					[{ pfad: "pcc.k_max", wert: 2.5 }, change],
					async ({ ai, ctx }) => {
						const { kind } = await ai.apply({ card, once: "confirm-1" }, ctx);
						assert.ok(kind === "program" || kind === "notAllowed", kind);
						assert.deepEqual(applies(), []);
						assert.equal(backend.ai.cards.get(card)?.state, "wartet");
					},
					rung,
				);
			}
		});
	}

	it("brings a program into the draft for an owner alone, where it waits for their word", async () => {
		const path = "astrometry.astap_bin";
		const changes = [
			{ pfad: path, wert: "/made-up/x" },
			{ pfad: "pcc.k_max", wert: 2.5 },
		];
		await withCard(changes, async ({ ai, table, ctx }) => {
			await refused(ai.take({ card, paths: [path, "pcc.k_max"] }, ctx), "forbidden", "onlyOwnerProgram");
			assert.deepEqual(table.draft!.value.edits, {});
			assert.equal(backend.ai.cards.get(card)?.state, "wartet");
		});
		await withCard(
			changes,
			async ({ ai, table, ctx }) => {
				assert.equal((await ai.take({ card, paths: [path] }, ctx)).kind, "taken");
				await until(table.draft!, ({ edits }) => path in edits, within("the draft", ctx));
				assert.equal((await table.review!(ctx)).kind, "unconfirmed");
			},
			"owner",
		);
	});
});
