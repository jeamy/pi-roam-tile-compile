// Cards of the AI that start, resume or stop a run, in a real browser: a press on one opens the table's own look, filled
// in, and sends nothing; what is confirmed there goes the usual way, once; and what can't be filled in is locked.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	person,
	SHOTS,
	targetPath,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../../contract.ts";
import { actionCard, cardId, type Message } from "../fake-ai.ts";
import { FakeBackend, type FakeRun, finishedRun } from "../fake-backend.ts";
import { CONFIG, RESUME_SCHEMA } from "../fake-config.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const LIGHTS = "/made-up/lights";

let backend: FakeBackend;
let older: FakeRun;
let newer: FakeRun;
let page: OpenedPage | undefined;
const old = (id: string, day: number) => {
	const run = finishedRun(id, { day });
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	run.config = CONFIG;
	return run;
};
beforeEach(async () => {
	older = old("night-1", 5);
	newer = old("night-2", 7);
	backend = await FakeBackend.start(newer, older);
	backend.schema = RESUME_SCHEMA;
	backend.folders[LIGHTS] = Array.from({ length: 40 }, (_, n) => ({ name: `light_${n}.fits`, type: "file" as const }));
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	assert.ok(backend.ai.calls.every(({ call }) => !call.endsWith("/anwenden")));
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function open({ viewport = DESKTOP, language = "en-GB" }: { viewport?: Viewport; language?: string } = {}) {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport,
			colorScheme: "light",
			as: async (server, ctx) => {
				const { pi } = await thingsStore(server.host, ctx);
				return person(server, { name: "Ann", in: [pi], role: "admin" }, ctx);
			},
			ownServer: "each case has a backend of its own",
		},
		context,
	);
	page = opened;
	const things = await thingsStore(opened.server.host, context);
	const { pi } = things;
	const table = await things.make({ kind: TableKind.name, name: "Nights", workspace: pi, input: {}, by: BY }, context);
	const { browser } = opened;
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
	await opened.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	await shows("[data-tile-compile]");
	return browser;
}
const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
const gone = (selector: string) => page!.browser.wait(`${find(selector)} === null`);
const says = (selector: string, text: string) =>
	page!.browser.wait(`(${find(selector)}?.textContent ?? "").includes(${JSON.stringify(text)})`);
const count = (selector: string) =>
	page!.browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const click = async (selector: string) => {
	await page!.browser.wait(`${find(selector)}?.disabled === false || ${find(selector)}?.disabled === undefined`);
	await shows(selector);
	await page!.browser.evaluate(`${find(selector)}.scrollIntoView({ block: "center" })`);
	await page!.browser.settled(selector);
	await page!.browser.click(selector);
};
/** Presses a question's last button: by the page, as the sheet may still be moving to its place. */
const confirm = async (sheet: string) => {
	await shows(`${sheet} [data-things-confirm-go]`);
	await page!.browser.evaluate(`${find(`${sheet} [data-things-confirm-go]`)}.click()`);
};
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `ki_card-${name}.png`));
}
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
const question = () => page!.browser.evaluate<string>(`${find("[data-ai-question]")}.value`);
// Called, not read: an assertion on a list would be taken for its type from there on.
const starts = () => backend.starts;
const wrote = () => backend.ai.calls.map(({ call }) => call.split("/").at(-1));

/** Opens the AI, and has it answer with these cards. */
async function proposed(...cards: readonly (readonly [tool: string, args: Message, title?: string])[]) {
	backend.ai.script = ({ say }) => {
		say({ typ: "text", text: "I propose this." });
		cards.forEach(([tool, args, title], n) => {
			say({ typ: "werkzeug_aufruf", aufruf_id: `call_${n + 1}`, werkzeug: tool, kurz: "{}" });
			say({ typ: "werkzeug_ergebnis", aufruf_id: `call_${n + 1}`, ok: true, code: "OK", kurz: "" });
			say(actionCard(n + 1, tool, args, title));
		});
		say({ typ: "fertig", grund: "ende" });
	};
	await click("[data-view=ai], [data-card=ai]");
	await shows("[data-ai-question]");
	await page!.browser.type("[data-ai-question]", "What now?");
	await click("[data-ai-send]");
	await shows(`[data-ai-entry=model] [data-ai-card=${cardId(cards.length)}][data-state=waiting]`);
}
const of = (n: number, selector: string) => `[data-ai-card=${cardId(n)}] ${selector}`;

