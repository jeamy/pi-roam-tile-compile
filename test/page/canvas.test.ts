// Everything that is reached from a tile on the canvas, with real presses all the way to what it does: a mouse on the
// canvas as it opens and on one zoomed and moved, a finger on a phone. The canvas pans, drags, zooms and scrolls by the
// same presses, and React hands it those of a sheet that a tile opened. No press here is one the page makes itself.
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
	owner,
	PHONE,
	SHOTS,
	targetPath,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { TableKind, type TileName } from "../../contract.ts";
import { FakeBackend, type FakeRun, finishedRun, runningRun } from "../fake-backend.ts";
import { CONFIG, RESUME_SCHEMA } from "../fake-config.ts";
import { isOrder } from "../fake-tools.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };
const LIGHTS = "/made-up/lights";
const fits = (n: number, name = "light") =>
	Array.from({ length: n }, (_, at) => ({ name: `${name}_${at}.fits`, type: "file" as const }));

let backend: FakeBackend;
let run: FakeRun;
let page: OpenedPage | undefined;
let nights = 0;
beforeEach(async () => {
	run = finishedRun(`old-${++nights}`);
	// Long over: what was just written to is asked about.
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	run.config = CONFIG;
	backend = await FakeBackend.start(run);
	backend.schema = RESUME_SCHEMA;
	backend.folders[LIGHTS] = fits(40);
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
const gone = (selector: string) => page!.browser.wait(`${find(selector)} === null`);
const says = (selector: string, text: string) =>
	page!.browser.wait(`(${find(selector)}?.textContent ?? "").includes(${JSON.stringify(text)})`);
const drawn = () =>
	page!.browser.evaluate(
		"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))",
	);
async function until(is: () => boolean, what: string) {
	const end = Date.now() + 10_000;
	while (!is()) {
		assert.ok(Date.now() < end, what);
		await new Promise((done) => setTimeout(done, 20));
	}
}
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-canvas-${name}.png`));
}
const KEYS: Readonly<Record<string, number>> = { Enter: 13, Escape: 27, ArrowDown: 40 };
async function key(name: string) {
	const event = { key: name, windowsVirtualKeyCode: KEYS[name]!, ...(name === "Enter" ? { text: "\r" } : {}) };
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: name, windowsVirtualKeyCode: KEYS[name]! });
}
/** Where the view of the canvas is. */
const view = () => page!.browser.evaluate<string>(`${find("[data-measured]")}.style.transform`);
/** Turns the wheel by `y` over the middle of `selector`. */
async function wheel(selector: string, y: number, modifiers = 0) {
	const box = await page!.browser.box(selector);
	const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await page!.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: 0, deltaY: y, modifiers });
	await new Promise((done) => setTimeout(done, 250));
	await drawn();
}

type Look = "opened" | "moved" | "phone";
async function open(look: Look) {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport: look === "phone" ? PHONE : WIDE,
			colorScheme: "light",
			as: (server, ctx) => owner(server, ctx),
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
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en-GB" });
	await opened.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	await shows("[data-tile-compile]");
	if (look !== "phone") {
		await shows("[data-tile=parameters] [data-field]");
		await shows("[data-tile=protocol] [data-count]");
		await browser.click("[data-show-all]");
		await drawn();
	}
	if (look === "moved") {
		// Larger than it is drawn, and off its place.
		for (let n = 0; n < 5; n += 1) await browser.click("[aria-label='Zoom in']");
		await scrollCanvas(-130, 90);
	}
	return handOf(look);
}
/** Turns the wheel over a place of the canvas where no tile is. */
async function scrollCanvas(x: number, y: number) {
	const at = await page!.browser.evaluate<{ x: number; y: number } | null>(
		`(() => { const stage = ${find("[data-stage]")}; const r = stage.getBoundingClientRect(); for (let y = r.top + 5; y < r.bottom; y += 23) for (let x = r.left + 5; x < r.right; x += 23) if (document.elementFromPoint(x, y) === stage) return { x, y }; return null; })()`,
	);
	assert.ok(at !== null, "some of the canvas is free");
	await page!.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: -x, deltaY: -y });
	await new Promise((done) => setTimeout(done, 120));
}

/** How a person at such a page reaches a tile and presses what is in it. */
function handOf(look: Look) {
	const { browser } = page!;
	const isPhone = look === "phone";
	/** Brings `selector` into sight as a person does: the canvas by the wheel, a page by scrolling. */
	const bring = async (selector: string) => {
		await shows(selector);
		for (let n = 0; n < 6; n += 1) {
			const off = await browser.evaluate<{ x: number; y: number } | null>(
				`(() => { const e = ${find(selector)}; const stage = e.closest("[data-stage]"); if (stage === null) { e.scrollIntoView({ block: "center" }); return null; }
				for (let up = e.parentElement; up !== stage; up = up.parentElement) if (up.scrollHeight > up.clientHeight && getComputedStyle(up).overflowY === "auto") { e.scrollIntoView({ block: "nearest" }); break; }
				const [r, s] = [e.getBoundingClientRect(), stage.getBoundingClientRect()]; const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
				if (x > s.left + 60 && x < s.right - 60 && y > s.top + 60 && y < s.bottom - 90) return null;
				return { x: s.left + s.width / 2 - x, y: s.top + s.height / 2 - y }; })()`,
			);
			if (off === null) return;
			await scrollCanvas(off.x, off.y);
		}
	};
	const push = async (selector: string) => {
		await browser.wait(`${find(selector)}?.disabled !== true`);
		await bring(selector);
		// A picture that arrives or a tile that grows moves it: pressed once it rests, and brought again if it went away.
		await browser.evaluate(
			`new Promise((done) => { let last = ""; let same = 0; const look = () => { const r = ${find(selector)}?.getBoundingClientRect(); const now = r === undefined || [...document.images].some((one) => !one.complete) ? "" : [r.left, r.top, r.width].join(); same = now !== "" && now === last ? same + 1 : 0; last = now; if (same >= 20) done(true); else requestAnimationFrame(look); }; look(); })`,
		);
		await bring(selector);
		await browser.settled(selector);
		if (!isPhone) return browser.click(selector);
		const box = await browser.box(selector);
		const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
		await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
		await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	};
	return {
		browser,
		isPhone,
		push,
		/** What `tile` is found by; on a phone it is opened first. */
		at: async (tile: TileName): Promise<string> => {
			if (!isPhone) return `[data-tile=${tile}]`;
			if ((await browser.evaluate(`${find("[data-large]")} !== null`)) as boolean) {
				await push("[data-large] > header button:not([data-ai-side-toggle])");
			}
			await push(`[data-card=${tile}]`);
			return `[data-large=${tile}]`;
		},
		type: async (selector: string, text: string) => {
			await push(selector);
			await browser.evaluate(`${find(selector)}.select()`);
			await browser.call("Input.insertText", { text });
		},
		confirm: async (sheet: string) => {
			await push(`${sheet} [data-things-confirm-go]`);
		},
	};
}

for (const look of ["opened", "moved", "phone"] as const) {
	const name = { opened: "as it opens", moved: "zoomed and moved", phone: "on a phone" }[look];
	describe(`from the tiles, ${name}`, { skip: BROWSER_SKIP }, () => {
		it("a folder is chosen, and another one allowed", async () => {
			const { at, push, type, confirm, isPhone } = await open(look);
			const tile = await at("lights");
			await push(`${tile} [data-field=input]`);
			await type(`${tile} [data-field=input]`, "/nights/2030");
			await key("Enter");
			await push(`${tile} [data-choose]`);
			await push("[data-folder-picker] [data-grant]");
			await shows("[data-grant-confirm]");
			// Escape is the sheet's: the folders below it stay.
			await key("Escape");
			await gone("[data-grant-confirm]");
			await shows("[data-folder-picker]");
			await push("[data-folder-picker] [data-grant]");
			await type("[data-grant-path]", "/nights/2030");
			await push("[data-grant-check]");
			await shows("[data-grant-look=ready]");
			const before = isPhone ? "" : await view();
			await confirm("[data-grant-confirm]");
			await gone("[data-grant-confirm]");
			await says("[data-granted]", "Allowed: /nights/2030");
			if (!isPhone) assert.equal(await view(), before, "the canvas stays where it was");
			await push("[data-take-folder]");
			await gone("[data-folder-picker]");
			assert.equal(backend.writes.length, 1);
			clean();
		});

		it("the lights are scanned beside a run", async () => {
			backend.runs.unshift(runningRun("night-3"));
			const { at, push, type } = await open(look);
			const tile = await at("lights");
			await type(`${tile} [data-field=input]`, LIGHTS);
			await key("Enter");
			await push(`${tile} [data-scan]`);
			await push(`${tile} [data-scan-beside]`);
			await says(tile, "reading the files");
			assert.equal(backend.posts.filter(({ path }) => path === "/api/scan").length, 1);
			clean();
		});

		it("a new run is started, and stopped", async () => {
			const { at, push, type, confirm } = await open(look);
			await type(`${await at("lights")} [data-field=input]`, LIGHTS);
			await key("Enter");
			await push(`${await at("monitor")} [data-new-run]`);
			await shows("[data-start=ready]");
			await push("[data-start-go]");
			await confirm("[data-start-confirm]");
			await until(() => backend.starts.length === 1, "the start");
			await shows("[data-large=monitor]");
			await push("[data-large=monitor] > header button:not([data-ai-side-toggle])");
			const tile = await at("monitor");
			await push(`${tile} [data-stop]`);
			await confirm("[data-stop-confirm]");
			await gone("[data-stop-confirm]");
			await until(() => backend.stops.length === 1, "the stop");
			clean();
		});

		it("a run is resumed from a phase", async () => {
			const { at, push, confirm } = await open(look);
			await push(`${await at("monitor")} [data-phase=PCC] [data-entry=yes]`);
			await shows("[data-resume=ready]");
			await push("[data-resume-go]");
			await confirm("[data-resume-confirm]");
			await until(() => backend.resumes.length === 1, "the resume");
			clean();
		});

		it("a value is changed and saved", async () => {
			const { at, push, type, isPhone } = await open(look);
			const tile = await at("parameters");
			if (isPhone) await type("[data-search]", "k_max");
			await type(`${tile} [data-field="pcc.k_max"]`, "3.2");
			await key("Enter");
			await says(tile, "1 change");
			if (isPhone) await push("[data-review-open]");
			else await push(`${tile} [data-to-save]`);
			await push("[data-review]");
			await push("[data-save]");
			await says("[data-saved=saved]", "Config saved.");
			assert.ok(backend.config.includes("3.2"));
			clean();
		});

		it("a run is deleted", async () => {
			const { at, push, type, confirm, isPhone } = await open(look);
			const tile = await at("monitor");
			if (!isPhone) await push(`${tile} [aria-label='Open Run monitor large']`);
			await push("[data-delete]");
			await type("[data-delete-name]", run.id);
			await confirm("[data-delete-confirm]");
			await gone("[data-delete-confirm]");
			assert.equal(backend.runs.length, 0);
			clean();
		});

		it("the calibration is set", async () => {
			backend.folders["/made-up"] = [{ name: "master.fits", type: "file" }];
			const { at, push, browser, isPhone } = await open(look);
			const source = `${await at("calibration")} [data-source=dark]`;
			await push(`${source} [role=switch]`);
			await browser.wait(`${find(`${source} [role=switch]`)}.checked`);
			// A list of the browser's own: it opens on the press, and the keys choose in it.
			const select = `${source}${isPhone ? "" : " header"} select`;
			await push(select);
			assert.equal(await browser.evaluate(`document.activeElement === ${find(select)}`), true);
			await key("ArrowDown");
			await key("Enter");
			await browser.wait(`${find(select)}.value === "true"`);
			await push(`${source} [data-choose]`);
			await push("[data-folder-picker] li button");
			await push("[data-folder-picker] li button:not([data-folder])");
			await gone("[data-folder-picker]");
			await browser.wait(`${find(`${source} [data-field$=dark_master]`)}.value === "/made-up/master.fits"`);
			clean();
		});

		it("a situation is chosen, and taken back", async () => {
			const { at, push, isPhone } = await open(look);
			await at("parameters");
			if (isPhone) await push("[data-more-values] summary");
			await push("[data-situation=fewFrames]");
			await shows("[data-situation=fewFrames][aria-pressed=true]");
			if (!isPhone) await shows("[data-changes]");
			await push("[data-situation=fewFrames]");
			await shows("[data-situation=fewFrames][aria-pressed=false]");
			await gone("[data-changes]");
			clean();
		});

		it("a queue is stopped", async () => {
			backend.config = CONFIG.replace("color_mode: OSC", "color_mode: MONO");
			backend.features = ["nested_run_id"];
			backend.folders[LIGHTS] = ["Ha", "OIII"].flatMap((filter) => fits(35, filter));
			const { at, push, type, confirm, isPhone } = await open(look);
			const tile = await at("lights");
			await type(`${tile} [data-field=input]`, LIGHTS);
			await key("Enter");
			if (!isPhone) await push(`${tile} [data-edit-filters]`);
			for (const filter of ["Ha", "OIII"]) {
				await push("[data-large=lights] [data-add-filter]");
				const added = `[data-large=lights] [data-filter=""]`;
				await type(`${added} [data-field=filter-pattern]`, `${filter}_*`);
				await key("Enter");
				await type(`${added} [data-field=filter-name]`, filter);
				await key("Enter");
				await shows(`[data-large=lights] [data-filter=${filter}]`);
			}
			if (!isPhone) await push("[data-large=lights] > header button:not([data-ai-side-toggle])");
			await push(`${await at("monitor")} [data-new-run]`);
			await shows("[data-start=ready]");
			await push("[data-start-go]");
			await confirm("[data-start-confirm]");
			await push("[data-large=monitor] [data-stop-queue]");
			await confirm("[data-stop-queue-confirm]");
			await shows("[data-queue=cancelled]");
			assert.equal(backend.stops.length, 1);
			clean();
		});

		it("the editor's question of an earlier picture is answered", async () => {
			run.files["outputs/live_edit.fits"] = "fits";
			backend.editor.saved.set(run.id, { steps: [{ type: "invert", params: {} }], redo: [] });
			const { at, push } = await open(look);
			const tile = await at("editor");
			await push(`${tile} [data-editor-open]`);
			await shows(`${tile} [data-note=choice]`);
			await push(`${tile} [data-choose=rebuild]`);
			await gone(`${tile} [data-note=choice]`);
			await until(() => backend.editor.sessions.size === 1, "the session");
			assert.deepEqual(backend.editor.chosen, ["rebuild"]);
			clean();
		});

		it("steps someone else made meanwhile are chosen over", async () => {
			const { at, push, isPhone } = await open(look);
			const tile = await at("editor");
			await push(`${tile} [data-editor-open]`);
			await gone(`${tile} [data-editor-open]`);
			if (!isPhone) await push(`${tile} [data-editor-large]`);
			await push("[data-command=invert]");
			await push("[data-apply]");
			await shows("[data-steps='1']");
			backend.editor.elsewhere(run.id, { type: "contrast", params: { amount: 0.5 } });
			if (isPhone) await push("[data-undo-step]");
			else {
				await push("[data-large=editor] > header button:not([data-ai-side-toggle])");
				await push(`${tile} [data-tile-undo]`);
				await says(tile, "Nothing was written over.");
				await push(`${tile} [data-editor-large]`);
			}
			await push("[data-note=conflict] [data-take=mine]");
			await shows("[data-editor=open] [data-steps='1']");
			assert.deepEqual(
				[...backend.editor.sessions.values()].at(-1)?.steps.map(({ type }) => type),
				["invert"],
			);
			clean();
		});

		it("the button that deletes stays where it is as the picture comes", async () => {
			let come = () => {};
			const there = new Promise<void>((done) => {
				come = done;
			});
			backend.hold = (path) => (path.endsWith("/image-preview") ? there : undefined);
			const { at, push, isPhone, browser } = await open(look);
			const tile = await at("monitor");
			if (!isPhone) await push(`${tile} [aria-label='Open Run monitor large']`);
			await says("[data-large=monitor]", "270 of 300");
			await browser.wait(`${find("[data-delete]")}?.disabled === false`);
			await browser.evaluate(`${find("[data-delete]")}.scrollIntoView({ block: "center" })`);
			const place = () => browser.evaluate<number>(`${find("[data-delete]")}.getBoundingClientRect().top`);
			const before = await place();
			assert.equal(await browser.evaluate(`${find("[data-large=monitor] img")}?.naturalHeight > 0`), false);
			come();
			await browser.wait(`${find("[data-large=monitor] img")}?.naturalHeight > 0`);
			await drawn();
			assert.equal(await place(), before);
			await shot(`delete-${look}`);
			clean();
		});

		it("a tool is run", async () => {
			backend.tools.disk.add(`${run.dir}/outputs/stacked_rgb.fits`);
			backend.tools.astap = { program: "/made-up/astap/astap_cli", dataDir: "/made-up/astap", catalogs: ["d50"] };
			const { at, push, isPhone } = await open(look);
			const tile = await at("tools");
			if (!isPhone) {
				if (await page!.browser.evaluate(`${find(`${tile} [aria-expanded=false]`)} !== null`)) {
					await push(`${tile} [aria-expanded=false]`);
				}
				await push(`${tile} [data-open-tools]`);
			}
			if (isPhone) await push("[data-tool-part=picture]");
			await push("[data-from-run=image]");
			await push("[data-folder-picker] li button");
			await gone("[data-folder-picker]");
			if (isPhone) await push("[data-tool-part=astap]");
			await push("[data-look=astap]");
			await shows("[data-astap=found]");
			if (isPhone) await push("[data-tool-part=start]");
			await push("[data-order=solve]");
			await push("[data-tool-confirm] [data-agree=intoRun]");
			await push("[data-tool-confirm] [data-things-confirm-go]");
			await shows("[data-job=solve][data-job-state=running]");
			assert.equal(backend.posts.filter(({ path }) => isOrder(path)).length, 1);
			clean();
		});

		it("the result is edited after the editor asked", async () => {
			backend.runs.push({ ...runningRun("night-0"), modified: "2019-01-01T00:00:00Z" });
			const { at, push, isPhone } = await open(look);
			await push(`${await at("runs")} [data-run=${run.id}] button`);
			const tile = await at("editor");
			await push(`${tile} [data-editor-open]`);
			await push(`${tile} [data-open-sure]`);
			await gone(`${tile} [data-editor-open]`);
			if (!isPhone) await push(`${tile} [data-editor-large]`);
			await push("[data-command=invert]");
			await push("[data-apply]");
			await shows("[data-steps='1']");
			if (!isPhone) {
				await push("[data-large=editor] > header button:not([data-ai-side-toggle])");
				await push(`${tile} [data-tile-undo]`);
				await until(() => [...backend.editor.sessions.values()][0]?.steps.length === 0, "the step taken back");
				await push(`${tile} [data-tile-redo]`);
				await until(() => [...backend.editor.sessions.values()][0]?.steps.length === 1, "and done again");
				await push(`${tile} [data-editor-large]`);
			}
			await push("[data-editor-close]");
			await until(() => backend.editor.sessions.size === 0, "the end");
			clean();
		});

		it("the AI is asked", async () => {
			const { at, push, type, isPhone } = await open(look);
			const tile = await at("ai");
			if (!isPhone) {
				await push(`${tile} [aria-expanded=false]`);
				await push(`${tile} [data-ai-open]`);
			}
			await type("[data-ai-question]", "Why was Raw chosen?");
			await push("[data-ai-send]");
			await says("[data-ai-entry=model] [data-ai-text]", "An invented answer.");
			assert.equal(backend.ai.questions.length, 1);
			clean();
		});

		it("two runs are chosen and compared", async () => {
			backend.runs.push(finishedRun("night-9"));
			const { at, push } = await open(look);
			const tile = await at("runs");
			await push(`${tile} [data-run=${run.id}] input`);
			await push(`${tile} [data-run=night-9] input`);
			await push(`${tile} [data-compare-runs]`);
			await push("[data-compare-pictures]");
			await shows("[data-split-line]");
			clean();
		});
	});
}

describe("the canvas itself", { skip: BROWSER_SKIP }, () => {
	it("leaves the wheel to a list that scrolls, and zooms over it with Ctrl", async () => {
		backend.folders[LIGHTS] = fits(3);
		const { push } = await open("opened");
		backend.folders["/made-up"] = Array.from({ length: 60 }, (_, at) => ({
			name: `night_${at}`,
			type: "dir" as const,
		}));
		await push("[data-tile=lights] [data-choose]");
		await push("[data-folder-picker] li button");
		const list = "[data-folder-picker] ul";
		await page!.browser.wait(`${find(list)}?.scrollHeight > ${find(list)}?.clientHeight + 100`);
		const scrolled = () => page!.browser.evaluate<number>(`${find(list)}.scrollTop`);
		const before = await view();
		await wheel(list, 120);
		assert.ok((await scrolled()) > 0, "the list scrolls");
		assert.equal(await view(), before, "the canvas doesn't");
		// What is left of a turn doesn't run on into the canvas; the next one is the canvas's.
		await wheel(list, 100_000);
		const end = await scrolled();
		await wheel(list, 120);
		assert.equal(await scrolled(), end);
		assert.notEqual(await view(), before, "at the end of the list the canvas moves");
		const moved = await view();
		await wheel(list, -120, 2);
		assert.notEqual(await view(), moved, "Ctrl zooms");
		await shot("list");
		clean();
	});

	it("opens no tile whose button is pressed twice, and drags none by it", async () => {
		const { browser, push } = await open("opened");
		const fold = "[data-tile=runs] [data-head] [aria-expanded]";
		const left = () => browser.evaluate(`${find("[data-tile=runs]")}.style.left`);
		const place = await left();
		await push(fold);
		const { x, y, width, height } = await browser.box(fold);
		const at = { x: x + width / 2, y: y + height / 2, button: "left", buttons: 1 };
		for (const clickCount of [1, 2]) {
			await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...at, clickCount });
			await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, clickCount });
		}
		await drawn();
		assert.equal(await browser.evaluate(`${find("[data-large]")} === null`), true);
		assert.equal(await left(), place);
		// Beside its buttons it still opens.
		const head = await browser.box("[data-tile=runs] [data-head] h2");
		const beside = { x: head.x + head.width + 6, y: head.y + head.height / 2, button: "left", buttons: 1 };
		for (const clickCount of [1, 2]) {
			await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...beside, clickCount });
			await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...beside, clickCount });
		}
		await shows("[data-large=runs]");
		clean();
	});

	it("stays where it is while a sheet over it is pressed, dragged on and closed", async () => {
		backend.begin(run, "BGE");
		const { browser, push } = await open("moved");
		await push("[data-tile=monitor] [data-stop]");
		const sheet = "[data-stop-confirm]";
		await browser.settled(sheet);
		const before = await view();
		const box = await browser.box(sheet);
		const from = { x: box.x + 30, y: box.y + 14 };
		const mouse = (type: string, x: number, y: number) =>
			browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
		await mouse("mousePressed", from.x, from.y);
		await mouse("mouseMoved", from.x + 80, from.y + 30);
		await mouse("mouseReleased", from.x + 80, from.y + 30);
		await wheel(sheet, 200);
		assert.equal(await view(), before);
		await shows(sheet);
		// Beside it: the press closes the question and is nothing to the canvas or a tile.
		await mouse("mousePressed", 700, 960);
		await mouse("mouseReleased", 700, 960);
		await gone(sheet);
		assert.equal(await view(), before);
		assert.deepEqual(backend.stops, []);
		// And afterwards it is moved as ever.
		await scrollCanvas(40, 0);
		assert.notEqual(await view(), before);
		clean();
	});

	it("tells of a wire on a press, and takes it back", async () => {
		const { browser, push } = await open("opened");
		await push("[data-wire] text");
		await shows("[data-told]");
		await browser.click("[data-told] button");
		await gone("[data-told]");
		clean();
	});
});
