// What needs no server of the AI: a stored conversation read as plain text, its costs, the budget's outlook, its texts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resumeDiffers, startDiffers, type Want, wantOf } from "../ai/acting.ts";
import { isFree, outlookOf } from "../ai/costs.ts";
import { aiMessages } from "../ai/messages.ts";
import type { Setup, Usage } from "../ai/model.ts";
import { cardOf, talkOf } from "../ai/reading.ts";
import { formOf } from "../ai/subjects.ts";
import { actionCard, cardId, configCard, talkId } from "./fake-ai.ts";

const usage: Usage = { month: "2030-01", spent: 1, reserved: 0, budget: 10, unpriced: false, models: [] };
const price = { input: 2, output: 10, cacheWrite: null, cacheRead: null, tiers: [] };
const offer = { id: "a", name: "A", models: ["m"], needsKey: true, images: true, key: "stored" } as const;
const setup: Setup = {
	backend: "http://127.0.0.1:1",
	mode: "write",
	offers: [{ ...offer, models: ["m"] }],
	choice: { offer: "a", model: "m", effort: "" },
	limits: { rounds: 12, outputTokens: 16_000, seconds: 300 },
	prices: { m: price },
	fromPi: {},
	budget: 10,
};

describe("the budget's outlook", () => {
	it("reckons as the backend does: a third of the bytes in, the whole limit out", () => {
		const { state, left, round, rounds } = outlookOf(setup, usage, 300_000);
		assert.deepEqual([state, left, round, rounds], ["enough", 9, 0.36, 25]);
	});

	it("sets the dearer way into the cache aside, at the tier a request reaches or would with a quarter more", () => {
		const rate = { input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.1 };
		const tiers = [
			{ from: 100_001, input: 2, output: 10, cacheWrite: null, cacheRead: null },
			{ from: 200_000, input: 4, output: 20, cacheWrite: 5, cacheRead: 0.4 },
		];
		const at = (tokens: number) =>
			outlookOf({ ...setup, prices: { m: { ...rate, tiers } } }, usage, tokens * 3).round?.toFixed(6);
		assert.equal(at(80_000), ((80_000 * 1.25 + 16_000 * 5) / 1e6).toFixed(6));
		assert.equal(at(80_001), ((80_001 * 2 + 16_000 * 10) / 1e6).toFixed(6));
		assert.equal(at(159_999), ((159_999 * 2 + 16_000 * 10) / 1e6).toFixed(6));
		assert.equal(at(160_000), ((160_000 * 5 + 16_000 * 20) / 1e6).toFixed(6));
	});

	it("says that the budget is nearly used up, that it doesn't cover a round, and that there is none", () => {
		const at = (spent: number, more: Partial<Usage> = {}) =>
			outlookOf(setup, { ...usage, spent, ...more }, 3000).state;
		assert.deepEqual(
			[at(1), at(9.2), at(9.5), at(9.9), at(12)],
			["enough", "nearly", "nearly", "reached", "reached"],
		);
		assert.equal(at(9.5, { reserved: 0.4 }), "reached");
		assert.equal(at(500, { budget: null }), "none");
		assert.equal(outlookOf({ ...setup, prices: {} }, usage, 0).state, "noPrice");
		assert.equal(outlookOf({ ...setup, prices: {} }, { ...usage, budget: null }, 0).state, "none");
	});

	it("knows when no model is asked at all", () => {
		assert.equal(isFree(setup), false);
		assert.equal(isFree({ ...setup, offers: [{ ...offer, models: ["m"], key: "missing" }] }), true);
		assert.equal(isFree({ ...setup, offers: [{ ...offer, models: ["m"], key: "missing", needsKey: false }] }), false);
		assert.equal(isFree({ ...setup, choice: { offer: "b", model: "m", effort: "" } }), true);
	});
});

