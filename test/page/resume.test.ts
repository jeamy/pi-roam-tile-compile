// Resuming and stopping a run in a real browser: both ways in, what is shown before it is confirmed, that nothing but
// the last button starts anything, keys, a reload on the way, and a phone.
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
import { type TableId, TableKind } from "../../contract.ts";
import { TableDesk } from "../../own.server.ts";
import { Holds, keeperOf, LOST_MS } from "../../shell/orders.ts";
import { FakeBackend, type FakeRun, finishedRun } from "../fake-backend.ts";
import { CONFIG, RESUME_SCHEMA } from "../fake-config.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };

let backend: FakeBackend;
let run: FakeRun;
let page: OpenedPage | undefined;
let tableId: TableId;
let ann: Awaited<ReturnType<typeof person>>;
beforeEach(async () => {
	run = finishedRun("night-1");
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	run.config = CONFIG;
	backend = await FakeBackend.start(run);
	backend.schema = RESUME_SCHEMA;
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

type Look = { viewport?: Viewport; role?: "editor" | "admin"; language?: string };
async function open({ viewport = WIDE, role = "admin", language = "en-GB" }: Look = {}) {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport,
			colorScheme: "light",
			as: async (server, ctx) => {
				const { pi } = await thingsStore(server.host, ctx);
				ann = await person(server, { name: "Ann", in: [pi], role }, ctx);
				return ann;
			},
			ownServer: "each case has a backend of its own",
		},
		context,
	);
	page = opened;
	const things = await thingsStore(opened.server.host, context);
	const { pi } = things;
	const table = await things.make({ kind: TableKind.name, name: "Nights", workspace: pi, input: {}, by: BY }, context);
	tableId = table as TableId;
	const { browser } = opened;
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
	await opened.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	await shows("[data-tile-compile]");
	// The canvas shows its tiles once they are in order: before that none takes the focus.
	await page!.browser.wait(`${find("[data-stage]")} === null || ${find("[data-measured]")} !== null`);
	await browser.evaluate('document.querySelector("[data-show-all]")?.click()');
	return browser;
}
const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
const gone = (selector: string) => page!.browser.wait(`${find(selector)} === null`);
const says = (selector: string, text: string) =>
	page!.browser.wait(`(${find(selector)}?.textContent ?? "").includes(${JSON.stringify(text)})`);
