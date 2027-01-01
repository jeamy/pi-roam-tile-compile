// The AI at a table, on the server and against a made-up AI layer: a question goes out once, by a call alone, and not at
// all when something speaks against it; what a card proposes reaches the draft or the config once; keys stay unseen.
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
import type { Asked, Question, Subject } from "../ai/model.ts";
import { AiSettings, AiTalk } from "../ai/own.ts";
import { type TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { cardId, configCard, round, talkId, usualScript } from "./fake-ai.ts";
import { FakeBackend, finishedRun } from "./fake-backend.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

type Ai = Reference<typeof AiTalk>;
type Table = Reference<typeof TableKind.contract>;
type C = Ctx<PiRoamPrincipal>;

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

async function admin(name: string): Promise<PagePerson> {
	const one = await k.person(name);
	await k.role(k.pi, k.pi, { kind: "person", person: one.person }, "admin");
	return one;
}

/** Holds the AI of `table` and the table itself as `who`. */
const holding = <T>(who: PagePerson, table: TableId, work: (ai: Ai, table: Table, ctx: C) => Promise<T>): Promise<T> =>
	k.host.root(
		async (ctx) => {
			const held = await ctx.get(TableKind.contract, { workspace: k.pi, thing: table });
			const ai = await ctx.get(AiTalk, { pi: k.pi, workspace: k.pi, table });
			await until(ai.usage, (usage) => usage !== null, within("the usage", ctx));
			await until(held.config!, ({ state }) => state === "ready", within("the config", ctx));
			await until(held.runs!, (runs) => runs.length > 0, within("the runs", ctx));
			return work(ai, held, ctx);
		},
		context,
		{ principal: who },
	);

async function atAi(work: (ai: Ai, table: Table, ctx: C) => Promise<void>): Promise<TableId> {
	const table = await k.thingIn(k.pi);
	await holding(await admin("Ann"), table, work);
	return table;
}

let named = 0;
const question = (more: Partial<Question> = {}): Question => ({
	...{ once: `question-${++named}`, text: "What is it?", conversation: "", about: null, language: "en" },
	seen: { backend: backend.address, offer: "invented", model: "model-a", effort: "medium", free: false },
	...more,
});
const ended = (ai: Ai, ctx: C) =>
	until(ai.answer, (answer) => answer !== null && answer.end !== "", within("the end", ctx));
const stored = (ai: Ai, ctx: C) => until(ai.answer, (answer) => answer?.stored === true, within("the stored one", ctx));
const questions = () => backend.ai.questions;
const textOf = (ai: Ai) => (ai.answer.value?.parts ?? []).map((part) => (part.kind === "text" ? part.text : part.kind));

describe("a question about the picture in the live editor", () => {
	const apply = (type: string, params: object) => ({ kind: "apply", type, params }) as const;
	const CONTRAST = { type: "contrast", params: { amount: 0.2 } };
	const WARM = { type: "color_temperature", params: { amount: 0.1 } };
	const steps = (table: Table) => table.editor!.value.steps.map(({ type, ai }) => (ai ? `ai ${type}` : type));
	/** An open picture with one step of a person, and the AI asked about it; `acts` is what its tool does. */
	const asked = (
		acts: (
			session: string,
			call: (path: string, body?: object) => Promise<void>,
			say: (m: Record<string, unknown>) => void,
		) => Promise<void>,
	) =>
		atAi(async (ai, table, ctx) => {
			await until(table.monitor!, (monitor) => monitor?.state === "ended", within("the run", ctx));
			const closed = await ai.look({ subject: { kind: "edit" }, conversation: "", language: "en" }, ctx);
			assert.deepEqual([closed.kind, closed.code], ["refused", "EDITOR_CLOSED"]);
			assert.equal((await table.editorOrder!({ order: { kind: "open", sure: true } }, ctx)).kind, "done");
			const { type, params } = apply("saturation", { amount: 0.3 });
			const mine = { type, params: JSON.stringify(params) };
			const give = (step: typeof mine) =>
				table.editorOrder!({ order: { kind: "apply", seen: table.editor!.value.picture, step } }, ctx);
			await give(mine);
			await until(table.editor!, ({ steps }) => steps.length === 1, within("the person's step", ctx));
			backend.ai.script = async ({ question, say, id }) => {
				assert.match(String(question.bezug_id), new RegExp(`^b_${id.slice(2)}_`));
				const session = [...backend.editor.sessions.keys()].at(-1)!;
				const call = async (path: string, body: object = {}) => {
					const post = { method: "POST", body: JSON.stringify({ session_id: session, ...body }) };
					const headers = { "Content-Type": "application/json" };
					await fetch(`${backend.address}/api/pi/live-image-chat${path}`, { ...post, headers });
				};
				say({ typ: "werkzeug_aufruf", aufruf_id: "call-1", werkzeug: "tc_live_editor", kurz: "setzen" });
				await acts(session, call, say);
				say({ typ: "text", text: "Done." });
				say({ typ: "fertig", grund: "ende" });
			};
			const looked = await ai.look({ subject: { kind: "edit" }, conversation: "", language: "en" }, ctx);
			assert.match(looked.form, /^live:.+:bild$/);
			const about = { subject: { kind: "edit" } as const, ref: looked.ref, draft: null };
			assert.equal((await ai.ask(question({ about }), ctx)).kind, "asked");
			await ended(ai, ctx);
			// What comes after the answer is in the editor's own line.
			await until(table.editor!, settled, within("what the AI did", ctx));
			result = {
				table,
				ctx,
				steps: steps(table),
				trouble: table.editor!.value.trouble,
				named: table.editor!.value.named,
			};
			await then?.(table, ctx);
		});
	let result: { table: Table; ctx: C; steps: string[]; trouble: string; named: string };
	let then: ((table: Table, ctx: C) => Promise<void>) | undefined;
	/** Whether the editor has all of it. */
	let settled: (editor: NonNullable<Table["editor"]>["value"]) => boolean;
	const over = (session: string) => ({ typ: "werkzeug_ergebnis", aufruf_id: "call-1", ok: true, kurz: session && "" });
	beforeEach(() => {
		then = undefined;
	});

	it("has the AI's steps come in as its own, each to be taken back alone", async () => {
		then = async (table, ctx) => {
			const seen = () => table.editor!.value.picture;
			assert.equal(
				(await table.editorOrder!({ order: { kind: "remove", seen: seen(), at: 0 } }, ctx)).kind,
				"moved",
			);
			assert.equal((await table.editorOrder!({ order: { kind: "remove", seen: seen(), at: 1 } }, ctx)).kind, "done");
			await until(table.editor!, ({ steps }) => steps.length === 2, within("the step gone", ctx));
			assert.deepEqual(steps(table), ["saturation", "ai color_temperature"]);
			assert.deepEqual(
				[...backend.editor.sessions.values()].at(-1)!.steps.map(({ type }) => type),
				["saturation", "color_temperature"],
			);
		};
		settled = ({ steps }) => steps.length === 3;
		await asked(async (session, call, say) => {
			await call("/reapply", { operations: [CONTRAST] });
			say(over(session));
			await call("/reapply", { operations: [WARM] });
			say(over(session));
		});
		assert.deepEqual([result.steps, result.trouble], [["saturation", "ai contrast", "ai color_temperature"], "none"]);
	});

	it("puts back what the AI takes of a person's steps", async () => {
		settled = ({ trouble }) => trouble === "aiUndid";
		await asked(async (session, call, say) => {
			await call("/undo");
			await call("/reapply", { operations: [CONTRAST] });
			say(over(session));
		});
		assert.deepEqual([result.steps, result.trouble], [["saturation"], "aiUndid"]);
		assert.deepEqual(
			[...backend.editor.sessions.values()].at(-1)!.steps.map(({ type }) => type),
			["saturation"],
		);
	});

	it("carries out the commands the backend leaves to the page, in this session alone and within their bounds", async () => {
		const order = (sitzung: string, befehl: string, werte?: object) => ({
			...over(sitzung),
			oberflaeche: { aktion: "live_befehl", sitzung, befehl, ...(werte === undefined ? {} : { werte }) },
		});
		settled = ({ named }) => named !== "";
		await asked(async (session, _, say) => {
			say(order(session, "contrastUp", CONTRAST));
			say(order("another", "temperatureWarm", WARM));
			say(order(session, "reset"));
			say(order(session, "contrastUp", { type: "contrast", params: { amount: 7 } }));
			say(order(session, "curves"));
		});
		assert.deepEqual([result.steps, result.named], [["saturation", "ai contrast"], "curves"]);
		assert.equal(backend.posts.filter(({ path }) => /export|reset/.test(path)).length, 0);
	});
});

describe("a question", () => {
	it("goes out once and streams its answer with the tools it called and what it cost", async () => {
		await atAi(async (ai, _, ctx) => {
			const { spent } = ai.usage.value!;
			const asked = await ai.ask(question(), ctx);
			assert.deepEqual(asked, { kind: "asked", code: "", words: "" });
			await stored(ai, ctx);
			assert.equal(questions().length, 1);
			const { typ, text, gespraech_id, bezug_id, sprache } = questions()[0]!;
			assert.deepEqual([typ, text, gespraech_id, bezug_id, sprache], ["frage", "What is it?", "", "", "en"]);
			assert.deepEqual(textOf(ai), ["tool", "An **invented** answer."]);
			assert.equal(ai.answer.value?.end, "done");
			assert.deepEqual(ai.answer.value?.cost, {
				rounds: 2,
				input: 18_200,
				output: 160,
				cost: 0.038,
				estimated: false,
			});
			const { entries, id } = ai.talk.value;
			assert.deepEqual(
				entries.map(({ by }) => by),
				["person", "model"],
			);
			assert.equal(entries[1]?.cost?.cost, 0.038);
			assert.equal(ai.brief.value.conversation, id);
			await until(ai.usage, (usage) => usage!.spent > spent, within("the new sum", ctx));
		});
	});

	it("is asked once however often it comes, and one at a time", async () => {
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		backend.ai.script = async (asked) => {
			await held;
			return usualScript(asked);
		};
		await atAi(async (ai, _, ctx) => {
			const one = question();
			const answers = await Promise.all([ai.ask(one, ctx), ai.ask(one, ctx), ai.ask(question(), ctx)]);
			assert.deepEqual(
				answers.map(({ kind }) => kind),
				["asked", "repeated", "busy"],
			);
			release();
			await stored(ai, ctx);
			assert.equal((await ai.ask(one, ctx)).kind, "repeated");
			assert.equal(questions().length, 1);
		});
	});

	it("goes on in the conversation shown, for two people at the table alike", async () => {
		const table = await atAi(async (ai, _, ctx) => {
			await ai.ask(question(), ctx);
			await stored(ai, ctx);
		});
		await holding(await admin("Ben"), table, async (ai, _, ctx) => {
			await until(ai.talk, ({ entries }) => entries.length === 2, within("Ann's conversation", ctx));
			const { id } = ai.talk.value;
			// Ben's page still shows a new one: the question isn't put where he doesn't expect it.
			assert.deepEqual(await ai.ask(question(), ctx), { kind: "moved", code: "CONVERSATION", words: "" });
			assert.equal((await ai.ask(question({ conversation: id, text: "And?" }), ctx)).kind, "asked");
			await stored(ai, ctx);
			assert.equal(questions().at(-1)?.gespraech_id, id);
			assert.equal(ai.talk.value.entries.length, 4);
		});
		assert.equal(questions().length, 2);
	});

	it("stops in the middle, keeping what came and what it cost", async () => {
		backend.ai.script = async ({ say, stopped }) => {
			say({ typ: "text", text: "Half an" });
			await stopped;
			say(round(500, 5, 0.001));
			say({ typ: "fertig", grund: "abbruch" });
		};
		await atAi(async (ai, _, ctx) => {
			await ai.ask(question(), ctx);
			await until(ai.answer, () => textOf(ai)[0] === "Half an", within("the first words", ctx));
			await ai.stop(ctx);
			await stored(ai, ctx);
			assert.equal(ai.answer.value?.end, "stopped");
			assert.equal(ai.answer.value?.cost?.cost, 0.001);
			assert.equal(ai.talk.value.entries[1]?.broken, true);
			assert.deepEqual([backend.ai.stops, questions().length], [1, 1]);
		});
	});

	it("is not sent again when the connection breaks, and says so", async () => {
		backend.ai.script = ({ say, socket }) => {
			say({ typ: "text", text: "Half an" });
			setTimeout(() => socket.terminate(), 50);
		};
		await atAi(async (ai, _, ctx) => {
			await ai.ask(question(), ctx);
			await ended(ai, ctx);
			assert.equal(ai.answer.value?.end, "lost");
			assert.deepEqual(textOf(ai), ["Half an"]);
			await new Promise((done) => setTimeout(done, 500));
			assert.equal(questions().length, 1);
			await ai.settle(ctx);
			assert.equal(ai.answer.value, null);
		});
	});

	it("is not asked again after a restart in the middle of its answer", async () => {
		backend.ai.script = ({ say }) => say({ typ: "text", text: "Half an" });
		const table = await k.thingIn(k.pi);
		const ann = await admin("Ann");
		await holding(ann, table, async (ai, _, ctx) => {
			await ai.ask(question(), ctx);
		});
		await k.reload();
		await holding(ann, table, async (ai, _, ctx) => {
			await until(ai.answer, (answer) => answer?.end === "restarted", within("the word of it", ctx));
			assert.equal(questions().length, 1);
		});
	});

	it("tells the backend's errors with their code", async () => {
		backend.ai.script = ({ say }) => {
			say({ typ: "fehler", code: "RATENLIMIT", meldung: "zu viele" });
			say({ typ: "fertig", grund: "fehler" });
		};
		await atAi(async (ai, _, ctx) => {
			await ai.ask(question(), ctx);
			await ended(ai, ctx);
			const { end, code, words } = ai.answer.value!;
			assert.deepEqual([end, code, words], ["failed", "RATENLIMIT", "zu viele"]);
			assert.equal(questions().length, 1);
		});
	});
});

describe("nothing is sent", () => {
	const isKept = async (change: () => void, kind: Asked["kind"], more: Partial<Question> = {}) => {
		await atAi(async (ai, _, ctx) => {
			change();
			assert.equal((await ai.ask(question(more), ctx)).kind, kind);
			assert.equal(ai.answer.value, null);
			await new Promise((done) => setTimeout(done, 100));
		});
		assert.equal(questions().length, 0);
	};

	it("while someone only looks", async () => {
		backend.ai.store(talkId(1), "Old", [{ ask: "Old?", answer: [{ typ: "text", text: "Old." }] }]);
		await atAi(async (ai, _, ctx) => {
			await ai.open({ conversation: talkId(1) }, ctx);
			await until(ai.talk, ({ state }) => state === "ready", within("the conversation", ctx));
			await ai.refresh(ctx);
			await ai.find({ query: "", from: "" }, ctx);
			await ai.learned(ctx);
			const looked = await ai.look(
				{ subject: { kind: "param", path: "pcc.k_max" }, conversation: "", language: "en" },
				ctx,
			);
			assert.equal(looked.kind, "ready");
		});
		await k.reload();
		assert.equal(questions().length, 0);
		assert.ok(backend.asked.every((request) => request !== "WS /ws/ki"));
	});

	it("once the budget doesn't cover another request", () =>
		// The backend sets 0.16 USD aside for the output alone.
		isKept(() => {
			backend.ai.spent = 9.9;
		}, "budget"));

	it("while the AI is off", () =>
		isKept(() => {
			backend.ai.settings.modus_wirksam = "aus";
		}, "off"));

	it("to a model without a price while there is a budget", () =>
		isKept(() => {
			backend.ai.settings.preise = {};
		}, "noPrice"));

	it("to another model than the person saw", () =>
		isKept(() => {
			backend.ai.settings.wahl = { angebot: "invented", modell: "model-b", effort: "medium" };
		}, "moved"));

	it("when the model changes in the last moment", () =>
		isKept(() => {
			backend.ai.ready = {
				typ: "bereit",
				modus: "schreiben",
				angebot: "invented",
				modell: "model-b",
				nutzbar: true,
			};
		}, "moved"));

	it("when the key is gone by then, though the program would answer", () =>
		isKept(() => {
			backend.ai.keys.clear();
		}, "moved"));

	it("while the backend is away", () =>
		isKept(() => {
			backend.ai.isOff = true;
		}, "notSent"));
});

it("has the program answer without a key, which it says before and which costs nothing", async () => {
	backend.ai.keys.clear();
	backend.ai.spent = 10;
	backend.ai.script = ({ say }) => {
		say({ typ: "text", text: "No key is stored." });
		say({ typ: "fertig", grund: "lokal" });
	};
	await atAi(async (ai, _, ctx) => {
		assert.equal(ai.setup.value?.offers[0]?.key, "missing");
		const { address } = backend;
		const seen = { backend: address, offer: "invented", model: "model-a", effort: "medium", free: true };
		assert.equal((await ai.ask(question({ seen }), ctx)).kind, "asked");
		await stored(ai, ctx);
		const { free, end, cost } = ai.answer.value!;
		assert.deepEqual([free, end, cost], [true, "program", null]);
		assert.equal(ai.talk.value.entries[1]?.by, "program");
	});
});

describe("what a question is about", () => {
	it("goes along as the backend reads it, an open change as a draft beside the saved value", async () => {
		await atAi(async (ai, table, ctx) => {
			const path = "registration.star_topk";
			await table.editParams!({ changes: [{ path, typed: "120" }], from: "hand" }, ctx);
			const subject = { kind: "param", path } as const;
			const looked = await ai.look({ subject, conversation: "", language: "de" }, ctx);
			assert.deepEqual([looked.kind, looked.form, looked.draft], ["ready", `config:${path}`, "120"]);
			assert.match(looked.resolved, /"gespeichert": 80/);
			assert.match(looked.resolved, /"entwurf": 120/);
			assert.equal(questions().length, 0);
			// Changed since: it isn't what the person saw go along.
			await table.editParams!({ changes: [{ path, typed: "130" }], from: "hand" }, ctx);
			const about = { subject, ref: looked.ref, draft: looked.draft };
			assert.equal((await ai.ask(question({ about }), ctx)).kind, "draft");
			await table.editParams!({ changes: [{ path, typed: "120" }], from: "hand" }, ctx);
			assert.equal((await ai.ask(question({ about }), ctx)).kind, "asked");
			await stored(ai, ctx);
			assert.equal(questions().length, 1);
			assert.equal(questions()[0]?.bezug_id, looked.ref);
			assert.equal(questions()[0]?.gespraech_id, looked.conversation);
			const [asked] = ai.talk.value.entries;
			assert.equal(asked?.subject, `config:${path}`);
			assert.match(asked?.resolved ?? "", /gespeichert/);
			assert.equal(ai.brief.value.subjects.config?.form, `config:${path}`);
		});
	});

	it("is named anew for another conversation, for a reference belongs to one", async () => {
		backend.ai.store(talkId(1), "Old", [{ ask: "Old?", answer: [{ typ: "text", text: "Old." }] }]);
		await atAi(async (ai, _, ctx) => {
			const subject = { kind: "param", path: "pcc.k_max" } as const;
			const looked = await ai.look({ subject, conversation: "", language: "en" }, ctx);
			await ai.open({ conversation: talkId(1) }, ctx);
			await until(ai.talk, ({ state }) => state === "ready", within("the old one", ctx));
			const about = { subject, ref: looked.ref, draft: null };
			await ai.ask(question({ about, conversation: talkId(1) }), ctx);
			await stored(ai, ctx);
			assert.equal(questions()[0]?.gespraech_id, talkId(1));
			assert.ok(String(questions()[0]?.bezug_id).startsWith(`b_${talkId(1).slice(2)}_`));
		});
	});

	it("takes the backend's forms, and none for a run it can't tell from another", async () => {
		await atAi(async (ai, _, ctx) => {
			const { id, dir } = backend.runs[0]!;
			const run = { id, dir };
			const forms = [];
			for (const subject of [
				{ kind: "run", run },
				{ kind: "phase", run, phase: "PCC" },
				{ kind: "log", run, text: "an invented warning" },
				{ kind: "file", run, path: "outputs/stacked_rgb.fits" },
			] as const) {
				forms.push((await ai.look({ subject, conversation: "", language: "en" }, ctx)).form);
			}
			assert.deepEqual(forms, [
				"lauf:night-1",
				"phase:night-1:PCC",
				"log:night-1:0",
				"artefakt:night-1:outputs/stacked_rgb.fits",
			]);
			const sent = backend.ai.calls.filter(({ call }) => call === "POST /api/ki/bezug");
			assert.equal(sent[2]?.body.auswahl, "an invented warning");
			const look = (subject: Subject) => ai.look({ subject, conversation: "", language: "en" }, ctx);
			assert.equal((await look({ kind: "run", run: { id, dir: "/elsewhere" } })).code, "RUN_NOT_LISTED");
			assert.equal((await look({ kind: "file", run, path: "nowhere" })).code, "BEZUG_UNBEKANNT");
		});
	});
});

describe("a card", () => {
	const changes = [
		{ pfad: "registration.star_topk", wert: 120, grund: "invented" },
		{ pfad: "pcc.k_max", wert: 2.5 },
	];
	const withCard = async (work: (ai: Ai, table: Table, ctx: C) => Promise<void>): Promise<void> => {
		backend.ai.script = ({ say }) => {
			say({ typ: "werkzeug_aufruf", aufruf_id: "call_1", werkzeug: "tc_config_vorschlag", kurz: "{}" });
			say({ typ: "werkzeug_ergebnis", aufruf_id: "call_1", ok: true, code: "OK", kurz: "" });
			say(configCard(1, changes));
			say({ typ: "fertig", grund: "ende" });
		};
		await atAi(async (ai, table, ctx) => {
			await ai.ask(question(), ctx);
			await stored(ai, ctx);
			await until(ai.talk, ({ cards }) => cards[0]?.state === "waiting", within("the card", ctx));
			assert.deepEqual(table.draft!.value.edits, {}, "it changes nothing by itself");
			await work(ai, table, ctx);
		});
	};
	const card = cardId(1);
	const applies = () => backend.ai.calls.filter(({ call }) => call.endsWith("/anwenden"));

	it("gives the chosen values to the draft as the AI's, and is dismissed in the backend", () =>
		withCard(async (ai, table, ctx) => {
			assert.equal((await ai.take({ card, paths: ["pcc.k_max", "not.in.it"] }, ctx)).kind, "taken");
			await until(table.draft!, ({ edits }) => Object.keys(edits).length > 0, within("the draft", ctx));
			assert.deepEqual(table.draft!.value.edits, { "pcc.k_max": { json: "2.5", source: "2.5", from: "ai" } });
			assert.equal(backend.ai.cards.get(card)?.state, "verworfen");
			assert.equal(ai.talk.value.cards[0]?.state, "dismissed");
			assert.deepEqual(applies(), []);
			assert.equal((await ai.take({ card, paths: ["pcc.k_max"] }, ctx)).kind, "notWaiting");
		}));

	it("gives none of its values when the schema refuses one", () =>
		withCard(async (ai, table, ctx) => {
			backend.ai.put(configCard(1, [{ pfad: "registration.star_topk", wert: 1 }, changes[1]!]));
			const paths = ["registration.star_topk", "pcc.k_max"];
			await refused(ai.take({ card, paths }, ctx), "invalid", "valueRefused");
			assert.deepEqual(table.draft!.value.edits, {});
			assert.equal(backend.ai.cards.get(card)?.state, "wartet");
		}));

	it("that ran out still gives its values, one applied elsewhere doesn't", () =>
		withCard(async (ai, table, ctx) => {
			backend.ai.put(configCard(1, changes), "angewendet");
			const taken = await ai.take({ card, paths: ["pcc.k_max"] }, ctx);
			assert.deepEqual([taken.kind, taken.code], ["notWaiting", "applied"]);
			assert.equal((await ai.apply({ card, once: "confirm-1" }, ctx)).code, "applied");
			backend.ai.put(configCard(1, changes), "abgelaufen");
			assert.equal((await ai.apply({ card, once: "confirm-2" }, ctx)).code, "expired");
			assert.equal((await ai.take({ card, paths: ["pcc.k_max"] }, ctx)).kind, "taken");
			await until(table.draft!, ({ edits }) => "pcc.k_max" in edits, within("the draft", ctx));
			assert.deepEqual(applies(), []);
		}));

	it("is saved directly once, with one name per confirmation, and not past an open draft", () =>
		withCard(async (ai, table, ctx) => {
			await table.editParams!({ changes: [{ path: "pcc.k_max", typed: "2" }], from: "hand" }, ctx);
			assert.equal((await ai.apply({ card, once: "confirm-1" }, ctx)).kind, "draftOpen");
			await table.clearDraft!(ctx);
			const both = await Promise.all([
				ai.apply({ card, once: "confirm-2" }, ctx),
				ai.apply({ card, once: "confirm-2" }, ctx),
			]);
			assert.deepEqual(
				both.map(({ kind }) => kind),
				["applied", "applied"],
			);
			assert.deepEqual(
				applies().map(({ body }) => body),
				[{ einmal_id: "confirm-2" }],
			);
		}));

	it("without an answer is looked up, never sent again", () =>
		withCard(async (ai, _, ctx) => {
			backend.ai.onApply = "lose";
			assert.equal((await ai.apply({ card, once: "confirm-1" }, ctx)).kind, "unclear");
			assert.equal(applies().length, 1);
			backend.ai.onApply = "vanish";
			assert.equal((await ai.apply({ card, once: "confirm-2" }, ctx)).kind, "applied");
			assert.equal(applies().length, 2);
		}));

	it("that acts on a run is carried out by nobody here, but dismissed", () =>
		withCard(async (ai, table, ctx) => {
			backend.ai.put({ ...configCard(1, []), werkzeug: "tc_lauf_starten", argumente: { name: "made up" } });
			assert.equal((await ai.apply({ card, once: "confirm-1" }, ctx)).kind, "notHere");
			assert.equal((await ai.take({ card, paths: ["pcc.k_max"] }, ctx)).kind, "none");
			assert.deepEqual(applies(), []);
			assert.equal((await ai.dismiss({ card }, ctx)).kind, "dismissed");
			assert.deepEqual(table.draft!.value.edits, {});
		}));
});

describe("the conversations", () => {
	it("are found, opened for everyone, and deleted, but not while one is answered", async () => {
		backend.ai.store(talkId(1), "First", [{ ask: "One?", answer: [{ typ: "text", text: "Uno." }] }]);
		backend.ai.store(talkId(2), "Second", [{ ask: "Two?", answer: [{ typ: "text", text: "Dos." }] }]);
		let release = () => {};
		backend.ai.script = async (asked) => {
			await new Promise<void>((resolve) => {
				release = resolve;
			});
			return usualScript(asked);
		};
		await atAi(async (ai, _, ctx) => {
			assert.deepEqual(
				(await ai.find({ query: "dos", from: "" }, ctx)).items.map(({ title }) => title),
				["Second"],
			);
			await ai.open({ conversation: talkId(1) }, ctx);
			await until(ai.talk, ({ title }) => title === "First", within("the first", ctx));
			await refused(ai.open({ conversation: "../x" }, ctx), "invalid", "noTalk");
			await ai.ask(question({ conversation: talkId(1) }), ctx);
			await refused(ai.open({ conversation: talkId(2) }, ctx), "invalid", "goesOn");
			await refused(ai.remove({ conversation: talkId(1) }, ctx), "invalid", "goesOn");
			release();
			await stored(ai, ctx);
			await ai.remove({ conversation: talkId(1) }, ctx);
			await until(ai.talk, ({ id }) => id === "", within("a new one", ctx));
			assert.deepEqual([...backend.ai.talks.keys()], [talkId(2)]);
		});
	});

	it("that are answered elsewhere take no question and aren't deleted, and nothing is tried again", async () => {
		backend.ai.store(talkId(1), "First", [{ ask: "One?", answer: [{ typ: "text", text: "Uno." }] }]);
		backend.ai.isBusy = true;
		await atAi(async (ai, _, ctx) => {
			await ai.open({ conversation: talkId(1) }, ctx);
			await until(ai.talk, ({ state }) => state === "ready", within("it", ctx));
			const asked = await ai.ask(question({ conversation: talkId(1) }), ctx);
			assert.deepEqual([asked.kind, asked.code], ["refused", "GESPRAECH_BESCHAEFTIGT"]);
			assert.equal(ai.answer.value, null);
			await refused(ai.remove({ conversation: talkId(1) }, ctx), "invalid", "goesOn");
			assert.equal(questions().length, 1);
			assert.equal(backend.ai.talks.size, 1);
			backend.ai.isBusy = false;
			assert.equal((await ai.ask(question({ conversation: talkId(1) }), ctx)).kind, "asked");
			await stored(ai, ctx);
		});
	});

	it("says that the one shown was deleted elsewhere", async () => {
		backend.ai.store(talkId(1), "First", [{ ask: "One?", answer: [{ typ: "text", text: "Uno." }] }]);
		await atAi(async (ai, _, ctx) => {
			await ai.open({ conversation: talkId(1) }, ctx);
			await until(ai.talk, ({ state }) => state === "ready", within("it", ctx));
			backend.ai.talks.clear();
			await ai.refresh(ctx);
			assert.equal(ai.talk.value.state, "gone");
		});
	});

	it("tells the learning history, and leaves a run out by its reason alone", async () => {
		await atAi(async (ai, _, ctx) => {
			assert.deepEqual(
				(await ai.learned(ctx)).map(({ run, excluded }) => [run, excluded]),
				[
					["night-1", false],
					["night-2", false],
				],
			);
			assert.equal((await ai.snapshots({ uid: "uid-night-1" }, ctx)).length, 2);
			const text = await ai.snapshot({ uid: "uid-night-1", id: "snapshot_1" }, ctx);
			assert.ok(text.includes("snapshot_1") && text.length < 2000, "its long parts are shortened");
			await ai.exclude({ uid: "uid-night-1", why: "invalid_data" }, ctx);
			assert.equal((await ai.learned(ctx))[0]?.why, "invalid_data");
			await ai.exclude({ uid: "uid-night-1", why: null }, ctx);
			assert.equal((await ai.learned(ctx))[0]?.excluded, false);
			assert.equal((await ai.learned(ctx))[0]?.preview, true);
			assert.deepEqual(await ai.share({ ref: "b_1" }, ctx), { id: "b_1", until: "2030-01-01T12:15:00Z" });
			assert.equal(await ai.preview({ uid: "uid-night-1" }, ctx), "data:image/png;base64,iVBORw==");
			await ai.relink({ uid: "uid-night-1", dir: "/made-up/moved" }, ctx);
			assert.deepEqual(backend.ai.calls.at(-1), {
				call: "POST /api/pi/run-contexts/uid-night-1/relink",
				body: { confirmed: true, run_dir: "/made-up/moved" },
			});
		});
	});
});

describe("who may use it", () => {
	const denied = (who: PiRoamPrincipal, params: { workspace: typeof k.pi; table: TableId; pi: typeof k.pi }) =>
		k.host.root(
			async (ctx) => {
				await assert.rejects(ctx.get(AiTalk, params), (error: { code?: string }) => error.code === "forbidden");
			},
			context,
			{ principal: who },
		);

	it("is an Admin at the Pi's root alone: no Editor, no Admin of a session or its table", async () => {
		const table = await k.thingIn(k.pi);
		const ben = await k.person("Ben");
		await k.role(k.pi, table, { kind: "person", person: ben.person }, "admin");
		await denied(ben, { pi: k.pi, workspace: k.pi, table });
		const session = await k.workspace(ids.session("s1"));
		await k.role(session, session, { kind: "person", person: ben.person }, "admin");
		const own = await k.thingIn(session);
		await denied(ben, { pi: k.pi, workspace: session, table: own });
		// Naming the own place as the Pi's doesn't help.
		await denied(ben, { pi: session, workspace: session, table: own });
		assert.equal(questions().length, 0);
	});

	it("loses it at once with the role, and asks nothing more", async () => {
		const ann = await admin("Ann");
		const table = await k.thingIn(k.pi);
		await holding(ann, table, async (ai, _, ctx) => {
			await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "editor");
			await until(ai.state, ({ kind }) => kind === "failed", within("the denial", ctx));
			await assert.rejects(ai.ask(question(), ctx));
		});
		assert.equal(questions().length, 0);
	});

	it("keeps the settings to an owner, an Admin of the Pi asks with them", async () => {
		const table = await k.thingIn(k.pi);
		const ann = await admin("Ann");
		await k.host.root(
			async (ctx) => {
				await assert.rejects(
					ctx.get(AiSettings, { table }),
					(error: { code?: string }) => error.code === "forbidden",
				);
			},
			context,
			{ principal: ann },
		);
	});
});

