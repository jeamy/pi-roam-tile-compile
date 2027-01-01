// The table under a finger: a phone's overview and its steps, a tablet's table with the step beside it or as a sheet. Real
// touches, and what they come to.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	person,
	SHOTS,
	targetPath,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../../contract.ts";
import { FakeBackend, finishedRun, runningRun } from "../fake-backend.ts";
import { CLOUDS } from "../fake-frames.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

let backend: FakeBackend;
let page: OpenedPage | undefined;
beforeEach(async () => {
	backend = await FakeBackend.start(finishedRun("night-2", { day: 7 }), finishedRun("night-1"));
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function open(width: number, height: number, language = "en-GB", role: "admin" | "owner" = "admin") {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport: { width, height, phone: true },
			as: async (server, ctx) => {
				if (role === "owner") return owner(server, ctx);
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
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `mobile-${name}.png`));
}
/** Where `selector`'s middle is, once it has stood still for ten frames. */
async function middle(selector: string): Promise<{ x: number; y: number }> {
	await shows(selector);
	return page!.browser.evaluate(
		`new Promise((done) => { ${find(selector)}.scrollIntoView({ block: "nearest", inline: "nearest" }); let last = ""; let same = 0; const look = () => { const r = ${find(selector)}?.getBoundingClientRect(); const now = r === undefined ? "" : [r.left, r.top, r.width].join(); same = now !== "" && now === last ? same + 1 : 0; last = now; if (same >= 10) done({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); else requestAnimationFrame(look); }; look(); })`,
	);
}
const touch = (type: string, at?: { readonly x: number; readonly y: number }) =>
	page!.browser.call("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [at] });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function tap(selector: string) {
	const at = await middle(selector);
	await touch("touchStart", at);
	await pause(50);
	await touch("touchEnd");
}
/** Draws a finger from `selector` by `down` pixels, and rests before it lets go: the browser takes a tap in a swing for its end. */
async function pull(selector: string, down: number) {
	const { x, y } = await middle(selector);
	await touch("touchStart", { x, y });
	for (let n = 1; n <= 8; n += 1) await touch("touchMove", { x, y: y + (down * n) / 8 });
	await pause(300);
	await touch("touchMove", { x, y: y + down });
	await touch("touchEnd");
	await pause(300);
}
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
/** Nothing wider than the page, and every control of the frame large enough for a finger. */
async function fits() {
	const flaws = await page!.browser.evaluate<string[]>(
		`(() => { const o = []; if (document.documentElement.scrollWidth > innerWidth) o.push("page"); for (const e of document.querySelectorAll("[data-step-body], [data-flow]")) if (e.scrollWidth > e.clientWidth + 1) o.push("body " + e.scrollWidth + " > " + e.clientWidth); for (const e of document.querySelectorAll("[data-steps], [data-step-tab], [data-back], [data-home], [data-card], [data-next-go], [data-step-close], [data-step-size], [data-view]")) { const { width, height } = e.getBoundingClientRect(); if (width < 43.5 || height < 43.5) o.push(e.outerHTML.slice(0, 80) + " " + width + "x" + height); } return o; })()`,
	);
	assert.deepEqual(flaws, []);
}

describe("the table on a phone", { skip: BROWSER_SKIP }, () => {
	it("begins with the work in its order, how each step stands, and what comes next", async () => {
		const browser = await open(390, 844, "de-DE");
		await says("[data-next=done]", "night-2 ist fertig");
		assert.deepEqual(
			await browser.evaluate("[...document.querySelectorAll('[data-card]')].map((one) => one.dataset.card)"),
			["lights", "calibration", "parameters", "monitor", "protocol", "statistics", "runs", "editor", "tools", "ai"],
		);
		await shot("flow");
		await fits();
		await tap("[data-next-go]");
		await shows("[data-large=statistics]");
		clean();
	});

	it("opens a group with the step used last, and goes back one step at a time", async () => {
		const browser = await open(360, 740);
		await tap("[data-steps=run]");
		await shows("[data-large=monitor]");
		await tap("[data-step-tab=runs]");
		await shows("[data-large=runs]");
		await fits();
		await tap("[data-steps=prepare]");
		await shows("[data-large=lights]");
		await tap("[data-steps=run]");
		await shows("[data-large=runs]");
		for (const before of ["lights", "runs", "monitor"]) {
			await browser.evaluate("history.back()");
			await shows(`[data-large=${before}]`);
		}
		await browser.evaluate("history.back()");
		await shows("[data-flow]");
		await browser.reload();
		await tap("[data-steps=run]");
		await shows("[data-large=monitor]");
		await tap("[data-back]");
		await shows("[data-flow]");
		clean();
	});

	it("has every step in one line to push sideways, the open one in its middle", async () => {
		const browser = await open(360, 740, "de-DE");
		await tap("[data-steps=result]");
		await shows("[data-large=statistics]");
		const line = () =>
			browser.evaluate<{ names: number; off: number; before: boolean; after: boolean }>(
				`(() => { const open = ${find("[data-step-tab][aria-current]")}; const line = open.parentElement; const [a, b] = [line.getBoundingClientRect(), open.getBoundingClientRect()]; return { names: line.children.length, off: Math.abs(b.left + b.width / 2 - a.left - a.width / 2), before: line.hasAttribute("data-before"), after: line.hasAttribute("data-after") }; })()`,
			);
		await pause(600);
		const now = await line();
		assert.ok(now.off < 3, `${now.off} beside the middle`);
		assert.deepEqual([now.names, now.before, now.after], [10, true, true]);
		await tap("[data-step-tab=parameters]");
		await shows("[data-large=parameters]");
		await shows("[data-steps=prepare][aria-current]");
		clean();
	});

	it("is never enlarged by two fingers, but its result picture is", async () => {
		const browser = await open(390, 844, "de-DE");
		await tap("[data-steps=result]");
		await shows("[data-picture-large]");
		const spread = async (x: number, y: number) => {
			const two = (apart: number) => [-1, 1].map((side, id) => ({ id, x: x + side * apart, y }));
			const send = (type: string, touchPoints: readonly object[]) =>
				browser.call("Input.dispatchTouchEvent", { type, touchPoints });
			await send("touchStart", two(30));
			for (let n = 1; n <= 8; n += 1) await send("touchMove", two(30 + 12 * n));
			await send("touchEnd", []);
			await pause(300);
		};
		await spread(195, 400);
		assert.equal(await browser.evaluate("visualViewport.scale"), 1);
		await tap("[data-picture-large]");
		await shows("[data-full] [data-viewer] img[data-loaded]");
		const wide = () => browser.evaluate<number>(`${find("[data-full] img")}.getBoundingClientRect().width`);
		const before = await wide();
		await spread(195, 450);
		assert.ok((await wide()) > before * 2, "the picture is enlarged");
		assert.equal(await browser.evaluate("visualViewport.scale"), 1);
		await browser.evaluate("history.back()");
		await gone("[data-full]");
		await shows("[data-large=statistics]");
		clean();
	});

	it("stands where it was left when a step is closed, and keeps the view chosen", async () => {
		const browser = await open(390, 700);
		await tap("[data-card=tools]");
		await shows("[data-large=tools]");
		await browser.evaluate("history.back()");
		await shows("[data-flow]");
		assert.ok((await browser.evaluate<number>(`${find("[data-flow]")}.scrollTop`)) > 100);
		await tap("[data-home=board]");
		await shows("[data-stage] [data-tile=parameters] [data-field]");
		await gone("[data-flow]");
		assert.equal(
			await browser.evaluate(
				"[...document.querySelectorAll('[data-stage] [data-field]')].every((one) => one.disabled)",
			),
			true,
			"a tile tells its values, and its step changes them",
		);
		await browser.reload();
		await shows("[data-stage]");
		await shot("board");
		await tap("[data-home=flow]");
		await shows("[data-flow]");
		clean();
	});

	it("has its groups on the left while it lies on its side", async () => {
		const browser = await open(740, 360);
		await shows("[data-phone][data-low]");
		await tap("[data-steps=prepare]");
		await shows("[data-large=lights]");
		await fits();
		const [bar, body] = await browser.evaluate<number[][]>(
			"['[data-steps=prepare]', '[data-step-body]'].map((one) => { const r = document.querySelector(one).getBoundingClientRect(); return [r.left, r.right, r.height]; })",
		);
		assert.ok(bar![1]! <= body![0]! + 1, "beside the step");
		assert.ok(body![2]! > 150, `room for the step: ${body![2]}`);
		await shot("low");
		clean();
	});
});

/** What a browser does that shrinks the page for its keyboard. */
const keyboard = (width: number, height: number) =>
	page!.browser.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
/** Whether `selector` is seen whole within the window, with nothing over its middle. */
const inSight = (selector: string) =>
	page!.browser.wait(
		`(() => { const e = ${find(selector)}; if (e === null) return false; const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && hit !== null && (e === hit || e.contains(hit)); })()`,
	);
const write = (text: string) => page!.browser.call("Input.insertText", { text });

describe("the steps on a phone", { skip: BROWSER_SKIP }, () => {
	it("chooses the lights' folder over the whole page, by its path and the ones used lately", async () => {
		const folders = (...names: string[]) => names.map((name) => ({ name, type: "dir" as const }));
		backend.folders["/made-up"] = folders("lights", "other");
		backend.folders["/made-up/lights"] = folders("night");
		const browser = await open(390, 844, "de-DE", "owner");
		await tap("[data-steps=prepare]");
		await inSight("[data-foot] [data-scan]");
		await tap("[data-large=lights] [data-choose]");
		await shows("[data-full] [data-folder-picker] li");
		await tap("[data-full] li button");
		await shows("[data-crumb='/made-up']");
		await tap("[data-full] li button");
		await shows("[data-crumb='/made-up/lights'][aria-current]");
		await shot("folders");
		await fits();
		await tap("[data-crumb='/made-up']");
		await shows("[data-crumb='/made-up'][aria-current]");
		// Back leads out of it, and to the step as it was.
		await browser.evaluate("history.back()");
		await gone("[data-full]");
		await shows("[data-large=lights]");
		await tap("[data-large=lights] [data-choose]");
		await tap("[data-full] li button");
		await shows("[data-crumb='/made-up'][aria-current]");
		await tap("[data-full] li button");
		await shows("[data-crumb='/made-up/lights'][aria-current]");
		await tap("[data-take-folder]");
		await gone("[data-full]");
		await browser.wait(`${find("[data-field=input]")}.value === "/made-up/lights"`);
		await tap("[data-large=lights] [data-choose]");
		await tap("[data-crumb='']");
		await shows("[data-lately='/made-up/lights']");
		await shot("folders-lately");
		// What the page asks for lies above it.
		await tap("[data-full] [data-grant]");
		await inSight("[data-grant-confirm] [data-things-confirm-cancel]");
		clean();
	});

	it("changes a parameter in its step, and checks the changes over the whole page", async () => {
		const browser = await open(360, 740);
		await tap("[data-steps=prepare]");
		await tap("[data-step-tab=parameters]");
		await shows("[data-open-changes='0']");
		assert.equal(await browser.evaluate("document.activeElement?.dataset.search === undefined"), true, "no keyboard");
		await tap("[data-param='pcc.k_max'] button");
		await shows("[data-param='pcc.k_max'][data-selected]");
		await tap("[data-field='pcc.k_max']");
		await browser.evaluate(`${find("[data-field='pcc.k_max']")}.select()`);
		await write("4.5");
		await keyboard(360, 430);
		await gone("[data-steps]");
		await inSight("[data-field='pcc.k_max']");
		await keyboard(360, 740);
		await shows("[data-steps]");
		await browser.evaluate("document.activeElement.blur()");
		await shows("[data-open-changes='1']");
		await browser.evaluate(`${find("[data-step-body]")}.scrollTop = 400`);
		await inSight("[data-search]");
		await inSight("[data-review-open]");
		await shot("parameters");
		await fits();
		await tap("[data-review-open]");
		await shows("[data-full] [data-save-panel]");
		await tap("[data-full] [data-review]");
		await shows("[data-full] [data-looked=ready]");
		await inSight("[data-full] [data-save]");
		await shot("review");
		await browser.evaluate("history.back()");
		await gone("[data-full]");
		await shows("[data-large=parameters]");
		clean();
	});

	it("tells large what is computed, and stops it from the lower edge after a question", async () => {
		const night = runningRun("night-3");
		backend.runs.unshift(night);
		const data = { run_id: night.id, run_dir: night.dir };
		backend.jobs.set("job_1", { type: "run", state: "running", started_at: "", exit_code: null, data });
		await open(390, 844, "de-DE");
		await says("[data-next=live]", "night-3 wird berechnet");
		await tap("[data-next-go]");
		await says("[data-now=REGISTRATION]", "An den Sternen ausrichten");
		await says("[data-step-tab=monitor] [data-run-part]", "20 %");
		await says("[data-steps=run] [data-run-part]", "20 %");
		await shows("[data-steps=run] [data-run-dot=going]");
		await inSight("[data-foot] [data-stop]");
		await fits();
		await shot("live");
		await tap("[data-foot] [data-stop]");
		await inSight("[data-stop-confirm] [data-things-confirm-go]");
		assert.deepEqual(backend.stops, [], "nothing is sent before it is confirmed");
		await tap("[data-stop-confirm] [data-things-confirm-go]");
		await gone("[data-stop-confirm]");
		await says("[data-large=monitor] [data-outcome]", "abgebrochen");
		await gone("[data-run-part]");
		await inSight("[data-outcome]");
		await shot("stopped");
		assert.deepEqual(
			backend.stops.map(({ path }) => path),
			["/api/jobs/job_1/cancel"],
		);
		clean();
	});

	it("tells each curve's value beside the finger, which goes along them", async () => {
		backend.runs = [finishedRun("night-2", { day: 7, night: CLOUDS }), finishedRun("night-1")];
		const browser = await open(360, 740);
		await tap("[data-steps=result]");
		await shows("[data-large=statistics]");
		await tap("[data-part=frames]");
		await shows("[data-under=fwhm]");
		const { left, top, width } = await browser.evaluate<{ left: number; top: number; width: number }>(
			`(() => { const e = ${find("[data-curve=fwhm]")}; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { left: r.left, top: r.top + 40, width: r.width }; })()`,
		);
		const beside = () =>
			browser.evaluate<{ text: string; left: number; right: number }[]>(
				"[...document.querySelectorAll('[data-under]')].map((e) => { const r = e.getBoundingClientRect(); return { text: e.textContent, left: r.left, right: r.right }; })",
			);
		await touch("touchStart", { x: left + width * 0.1, y: top });
		const first = await beside();
		assert.equal(first.length, 5);
		assert.ok(first[0]!.left > left + width * 0.1, "to its right, as there is room");
		await touch("touchMove", { x: left + width * 0.5, y: top });
		await touch("touchMove", { x: left + width * 0.9, y: top });
		await pause(100);
		const last = await beside();
		for (const [at, one] of last.entries()) {
			assert.ok(one.right < left + width * 0.9, "to its left at the other end");
			assert.equal(
				one.text.endsWith(
					(
						await browser.evaluate<string[]>(
							"[...document.querySelectorAll('[data-value]')].map((e) => e.textContent)",
						)
					)[at]!,
				),
				true,
			);
		}
		assert.notEqual(last[0]!.text, first[0]!.text);
		await shot("frames");
		await touch("touchEnd");
		await fits();
		clean();
	});

	it("compares two runs that are ticked and shows a third by its name", async () => {
		await open(390, 844);
		await tap("[data-steps=run]");
		await tap("[data-step-tab=runs]");
		for (const run of ["night-1", "night-2"]) {
			await tap(`[data-run=${run}] label`);
			await page!.browser.wait(`${find(`[data-run=${run}] input`)}.checked`);
		}
		await tap("[data-compare-runs]");
		await shows("[data-compare-pictures]");
		await fits();
		await shot("compared");
		await page!.browser.evaluate("history.back()");
		await tap("[data-run=night-1] button");
		await shows("[data-run=night-1][data-shown]");
		clean();
	});

	it("asks the AI below the talk, whose costs stay in sight, also above a keyboard", async () => {
		const browser = await open(390, 844, "de-DE", "owner");
		await tap("[data-steps=ai]");
		await inSight("[data-ai-question]");
		await inSight("[data-ai-send]");
		await says("[data-ai-spent]", "1,50 USD von 10,00 USD");
		await tap("[data-ai-question]");
		await write("Was ist das?");
		await keyboard(390, 480);
		await inSight("[data-ai-question]");
		await inSight("[data-ai-send]");
		await shot("ask");
		assert.equal(backend.ai.questions.length, 0);
		await keyboard(390, 844);
		// A keyboard that lies over the page: what is below ends above it.
		await browser.evaluate(
			"(() => { const v = visualViewport; Object.defineProperty(v, 'height', { configurable: true, get: () => 500 }); v.dispatchEvent(new Event('resize')); })()",
		);
		await browser.wait(`${find("[data-ai-send]")}.getBoundingClientRect().bottom <= 500`);
		clean();
	});

	it("keeps the picture of the live editor above what it is set with", async () => {
		const browser = await open(390, 844, "de-DE");
		await tap("[data-steps=result]");
		await tap("[data-step-tab=editor]");
		await browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
		await tap("[data-editor-open]");
		await shows("[data-viewer] img[data-loaded]");
		await tap("[data-command=contrast]");
		await inSight("[data-set=amount]");
		const top = () => browser.evaluate<number>(`${find("[data-viewer]")}.getBoundingClientRect().top`);
		const before = await top();
		await browser.evaluate(`${find("[data-editor-rest]")}.scrollTop = 0`);
		assert.equal(await top(), before, "the picture stays");
		await fits();
		await shot("editor");
		clean();
	});
});

describe("the table on a tablet", { skip: BROWSER_SKIP }, () => {
	it("keeps the table beside the open step", async () => {
		await open(1366, 1024);
		await shows("[data-shape=side] [data-stage]");
		await tap("[data-view=parameters]");
		await shows("[data-step-as=side][data-large=parameters]");
		await shows("[data-stage]");
		await fits();
		await shot("side");
		await tap("[data-step-close]");
		await gone("[data-large]");
		clean();
	});

	it("lays the step over the table's lower part, pulled up, put down and closed by a finger", async () => {
		const browser = await open(768, 1024);
		await shows("[data-shape=sheet] [data-stage]");
		await tap("[data-view=monitor]");
		await shows("[data-step-as=sheet][data-large=monitor]");
		const share = () =>
			browser.evaluate<number>(
				"(() => { const e = document.querySelector('[data-step-as=sheet]'); return Math.round((100 * e.getBoundingClientRect().height) / e.parentElement.clientHeight); })()",
			);
		const rests = (at: number) =>
			browser.wait(
				`(() => { const e = document.querySelector('[data-step-as=sheet]'); return Math.round((100 * e.getBoundingClientRect().height) / e.parentElement.clientHeight) === ${at}; })()`,
			);
		await rests(55);
		await fits();
		await shot("sheet");
		await pull("[data-pull]", -300);
		await rests(100);
		await tap("[data-view=protocol]");
		await shows("[data-step-as=sheet][data-large=protocol]");
		assert.equal(await share(), 100, "as the last one was");
		await tap("[data-step-size]");
		await rests(55);
		await pull("[data-pull]", 320);
		await gone("[data-large]");
		clean();
	});
});