describe("a stored conversation", () => {
	const id = talkId(1);
	const at = (second: number) => `2030-01-06T12:00:0${second}Z`;
	const card = configCard(1, [{ pfad: "pcc.k_max", wert: 2.5, grund: "\u001b[31mwhy\u001b[0m" }]);
	const spent = (second: number, cost: number | null) => ({
		...{ zeit: at(second), eingabe_tokens: 10, cache_lesen_tokens: 90, ausgabe_tokens: 5, kosten: cost },
	});
	const stored = {
		gespraech_id: id,
		titel: "\u202etitle\u0007",
		nachrichten: [
			{
				...{ rolle: "person", zeit: at(1) },
				teile: [
					{ typ: "text", text: "First?" },
					{ typ: "text", bezug_id: "b_1", form: "config:pcc.k_max", text: 'From the program.\n{"gespeichert":3}' },
					{ typ: "text", notiz: true, text: "A card was dismissed." },
				],
			},
			{
				...{ rolle: "modell", quelle: "modell", modell: "m", zeit: at(2) },
				teile: [
					{ typ: "anbieter_roh", block: { thinking: "not shown" } },
					{ typ: "text", text: "Let me \u001b]0;owned\u0007look." },
					{ typ: "werkzeug_aufruf", aufruf_id: "call_1", werkzeug: "tc_config_vorschlag", eingabe: { a: 1 } },
				],
			},
			{
				...{ rolle: "werkzeug", zeit: at(2) },
				teile: [
					{
						...{ typ: "werkzeug_ergebnis", aufruf_id: "call_1", ok: false },
						inhalt: [{ typ: "text", text: '{"ok":false,"code":"READ_ONLY","meldung":"no"}' }],
					},
				],
			},
			{ rolle: "modell", quelle: "modell", modell: "m", zeit: at(3), teile: [{ typ: "text", text: "Done." }] },
			{ rolle: "person", zeit: at(5), teile: [{ typ: "text", text: "Second?" }] },
		],
		karten: [card],
		verbrauch: [spent(2, 0.01), spent(3, 0.02), spent(6, null)],
	};

	it("tells questions with what went along, answers with their tools and cards, and each its cost", () => {
		const talk = talkOf(stored, id)!;
		assert.equal(talk.title, "title");
		assert.deepEqual(
			talk.entries.map(({ by }) => by),
			["person", "model", "person"],
		);
		const [first, answer, second] = talk.entries;
		assert.deepEqual(first?.parts, [{ kind: "text", text: "First?" }]);
		assert.deepEqual([first?.subject, first?.notes], ["config:pcc.k_max", ["A card was dismissed."]]);
		assert.match(first?.resolved ?? "", /"gespeichert": 3/);
		assert.deepEqual(answer?.parts, [
			{ kind: "text", text: "Let me look." },
			{
				...{ kind: "tool", call: "call_1", tool: "tc_config_vorschlag" },
				input: '{"a":1}',
				code: "READ_ONLY",
				words: "no",
			},
			{ kind: "card", card: cardId(1) },
			{ kind: "text", text: "Done." },
		]);
		assert.deepEqual(answer?.cost, { rounds: 2, input: 200, output: 10, cost: 0.03, estimated: false });
		assert.deepEqual(second?.cost, { rounds: 1, input: 100, output: 5, cost: null, estimated: false });
		assert.ok(!JSON.stringify(talk).includes("not shown"));
		assert.equal(talk.cards[0]?.changes[0]?.why, "why");
	});

	it("is none when it is another one, or no conversation", () => {
		assert.equal(talkOf(stored, talkId(2)), undefined);
		assert.equal(talkOf({ gespraech_id: id }, id), undefined);
	});

	it("takes no card without an id of the backend's own", () => {
		assert.equal(cardOf({ ...card, karte_id: "../../x" }), undefined);
		assert.equal(cardOf("text"), undefined);
	});
});