describe("the settings", () => {
	const KEY = "sk-invented-0123456789abcdef";
	const asOwner = async (work: (settings: Reference<typeof AiSettings>, ai: Ai, ctx: C) => Promise<void>) => {
		const table = await k.thingIn(k.pi);
		const ann = await admin("Ann");
		await k.things.setOwner({ person: ann.person, owner: true }, context);
		await holding(ann, table, async (ai, _, ctx) => work(await ctx.get(AiSettings, { table }), ai, ctx));
	};

	/** What a page names with a press: the settings as they are now. */
	const seenIn = async (settings: Reference<typeof AiSettings>, ctx: C) => {
		const { backend: from, stamp } = await settings.read(ctx);
		return { backend: from, stamp };
	};

	it("hand a key on and show it nowhere: not in an answer, an error, the state or the store", async () => {
		await asOwner(async (settings, ai, ctx) => {
			backend.ai.keys.clear();
			const told: unknown[] = [];
			const seen = await seenIn(settings, ctx);
			told.push(await settings.setKey({ seen, offer: "invented", key: ` ${KEY} ` }, ctx));
			assert.equal(backend.ai.keys.get("invented"), KEY);
			const now = await settings.read(ctx);
			assert.equal(now.keys.invented?.state, "stored");
			await until(ai.setup, (setup) => setup?.offers[0]?.key === "stored", within("the key", ctx));
			// A backend that says it back.
			backend.instead.set("/api/ki/key/invented", (_request, response) => {
				response.writeHead(400, { "Content-Type": "application/json" });
				return response.end(JSON.stringify({ error: { code: "INVALID_ARGUMENTS", message: `no: ${KEY}` } }));
			});
			told.push(await settings.setKey({ seen, offer: "invented", key: KEY }, ctx));
			told.push(now, ai.setup.value, ai.talk.value, ai.answer.value, ai.usage.value, k.world.errors);
			assert.ok(!JSON.stringify(told).includes(KEY));
			backend.instead.clear();
			assert.equal((await settings.removeKey({ seen, offer: "invented" }, ctx)).kind, "saved");
			assert.equal((await settings.read(ctx)).keys.invented?.state, "missing");
		});
		const { readFile } = await import("node:fs/promises");
		for (const end of ["", "-wal"]) {
			const kept = await readFile(`${k.world.path}${end}`).catch(() => Buffer.alloc(0));
			assert.ok(!kept.includes(KEY));
		}
	});

	it("change one part at a time, and not over what someone else changed", async () => {
		await asOwner(async (settings, ai, ctx) => {
			const seen = await seenIn(settings, ctx);
			const choice = { offer: "invented", model: "model-b", effort: "high" } as const;
			assert.equal((await settings.change({ seen, change: { part: "choice", choice } }, ctx)).kind, "saved");
			const [put] = backend.ai.calls.filter(({ call }) => call === "PUT /api/ki/einstellungen");
			assert.deepEqual(put?.body, { wahl: { angebot: "invented", modell: "model-b", effort: "high" } });
			await until(ai.setup, (setup) => setup?.choice.model === "model-b", within("the model", ctx));
			const late = await settings.change({ seen, change: { part: "budget", budget: 5 } }, ctx);
			assert.equal(late.kind, "moved");
			assert.deepEqual(backend.ai.settings.budget, { monat_usd: 10 });
			const again = await settings.read(ctx);
			const limits = { ...again.limits, rounds: 13 };
			const { stamp } = again;
			const no = await settings.change({ seen: { ...seen, stamp }, change: { part: "limits", limits } }, ctx);
			assert.deepEqual([no.kind, no.words], ["refused", "grenzen.max_runden ist erfunden falsch"]);
		});
	});

	it("test a connection only once it is confirmed, for that costs tokens", async () => {
		await asOwner(async (settings, _, ctx) => {
			const seen = await seenIn(settings, ctx);
			const probe = { seen, offer: "invented", model: "model-a" };
			assert.equal((await settings.probe({ ...probe, confirmed: false }, ctx)).code, "NOT_CONFIRMED");
			assert.ok(backend.ai.calls.every(({ call }) => !call.endsWith("/pruefen")));
			assert.deepEqual((await settings.probe({ ...probe, confirmed: true }, ctx)).ms, 321);
			assert.deepEqual(
				(await settings.models({ seen, offer: "invented" }, ctx)).models.map(({ id }) => id),
				["model-c"],
			);
		});
	});
});

it("says that the backend keeps its AI to its own machine", async () => {
	backend.ai.isOff = true;
	const table = await k.thingIn(k.pi);
	await k.host.root(
		async (ctx) => {
			const ai = await ctx.get(AiTalk, { pi: k.pi, workspace: k.pi, table });
			await until(ai.reach, ({ state }) => state === "failed", within("the failure", ctx));
			assert.equal(ai.reach.value.closed, true);
		},
		context,
		{ principal: await admin("Ann") },
	);
});