const count = (selector: string) =>
	page!.browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-resume-${name}.png`));
}
const KEYS: Readonly<Record<string, number>> = { Enter: 13, Escape: 27, Tab: 9 };
async function press(key: string) {
	const event = { key, windowsVirtualKeyCode: KEYS[key]!, ...(key === "Enter" ? { text: "\r" } : {}) };
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode: KEYS[key]! });
}
/** Until every tile has its content: the view fits itself to them as they grow, and a press would miss. */
async function filled() {
	for (const tile of ["calibration", "parameters"]) await shows(`[data-tile=${tile}] [data-field]`);
	await says("[data-tile=statistics]", "75 px");
	await shows("[data-tile=protocol] [data-count]");
	await shows("[data-tile=monitor] [data-entry=yes]");
	await page!.browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
}
async function fill(path: string, text: string) {
	const field = `[data-tile=parameters] [data-field="${path}"]`;
	await shows(field);
	await page!.browser.evaluate(`(() => { const e = ${find(field)}; e.focus(); e.select(); })()`);
	await page!.browser.call("Input.insertText", { text });
	await press("Enter");
}
const planned = () => shows("[data-resume=ready]");
const GO = "[data-resume-confirm] [data-things-confirm-go]";
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);

describe("resuming on a desktop", { skip: BROWSER_SKIP }, () => {
	it("begins at a phase pressed in the monitor, shows what it does, and starts only when it is confirmed", async () => {
		const browser = await open();
		await filled();
		await browser.click("[data-tile=monitor] [data-phase=MULTIBAND] [data-entry=no]");
		await says("[data-tile=monitor] [data-phase-note]", "It runs again with FORWARD_DRIZZLE");
		await browser.click("[data-tile=monitor] [data-phase=REGISTRATION] [data-entry=no]");
		await says("[data-tile=monitor] [data-phase-note]", "needs a new run");
		await browser.click("[data-tile=monitor] [data-phase=PCC] [data-entry=yes]");
		await planned();
		assert.equal(await browser.evaluate(`${find("[data-choose-entry=PCC] input")}.checked`), true);
		await says("[data-rerun]", "PCC1:00 minHYPERMETRIC_STRETCH1:00 min");
		await says("[data-kept]", "BGE");
		await says("[data-files-note]", "The previous result is not backed up");
		await says("[data-resume]", "config.yaml of the run stays as it is");
		await shot("plan");
		await browser.click("[data-resume-go]");
		await says("[data-resume-confirm]", "2 phases are computed again");
		await shot("confirm");
		await press("Escape");
		await gone("[data-resume-confirm]");
		await browser.reload();
		await shows("[data-resume=choose]");
		assert.deepEqual(backend.resumes, [], "neither opening, closing nor reloading starts it");
		await browser.click("[data-choose-entry=PCC] input");
		await planned();
		await browser.click("[data-resume-go]");
		await shows(GO);
		// As fast as a hand may be.
		await browser.evaluate(`(() => { const go = ${find(GO)}; go.click(); go.click(); })()`);
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.resumes.length, 1);
		await browser.reload();
		await shows("[data-large=monitor] [data-stop]");
		await says("[data-large=monitor] [data-phase=PCC]", "running");
		await says("[data-large=monitor] [data-phase=BGE]", "finished");
		assert.equal(backend.resumes.length, 1);
		// The second press of two is all there is to complain of.
		assert.ok(page!.browser.errors.every((error) => String(error).includes("run answered busy")));
		assert.deepEqual(page!.server.errors, []);
	});

	it("takes the open changes to the run, apart from what needs a new one", async () => {
		const browser = await open({ language: "de-DE" });
		await filled();
		assert.equal(await count("[data-apply-to-run]"), 0, "nothing is changed yet");
		await fill("pcc.k_max", "2,5");
		await says("[data-tile=parameters]", "1 Änderung");
		await fill("registration.star_topk", "120");
		await says("[data-tile=parameters]", "2 Änderungen");
		await browser.click("[data-tile=parameters] [data-apply-to-run]");
		await planned();
		assert.equal(await browser.evaluate(`${find("[data-option='pcc.k_max'] input")}.checked`), true);
		await says("[data-option='pcc.k_max']", "3.5 → 2.5");
		await says("[data-option='pcc.k_max']", "wirksam ab PCC");
		await says("[data-new-run]", "Braucht einen neuen Lauf");
		await says("[data-useless='registration.star_topk']", "ohne Wirkung");
		await says("[data-choose-entry=HYPERMETRIC_STRETCH]", "wirken spätestens ab PCC");
		await shot("changes");
		await browser.click("[data-choose-entry=BGE] input");
		await browser.wait(`${find("[data-resume-go]")}.textContent.includes("BGE")`);
		await planned();
		await browser.click("[data-resume-go]");
		await browser.click(GO);
		await shows("[data-large=monitor]");
		assert.equal(backend.resumes[0]?.body.from_phase, "BGE");
		assert.equal(run.config, `${CONFIG.trimEnd()}\npcc:\n  k_max: 2.5\n`);
		assert.equal(backend.config, CONFIG);
		clean();
	});

	it("says why it can't be done, in the backend's words too", async () => {
		backend.infeasible = {
			reason: "config_scope_mismatch",
			message: "MADE_UP: changed outside scope: data",
		};
		const browser = await open();
		await filled();
		await browser.click("[data-tile=monitor] [data-phase=BGE] [data-entry=yes]");
		await says("[data-obstacle=mismatch]", "differs from the reused results in: data");
		await says("[data-obstacle=mismatch]", "MADE_UP");
		assert.equal(await browser.evaluate(`${find("[data-resume-go]")}.disabled`), true);
		await shot("blocked");
		clean();
	});

	it("offers no phase behind one that broke off", async () => {
		run.phases = run.phases.map((phase, n) => (n < 12 ? phase : { ...phase, status: "pending", pct: 0 }));
		run.phases[12] = { phase: "BGE", status: "error", pct: 0.4 };
		Object.assign(run, { status: "failed" });
		const browser = await open();
		await browser.click("[data-view=monitor]");
		await says("[data-large] [data-phase-note]", "A phase can be pressed");
		await shows("[data-large] [data-phase=BGE] [data-entry=yes]");
		await browser.click("[data-large] [data-phase=PCC] [data-entry=no]");
		await says("[data-large] [data-phase-note]", "An earlier phase has not finished");
	});

	it("asks for a tick beside another run, and starts nothing without it", async () => {
		backend.jobs.set("job_7", { type: "run", state: "running", run_id: "another", data: { runs_dir: "/made-up" } });
		const browser = await open();
		await filled();
		await browser.click("[data-tile=monitor] [data-phase=PCC] [data-entry=yes]");
		await planned();
		await says("[data-resume]", "Computed now: another");
		await browser.click("[data-resume-go]");
		await browser.click(GO);
		await shows("[data-beside][aria-invalid=true]");
		assert.deepEqual(backend.resumes, []);
		await browser.click("[data-beside]");
		await browser.click(GO);
		await shows("[data-large=monitor]");
		assert.equal(backend.resumes.length, 1);
	});

	it("is told as unclear when no answer comes, and found later", async () => {
		backend.onResume = "late";
		const browser = await open();
		await filled();
		await browser.click("[data-tile=monitor] [data-phase=PCC] [data-entry=yes]");
		await planned();
		await browser.click("[data-resume-go]");
		await browser.click(GO);
		await says("[data-went=unclear]", "it is not sent again");
		await browser.click("[data-view=monitor]");
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.resumes.length, 1);
	});

	it("stays held without an answer, until what is known was looked at and it is freed", async () => {
		backend.onResume = "lose";
		const browser = await open({ language: "de-DE" });
		await filled();
		await browser.click("[data-tile=monitor] [data-phase=PCC] [data-entry=yes]");
		await planned();
		await browser.click("[data-resume-go]");
		await browser.click(GO);
		await says("[data-resume]", "Ob er erfolgt ist, wird geprüft");
		await browser.click("[data-unclear-look]");
		await says("[data-unclear-said]", "Es wird noch gesucht");
		const when = new Date(Date.now() - LOST_MS - 1000).toISOString();
		await page!.server.host.root(async (inner) => {
			await keeperOf(await inner.get(Holds, {})).lost(run.dir, inner, when);
		}, context);
		await browser.click("[data-unclear-look]");
		await says("[data-unclear-log]", "run_end");
		await says("[data-unclear-confirm]", "Zwei Berechnungen in einem Ordner");
		await shot("unclear");
		backend.onResume = "start";
		await browser.click("[data-unclear-confirm] [data-things-confirm-go]");
		await planned();
		assert.equal(backend.resumes.length, 1);
		clean();
	});

	it("names a program the saved config doesn't, and sends it only with an owner's word", async () => {
		const browser = await open();
		await filled();
		// As a value taken from elsewhere: in the draft, and nobody's word for it.
		await page!.server.host.root(async (inner) => {
			const desk = await inner.get(TableDesk, { table: tableId });
			const changes = [{ path: "astrometry.astap_bin", typed: "/made-up/astap" }];
			await desk.editParams({ changes, from: "preset", owner: true }, inner);
		}, context);
		await browser.click("[data-view=parameters]");
		await browser.click("[data-large] [data-review]");
		await says("[data-large] [data-programs]", "/made-up/astap");
		await says("[data-large] [data-looked=unconfirmed]", "needs an owner's confirmation");
		await browser.click("[data-large] [data-confirm-program]");
		await says("[data-large] [data-programs]", "Only an owner of this Pi");
		await shot("program");
		const things = await thingsStore(page!.server.host, context);
		await things.setOwner({ person: ann.person, owner: true }, context);
		await browser.click("[data-large] [data-confirm-program]");
		await shows("[data-large] [data-save]");
		assert.equal(await count("[data-large] [data-confirm-program]"), 0);
		await browser.click("[data-large] [data-apply-to-run]");
		await planned();
		await browser.click("[data-resume-go]");
		await says("[data-resume-confirm] [data-programs]", "/made-up/astap");
		assert.equal(backend.resumes.length, 0);
		clean();
	});

	it("is stopped after a question, and says so until its process has ended", async () => {
		backend.begin(run, "BGE");
		const browser = await open();
		await shows("[data-tile=monitor] [data-stop]");
		assert.equal(await count("[data-entry]"), 0, "no entry while it is computed");
		await shows("[data-tile=parameters] [data-field]");
		await browser.click("[data-view=monitor]");
		await browser.click("[data-large=monitor] [data-stop]");
		await says("[data-stop-confirm]", "until a resume finishes");
		await shot("stop");
		await press("Escape");
		await gone("[data-stop-confirm]");
		assert.deepEqual(backend.stops, []);
		await browser.click("[data-large=monitor] [data-stop]");
		await browser.click("[data-stop-confirm] [data-things-confirm-go]");
		await says("[data-large=monitor] [data-ending=stopped]", "Resume: Stopped");
		await says("[data-large=monitor] [data-ending=stopped]", "143 (SIGTERM)");
		await gone("[data-stopping]");
		await gone("[data-stop]");
		assert.equal(backend.stops.length, 1);
		clean();
	});

	it("is stopped from its tile on the canvas too", async () => {
		backend.begin(run, "BGE");
		const browser = await open();
		await shows("[data-tile=monitor] [data-stop]");
		await browser.click("[data-tile=monitor] [data-stop]");
		await shows("[data-stop-confirm]");
		await browser.click("[data-stop-confirm] [data-things-confirm-go]");
		await gone("[data-stop-confirm]");
		await says("[data-tile=monitor] [data-ending=stopped]", "Resume: Stopped");
		assert.equal(backend.stops.length, 1);
		clean();
	});

	it("is worked by keys alone", async () => {
		const browser = await open();
		await filled();
		await browser.evaluate(`${find("[data-tile=monitor] [data-phase=PCC] [data-entry=yes]")}.focus()`);
		await press("Enter");
		await planned();
		await browser.evaluate(`${find("[data-resume-go]")}.focus()`);
		await press("Enter");
		await shows(GO);
		assert.equal(await browser.evaluate(`${find("[data-resume-confirm]")}.contains(document.activeElement)`), true);
		for (let n = 0; n < 6 && !(await browser.evaluate(`document.activeElement === ${find(GO)}`)); n += 1) {
			await press("Tab");
		}
		await press("Enter");
		await shows("[data-large=monitor]");
		assert.equal(backend.resumes.length, 1);
	});

	it("isn't offered to an Editor", async () => {
		backend.begin(run, "BGE");
		const browser = await open({ role: "editor" });
		await says("[data-tile=monitor]", "BGE");
		await shows("[data-tile=parameters] [data-field]");
		assert.equal(await count("[data-entry], [data-stop], [data-apply-to-run], [data-phase-note]"), 0);
		await browser.evaluate("history.pushState({}, '', location.pathname)");
		assert.deepEqual(backend.posts, []);
	});
});

describe("resuming on a phone", { skip: BROWSER_SKIP }, () => {
	it("is confirmed on 390 px without scrolling sideways", async () => {
		const browser = await open({ viewport: { ...PHONE, width: 390 } });
		await browser.click("[data-card=monitor]");
		await browser.click("[data-large] [data-phase=PCC] [data-entry=yes]");
		await planned();
		const wide = `(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`;
		assert.equal(await browser.evaluate(wide), false);
		await shot("phone");
		await browser.click("[data-resume-go]");
		await shows(GO);
		await shot("phone-confirm");
		await browser.click(GO);
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.resumes.length, 1);
	});
});