describe("a card that acts on runs", () => {
	const want = (tool: string, args: Record<string, unknown>) => wantOf(cardOf(actionCard(1, tool, args))!);
	const why = (wanted: Want) => (wanted.kind === "no" ? [wanted.why, wanted.what] : wanted);

	it("tells what one of the table's looks can be filled in with", () => {
		assert.deepEqual(want("tc_lauf_fortsetzen", { lauf: "night/Ha", ab_phase: "PCC", yaml: "" }), {
			...{ kind: "resume", run: "night/Ha", from: "PCC" },
		});
		assert.deepEqual(want("tc_lauf_stoppen", { lauf: "night" }), { kind: "stop", run: "night" });
		assert.deepEqual(want("tc_lauf_starten", { eingabe_ordner: ["/a b/ü"], name: "M 31", farbmodus: "OSC" }), {
			...{ kind: "start", folder: "/a b/ü", name: "M 31", mode: "OSC" },
		});
		// A config of its own, however long: its text is read as the look opens, and counts before a version.
		const own = { lauf: "night", ab_phase: "PCC", config_revision: "r1" };
		const resumed = { kind: "resume", run: "night", from: "PCC" };
		assert.deepEqual(want("tc_lauf_fortsetzen", own), { ...resumed, own: { revision: "r1" } });
		assert.deepEqual(want("tc_lauf_fortsetzen", { ...own, yaml: "a: 1\n".repeat(3000) }), {
			...{ ...resumed, own: { revision: "" } },
		});
		// Not as it is shown: that is shortened.
		const folder = `/${"long".repeat(400)}`;
		assert.deepEqual(want("tc_lauf_starten", { eingabe_ordner: [folder] }), {
			...{ kind: "start", folder, name: "", mode: "" },
		});
	});

	it("is told apart from what a look would send, by each value that differs", () => {
		const start = { kind: "start", folder: "/a/", name: "M 31", mode: "OSC" } as const;
		const item = { filter: "", folder: "/a", pattern: "", files: 40, flat: "" };
		const plan = { items: [item], name: "M_31", mode: "OSC", config: "saved" as const, changes: [] };
		const changes = [{ key: "pcc.k_max", before: "3", after: "2.5" }];
		assert.deepEqual(startDiffers(start, plan), []);
		assert.deepEqual(startDiffers(start, { ...plan, changes }), [], "the saved config is sent, whatever is open");
		const other = { ...plan, items: [{ ...item, folder: "/b" }], name: "M_33", mode: "MONO", changes };
		assert.deepEqual(startDiffers(start, { ...other, config: "draft" }), [
			{ of: "folder", card: "/a/", sent: "/b" },
			{ of: "name", card: "M 31", sent: "M_33" },
			{ of: "mode", card: "OSC", sent: "MONO" },
			{ of: "config", card: "", sent: "pcc.k_max = 2.5" },
		]);
		assert.deepEqual(startDiffers(start, { ...plan, items: [{ ...item, filter: "Ha", pattern: "ha_*" }] }), [
			{ of: "filter", card: "", sent: "Ha: ha_*" },
		]);
		// What the card leaves open can't differ.
		assert.deepEqual(startDiffers({ ...start, name: "", mode: "" }, { ...plan, name: "run", mode: "MONO" }), []);
		const brought = { ...start, own: { revision: "" } };
		assert.deepEqual(startDiffers(brought, { ...plan, config: "text", changes }, true), [], "the card's own config");
		assert.deepEqual(startDiffers(brought, { ...plan, config: "text", changes }), [
			{ of: "text", card: "", sent: "pcc.k_max = 2.5" },
		]);
		assert.deepEqual(startDiffers(brought, plan), [{ of: "text", card: "", sent: "" }]);
		const resume = { kind: "resume", run: "night", from: "PCC" } as const;
		assert.deepEqual(resumeDiffers(resume, { from: "PCC", options: [] }), []);
		assert.deepEqual(resumeDiffers(resume, { from: "BGE", options: [] }), [
			{ of: "phase", card: "PCC", sent: "BGE" },
		]);
	});

	it("takes the live editor's export for the table's own, and nothing else of it", () => {
		const given = { operation: "export", sitzung: "s", ziel: "fits" };
		assert.deepEqual(want("tc_live_editor", given), { kind: "export", format: "fits" });
	});

	it("is locked for whatever the table would leave out or can't tell", () => {
		const resume = { lauf: "night", ab_phase: "PCC" };
		const lights = { eingabe_ordner: ["/a"] };
		for (const [tool, args, expected] of [
			["tc_live_editor", { operation: "setzen", sitzung: "s" }, ["export", ""]],
			["tc_lauf_loeschen", { lauf: "night" }, ["notHere", ""]],
			["tc_lauf_fortsetzen", { ...resume, config_revision: "r\u202e1" }, ["unreadable", "config_revision"]],
			["tc_lauf_fortsetzen", { ...resume, force: true }, ["more", "force"]],
			["tc_lauf_fortsetzen", { ...resume, ab_phase: "REGISTRATION" }, ["phase", "REGISTRATION"]],
			["tc_lauf_fortsetzen", { ...resume, ab_phase: ["PCC"] }, ["unreadable", "ab_phase"]],
			["tc_lauf_fortsetzen", { ...resume, lauf: "ni\u202eght" }, ["unreadable", "lauf"]],
			["tc_lauf_stoppen", {}, ["unreadable", "lauf"]],
			["tc_lauf_stoppen", { lauf: "x".repeat(5000) }, ["unreadable", "lauf"]],
			["tc_lauf_starten", { ...lights, muster: "*.fits" }, ["pattern", "*.fits"]],
			["tc_lauf_starten", { eingabe_ordner: ["/a", "/b"] }, ["folders", "2"]],
			["tc_lauf_starten", { eingabe_ordner: ["/a\u200b"] }, ["unreadable", "eingabe_ordner"]],
			["tc_lauf_starten", { eingabe_ordner: "/a" }, ["unreadable", "eingabe_ordner"]],
		] as const) {
			assert.deepEqual(why(want(tool, args)), expected, JSON.stringify([tool, args]).slice(0, 100));
		}
	});
});