describe("a card on a desktop", { skip: BROWSER_SKIP }, () => {
	it("opens the resume of its run at its phase, which is sent when it is confirmed there, and tells the AI", async () => {
		await open();
		await proposed(["tc_lauf_fortsetzen", { lauf: "night-1", ab_phase: "PCC" }, "Resume night-1"]);
		await says(of(1, ""), "The table then shows night-1, for everyone at it.");
		await shot("resume");
		await click(of(1, "[data-card-open]"));
		await shows("[data-large=resume] [data-resume=ready]");
		await says("[data-large=resume]", "night-1");
		await says("[data-carried]", 'Filled in from the AI\'s card "Resume night-1"');
		assert.equal(await page!.browser.evaluate(`${find("[data-choose-entry=PCC] input")}.checked`), true);
		await shot("resume-look");
		assert.deepEqual([backend.resumes, backend.ai.calls], [[], []], "opening it sends nothing");
		await click("[data-resume-go]");
		await confirm("[data-resume-confirm]");
		await shows("[data-large=monitor]");
		assert.deepEqual(
			backend.resumes.map(({ body }) => body.from_phase),
			["PCC"],
		);
		assert.deepEqual(wrote(), ["verwerfen"]);
		await click("[data-view=ai]");
		await shows(`[data-ai-card=${cardId(1)}][data-state=dismissed]`);
		assert.equal(await count(of(1, "[data-card-open]")), 0);
		assert.match(await question(), /Note on the card "Resume night-1".*: run night-1 resumed from PCC$/);
		assert.equal(backend.ai.questions.length, 1, "the note waits for a person");
		clean();
	});

	it("opens the live editor's export, which asks before it writes, and is dismissed once it did", async () => {
		await open();
		await click("[data-view=editor]");
		await click("[data-editor-open]");
		await shows("[data-export]");
		await proposed(["tc_live_editor", { operation: "export", ziel: "png", sitzung: "s" }, "Export"]);
		await click(of(1, "[data-card-export]"));
		await shows("[data-large=editor] [data-export-asked]");
		await shot("export");
		assert.deepEqual(wrote(), [], "opening it writes nothing");
		await click("[data-export-write]");
		await says("[data-exported]", ".png");
		await click("[data-view=ai]");
		await shows(`[data-ai-card=${cardId(1)}][data-state=dismissed]`);
		assert.deepEqual(wrote(), ["verwerfen"]);
		clean();
	});

	it("sends nothing once it ran out while the look was open, until it is left out of it", async () => {
		await open();
		await proposed(["tc_lauf_fortsetzen", { lauf: "night-2", ab_phase: "BGE" }]);
		await click(of(1, "[data-card-open]"));
		await shows("[data-resume=ready]");
		backend.ai.cards.get(cardId(1))!.state = "abgelaufen";
		await click("[data-resume-go]");
		await confirm("[data-resume-confirm]");
		await says("[data-went=card]", "Not started: the AI's card can't be used. Not possible: the card has expired.");
		await shot("expired");
		assert.deepEqual(backend.resumes, []);
		await click("[data-carried-drop]");
		await gone("[data-carried]");
		await shows("[data-resume=ready]");
		await click("[data-resume-go]");
		await confirm("[data-resume-confirm]");
		await shows("[data-large=monitor]");
		assert.equal(backend.resumes.length, 1);
		assert.deepEqual(backend.ai.calls, []);
	});

	it("says what is another than it proposes before that is sent, stays open then, and tells the AI", async () => {
		await open();
		await proposed(["tc_lauf_fortsetzen", { lauf: "night-2", ab_phase: "PCC" }, "Resume night-2"]);
		await click(of(1, "[data-card-open]"));
		await shows("[data-resume=ready]");
		assert.equal(await count("[data-differs]"), 0);
		await click("[data-choose-entry=BGE] input");
		await says("[data-carried] [data-differs-of=phase]", "Phase: BGE; the card has PCC");
		await shows("[data-resume=ready]");
		await shot("differs");
		await click("[data-resume-go]");
		await says("[data-resume-confirm] [data-differs]", "Phase: BGE; the card has PCC");
		await shot("differs-confirm");
		await confirm("[data-resume-confirm]");
		await shows("[data-large=monitor]");
		assert.equal(backend.resumes[0]?.body.from_phase, "BGE");
		await click("[data-view=ai]");
		await shows(`[data-ai-card=${cardId(1)}][data-state=waiting]`);
		assert.match(
			await question(),
			/something else than it proposes: run night-2 resumed from BGE\. Phase: BGE; the card has PCC\. The card is still open\.$/,
		);
		assert.deepEqual(backend.ai.calls, []);
		clean();
	});

	it("is still known to its look after a reload", async () => {
		const browser = await open();
		await proposed(["tc_lauf_fortsetzen", { lauf: "night-1", ab_phase: "PCC" }, "Resume night-1"]);
		await click(of(1, "[data-card-open]"));
		await shows("[data-resume=ready]");
		await browser.reload();
		await shows("[data-large=resume] [data-resume=ready]");
		await says("[data-carried]", "Resume night-1");
		assert.equal(await browser.evaluate(`${find("[data-choose-entry=PCC] input")}.checked`), true);
		assert.deepEqual(backend.resumes, []);
		await click("[data-resume-go]");
		await confirm("[data-resume-confirm]");
		await shows("[data-large=monitor]");
		assert.deepEqual(wrote(), ["verwerfen"]);
		await browser.reload();
		await shows("[data-large=monitor]");
		const kept = "Object.keys(sessionStorage).filter((name) => name.startsWith('tile-compile.')).length";
		assert.equal(await browser.evaluate(kept), 0, "it is forgotten with what was sent");
	});

	it("says why a stop was refused also when the answer takes its time", async () => {
		backend.begin(newer, "BGE");
		backend.onStop = "none";
		let release = () => {};
		backend.hold = (path) =>
			path.endsWith("/cancel")
				? new Promise<void>((done) => {
						release = done;
					})
				: undefined;
		await open();
		await proposed(["tc_lauf_stoppen", { lauf: "night-2" }]);
		await click(of(1, "[data-stop]"));
		await confirm("[data-stop-confirm]");
		// The card isn't open meanwhile, for anyone.
		await shows(`[data-ai-card=${cardId(1)}][data-state=running]`);
		release();
		await says(of(1, "[data-card-said]"), "Not stopped: ");
		await shows(`[data-ai-card=${cardId(1)}][data-state=waiting]`);
		await says(of(1, "[data-card-said]"), "Not stopped: ");
		await shot("stop-refused");
		assert.equal(await question(), "");
		assert.deepEqual(backend.ai.calls, []);
	});

	it("opens the question before a stop, and stops on its button alone", async () => {
		backend.begin(newer, "BGE");
		await open();
		await proposed(["tc_lauf_stoppen", { lauf: "night-2" }, "Stop night-2"]);
		await click(of(1, "[data-stop]"));
		await shows("[data-stop-confirm]");
		await shot("stop");
		assert.deepEqual(backend.stops, []);
		await confirm("[data-stop-confirm]");
		await says(of(1, "[data-card-said]"), "Stop requested.");
		await shows(`[data-ai-card=${cardId(1)}][data-state=dismissed]`);
		assert.equal(backend.stops.length, 1);
		assert.match(await question(), /stop of run night-2 requested$/);
		assert.deepEqual(wrote(), ["verwerfen"]);
		clean();
	});

	it("takes its lights over on a press, then opens the new run with the saved config", async () => {
		await open();
		await proposed(["tc_lauf_starten", { eingabe_ordner: [LIGHTS], name: "M31" }, "Start M31"]);
		await shows(of(1, "[data-card-lights=other]"));
		assert.equal(await page!.browser.evaluate(`${find(of(1, "[data-card-open]"))}.disabled`), true);
		await shot("start");
		await click(of(1, "[data-card-lights-take]"));
		await shows(of(1, "[data-card-lights=same]"));
		assert.deepEqual(starts(), []);
		await click(of(1, "[data-card-open]"));
		await shows("[data-start=ready]");
		await says("[data-start-item]", LIGHTS);
		await says("[data-carried]", "Start M31");
		await shot("start-look");
		await click("[data-start-go]");
		await confirm("[data-start-confirm]");
		await shows("[data-large=monitor]");
		assert.equal(starts().length, 1);
		const { body } = starts()[0]!;
		assert.match(String(body.run_id), /^M31_/);
		assert.deepEqual(wrote(), ["verwerfen"]);
		await click("[data-view=ai]");
		await shows(`[data-ai-card=${cardId(1)}][data-state=dismissed]`);
		assert.ok((await question()).endsWith(`run ${body.run_id} started over ${LIGHTS}, with the saved config`));
		clean();
	});

	it("opens with the config it brings, shows what that changes, and sends it from the confirmation alone", async () => {
		await open();
		const resumed = `${newer.config}pcc:\n  k_max: 4.5\n`;
		const started = `${backend.config}pcc:\n  k_max: 2.5\n`;
		await proposed(
			["tc_lauf_fortsetzen", { lauf: "night-2", ab_phase: "PCC", yaml: resumed }],
			["tc_lauf_starten", { eingabe_ordner: [LIGHTS], yaml: started }],
		);
		await shows(of(1, "[data-card-own]"));
		await click(of(1, "[data-card-open]"));
		await shows("[data-resume=ready]");
		await says("[data-text-changes]", "4.5");
		assert.equal(await page!.browser.evaluate(`${find("[data-config-text] textarea")}.value`), resumed);
		assert.equal(await count("[data-differs]"), 0);
		await shot("own-resume");
		assert.deepEqual(backend.resumes, []);
		await click("[data-view=ai]");
		await click(of(2, "[data-card-lights-take]"));
		await shows(of(2, "[data-card-open]:not(:disabled)"));
		await click(of(2, "[data-card-open]"));
		await shows("[data-start=ready] [data-start-config=text]");
		await says("[data-start-change='pcc.k_max']", "2.5");
		await shot("own-start");
		await click("[data-start-go]");
		await says("[data-start-confirm]", "Config of the AI's card");
		assert.deepEqual(starts(), []);
		await confirm("[data-start-confirm]");
		await shows("[data-large=monitor]");
		assert.equal(starts()[0]!.body.config_yaml, started);
		assert.deepEqual([backend.resumes, wrote()], [[], ["verwerfen"]]);
		clean();
	});

	it("is locked, with the reason, where it asks for more than the look can be filled in with", async () => {
		backend.runs = [newer, older, { ...old("night-1", 6), dir: "/made-up/elsewhere/night-1" }];
		await open();
		await proposed(
			["tc_lauf_fortsetzen", { lauf: "night-2", ab_phase: "REGISTRATION" }],
			["tc_lauf_fortsetzen", { lauf: "night-1", ab_phase: "PCC" }],
			["tc_lauf_stoppen", { lauf: "night-9" }],
			["tc_live_editor", { operation: "export", sitzung: "s", ziel: "tiff" }],
			["tc_lauf_starten", { eingabe_ordner: [LIGHTS], muster: "*.fits" }],
			["tc_lauf_starten", { eingabe_ordner: [LIGHTS], farbmodus: "MONO" }],
		);
		for (const [n, why] of ["phase", "twoRuns", "noRun", "export", "pattern", "lights"].entries()) {
			await shows(of(n + 1, `[data-card-no=${why}]`));
		}
		assert.equal(await count("[data-ai-card] :is([data-stop], [data-card-open]:not(:disabled))"), 0);
		await page!.browser.evaluate(`${find(of(1, ""))}.scrollIntoView()`);
		await shot("closed");
		await click(of(4, "[data-card-dismiss]"));
		await shows(`[data-ai-card=${cardId(4)}][data-state=dismissed]`);
		assert.deepEqual([backend.resumes, backend.starts, backend.stops], [[], [], []]);
		clean();
	});
});

describe("a card on a phone", { skip: BROWSER_SKIP }, () => {
	it("shows its lights beside the table's, and the look opens over the whole width", async () => {
		const browser = await open({ viewport: { ...PHONE, width: 390 }, language: "de-DE" });
		await proposed(["tc_lauf_starten", { eingabe_ordner: [LIGHTS], name: "M31" }, "Lauf M31"]);
		await browser.evaluate(`${find(of(1, ""))}.scrollIntoView()`);
		await says(of(1, ""), "In die Lights übernehmen");
		const wide = "document.documentElement.scrollWidth > innerWidth";
		assert.equal(await browser.evaluate(wide), false);
		await shot("phone");
		await click(of(1, "[data-card-lights-take]"));
		await click(of(1, "[data-card-open]"));
		await shows("[data-start=ready]");
		await says("[data-carried]", "Vorbelegt aus der Karte der KI");
		assert.equal(await browser.evaluate(wide), false);
		await shot("phone-look");
		assert.deepEqual(backend.starts, []);
	});
});