it("makes no form of a run whose id isn't its own", () => {
	const run = { id: "night", dir: "/a", name: "", status: "", modified: "" };
	const draft = { rev: 0, edits: {}, situations: [] };
	const code = (runs: (typeof run)[], id = "night") => {
		const form = formOf({ kind: "run", run: { id, dir: "/a" } }, runs, draft);
		return form.ok ? form.form : form.code;
	};
	assert.equal(code([run]), "lauf:night");
	assert.equal(code([run, { ...run, dir: "/b" }]), "RUN_AMBIGUOUS");
	assert.equal(code([{ ...run, id: "a:b" }], "a:b"), "RUN_AMBIGUOUS");
	assert.equal(code([]), "RUN_NOT_LISTED");
});

describe("the texts of the AI", () => {
	const text = (locale: string, key: string, ...values: unknown[]): unknown => {
		const found: unknown = aiMessages.translations.find((one) => one.locale === locale)?.messages[key];
		return typeof found === "function" ? found(...values) : found;
	};

	it("say every code of the backend and the plugin in both languages", () => {
		for (const locale of ["en", "de"]) {
			for (const code of [
				...[
					"KI_AUS",
					"KEIN_ANGEBOT",
					"BUDGET_ERREICHT",
					"PREIS_FEHLT",
					"GESPRAECH_BESCHAEFTIGT",
					"GESPRAECH_UNBEKANNT",
				],
				...["BEZUG_UNBEKANNT", "BEZUG_VERALTET", "READ_ONLY", "KEY_FEHLT", "KEY_UNGUELTIG", "MODELL_UNBEKANNT"],
				...["ANFRAGE_UNGUELTIG", "RATENLIMIT", "ANBIETER_UEBERLASTET", "NETZ", "UMLEITUNG", "ZIEL_UNSICHER"],
				...["ZEITLIMIT", "ANTWORT_UNLESBAR", "PREVIEW_EXPIRED", "PREVIEW_STATE_CHANGED", "PREVIEW_PLAN_MISMATCH"],
				...["PREVIEW_APPLIED", "PREVIEW_DISMISSED", "PREVIEW_APPLYING", "NOT_FOUND", "INTERNAL"],
				...[
					"RUN_NOT_LISTED",
					"RUN_AMBIGUOUS",
					"RUN_ID_AMBIGUOUS",
					"TOO_LONG",
					"unreachable",
					"timeout",
					"badAnswer",
				],
			]) {
				assert.ok(String(text(locale, "failed", code, "words")).length > code.length, `${locale} ${code}`);
				assert.ok(!String(text(locale, "failed", code, "")).includes(code), `${locale} ${code}`);
			}
		}
		assert.equal(text("en", "failed", "NEW_ONE", "words"), "NEW_ONE: words");
	});

	it("name what a question was about", () => {
		assert.equal(text("de", "subject", "phase:night-1:PCC"), "Phase PCC (night-1)");
		assert.equal(text("de", "subject", "log:night-1:0"), "Protokolleintrag (night-1)");
		assert.equal(text("en", "subject", "artefakt:night-1:outputs/a.fits"), "File outputs/a.fits (night-1)");
		assert.equal(text("en", "subject", "something else"), "something else");
	});

	it("write money with as many digits as it needs", () => {
		assert.equal(text("de", "money", 9.672634), "9,67 USD");
		assert.equal(text("en", "money", 0.0191), "0.0191 USD");
		assert.equal(text("en", "money", 0), "0.00 USD");
	});
});
