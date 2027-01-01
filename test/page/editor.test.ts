// The live editor in a real browser, over a made-up backend with made-up pictures: a step from its preview to the list,
// curves and the crop by pointer and keys, what is asked before a file is written, and a phone.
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
import { FakeBackend, finishedRun, runningRun } from "../fake-backend.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const TALL: Viewport = { ...DESKTOP, width: 1400, height: 1300 };

let backend: FakeBackend;
let page: OpenedPage | undefined;
beforeEach(async () => {
	backend = await FakeBackend.start(finishedRun("night-2", { day: 7 }), finishedRun("night-1"));
	backend.drawsResults = true;
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

type Look = { viewport?: Viewport; colorScheme?: "light" | "dark"; role?: "editor" | "admin"; language?: string };
async function open({ viewport = TALL, colorScheme = "light", role = "admin", language = "en-GB" }: Look = {}) {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport,
			colorScheme,
			as: async (server, ctx) => {
				const { pi } = await thingsStore(server.host, ctx);
				return person(server, { name: "Ann", in: [pi], role }, ctx);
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
	const click = browser.click.bind(browser);
	browser.click = async (selector) => {
		await still(selector);
		await click(selector);
	};
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
	await opened.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	await shows("[data-tile-compile]");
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
/** Waits until what `selector` matches has stood in one place for ten frames. */
const still = (selector: string) =>
	page!.browser.evaluate(
		`new Promise((done) => { let last = ""; let same = 0; const look = () => { const r = ${find(selector)}?.getBoundingClientRect(); const now = r === undefined ? "" : [r.left, r.top, r.width].join(); same = now !== "" && now === last ? same + 1 : 0; last = now; if (same >= 10) done(true); else requestAnimationFrame(look); }; look(); })`,
	);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-editor-${name}.png`));
}
const KEYS: Readonly<Record<string, number>> = {
	...{ ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27, Delete: 46 },
	...{ "+": 187, "0": 48 },
};
async function press(key: string, times = 1) {
	const text = key === "Enter" ? { text: "\r" } : key.length === 1 ? { text: key } : {};
	for (let n = 0; n < times; n += 1) {
		const event = { key, windowsVirtualKeyCode: KEYS[key]! };
		await page!.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
		await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	}
}
const focus = (selector: string) => page!.browser.evaluate(`${find(selector)}.focus()`);
/** Types a value into a field beside a slider, and takes it. */
async function type(key: string, text: string) {
	await page!.browser.evaluate(`(() => { const e = ${find(`[data-number=${key}]`)}; e.focus(); e.select(); })()`);
	await page!.browser.call("Input.insertText", { text });
	await press("Enter");
}
const boxOf = (selector: string) =>
	page!.browser.evaluate<{ left: number; top: number; width: number; height: number }>(
		`(() => { const { left, top, width, height } = ${find(selector)}.getBoundingClientRect(); return { left, top, width, height }; })()`,
	);
async function drag(from: readonly [number, number], to: readonly [number, number]) {
	const mouse = (type: string, [x, y]: readonly [number, number]) =>
		page!.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
	await mouse("mousePressed", from);
	await mouse("mouseMoved", [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]);
	await mouse("mouseMoved", to);
	await mouse("mouseReleased", to);
}
/** Opens the editor large, with the result begun. */
async function begin() {
	await page!.browser.wait(`${find("[data-tile=editor] [data-editor-open]")}?.disabled === false`);
	await page!.browser.click("[data-tile=editor] [aria-label='Open Live editor large']");
	await page!.browser.click("[data-large=editor] [data-editor-open]");
	await drawn();
}
const drawn = () =>
	page!.browser.wait(`${find("[data-viewer] img[data-loaded]")} !== null && ${find("[data-badge]")} === null`);
const posts = (end: string) => backend.posts.filter(({ path }) => path.endsWith(end)).length;
/** The steps the backend holds, by their types. */
const held = () => [...backend.editor.sessions.values()].at(-1)!.steps.map(({ type }) => type);

async function clean() {
	const { browser, server } = page!;
	const urls = await browser.evaluate<string[]>("performance.getEntriesByType('resource').map(({ name }) => name)");
	assert.ok(urls.every((url) => !url.startsWith(backend.address)));
	assert.deepEqual([browser.errors, server.errors], [[], []]);
	assert.ok(
		backend.asked.every((request) => !/\/status(\?|$)/.test(request) && !request.startsWith("POST /api/runs")),
	);
}

describe("the live editor on a desktop", { skip: BROWSER_SKIP }, () => {
	it("previews a step, applies it on a press alone, and compares, takes back and resets", async () => {
		const browser = await open();
		await shows("[data-wire=image]");
		await begin();
		await browser.click("[data-command=brightness]");
		await says("[data-command-panel]", "These values change nothing.");
		await type("midtones", "0,3");
		await says("[data-badge]", "Preview, not applied yet");
		assert.deepEqual([held(), posts("/reapply")], [[], 0]);
		await shot("preview");
		await browser.click("[data-apply]");
		await gone("[data-command-panel]");
		await says("[data-steps='1']", "Brightness: Midtones 0.3");
		await drawn();
		await browser.click("[data-command=contrast]");
		await type("amount", "0.4");
		await browser.click("[data-apply]");
		await shows("[data-steps='2']");
		assert.deepEqual(held(), ["brightness", "contrast"]);
		const src = () => browser.evaluate<string>(`${find("[data-viewer] img")}.src`);
		await drawn();
		const edited = await src();
		assert.ok(edited.startsWith(`${page!.origin}/x/jeamy.tile-compile/edit/`), edited);
		assert.equal((await fetch(edited.split("?")[0]!)).status, 401, "its address signs in this page alone");
		// Unedited against edited, the look at the next command included.
		await browser.click("[data-compare=split]");
		await shows("[data-split-line]");
		await says("[data-side=left]", "Before");
		await says("[data-side=right]", "After");
		await browser.click("[data-command=saturation]");
		await type("amount", "0.5");
		await says("[data-badge]", "Preview, not applied yet");
		await shows("[data-split-line]");
		await shot("split");
		await browser.click("[data-command=crop]");
		await gone("[data-split-line]");
		await shows("[data-crop-frame]");
		await browser.click("[data-command=brightness]");
		await browser.click("[data-compare=picture]");
		await browser.click("[data-compare=original]");
		await says("[data-side=whole]", "Before");
		await browser.click("[data-compare=picture]");
		await gone("[data-side=whole]");
		// Held down, the picture is the unedited one until it is let go.
		const { left, top, width, height } = await boxOf("[data-viewer]");
		const mouse = (type: string) =>
			browser.call("Input.dispatchMouseEvent", {
				...{ type, x: left + width / 2, y: top + height / 2, button: "left", buttons: 1, clickCount: 1 },
			});
		await mouse("mousePressed");
		await shows("[data-side=whole]");
		await mouse("mouseReleased");
		await gone("[data-side=whole]");
		await browser.click("[data-undo-step]");
		await shows("[data-steps='1']");
		await browser.click("[data-redo-step]");
		await shows("[data-steps='2']");
		await browser.click("[data-reset]");
		await says("[data-reset-asked]", "They are remembered");
		await browser.click("[data-reset-now]");
		await shows("[data-steps='0']");
		await says("[data-aside] summary", "Remembered steps of night-2 (2)");
		await browser.click("[data-aside] summary");
		await browser.click("[data-reuse]");
		await shows("[data-steps='2']");
		await shot("large");
		await clean();
	});

	it("zooms and moves the picture by wheel, pointer, keys and buttons, and never loses it", async () => {
		const browser = await open();
		await begin();
		const zoom = () => browser.evaluate<number>(`parseInt(${find("[data-zoom]")}.textContent)`);
		const fitted = await zoom();
		const { left, top, width, height } = await boxOf("[data-viewer]");
		const middle = [left + width / 2, top + height / 2] as const;
		await browser.call("Input.dispatchMouseEvent", {
			type: "mouseWheel",
			x: middle[0],
			y: middle[1],
			deltaX: 0,
			deltaY: -400,
		});
		await browser.wait(`parseInt(${find("[data-zoom]")}.textContent) > ${fitted * 1.5}`);
		const before = await boxOf("[data-viewer] img");
		await drag(middle, [middle[0] + 60, middle[1] + 20]);
		const after = await boxOf("[data-viewer] img");
		assert.ok(Math.abs(after.left - before.left - 60) < 2 && Math.abs(after.top - before.top - 20) < 2);
		await focus("[data-viewer]");
		await press("ArrowLeft", 80);
		const far = await boxOf("[data-viewer] img");
		assert.ok(far.left < left + width && far.left + far.width > left, "still in sight");
		await press("0");
		await browser.wait(`parseInt(${find("[data-zoom]")}.textContent) === ${fitted}`);
		await press("+");
		await browser.wait(`parseInt(${find("[data-zoom]")}.textContent) > ${fitted}`);
		await clean();
	});

	it("asks once for many values of a slider, and shows the last", async () => {
		const browser = await open();
		await begin();
		await browser.click("[data-command=contrast]");
		await focus("[data-set=amount]");
		await press("ArrowRight", 30);
		await says("[data-badge]", "Preview");
		await browser.wait(`${find("[data-looking]")}.textContent === ""`);
		assert.ok(posts("/preview-operation") <= 5, String(posts("/preview-operation")));
		const last = backend.posts.findLast(({ path }) => path.endsWith("/preview-operation"))!.body;
		assert.deepEqual(last.operation, { type: "contrast", params: { amount: 0.3 } });
		await press("Escape");
		await gone("[data-command-panel]");
		assert.deepEqual(held(), []);
		await clean();
	});

	it("shows no preview of the command before while the next one's is computed", async () => {
		const browser = await open();
		await begin();
		await browser.click("[data-command=invert]");
		await says("[data-badge]", "Preview");
		// From now on no preview comes.
		backend.instead.set("/preview-operation", () => {});
		await browser.click("[data-command=saturation]");
		await type("amount", "0.5");
		await browser.wait(`${find("[data-looking]")}.textContent !== ""`);
		assert.equal(await count("[data-badge]"), 0);
		backend.instead.clear();
	});

	it("bends curves by pointer and keys, a channel by itself", async () => {
		const browser = await open({ colorScheme: "dark" });
		await begin();
		await browser.click("[data-command=curves]");
		await still("[data-curve-editor]");
		const { left, top, width, height } = await boxOf("[data-curve-editor]");
		await drag([left + width / 2, top + height / 2], [left + width / 2, top + height * 0.3]);
		await says("[data-curve-point]", "Point 3: from 0.5 to 0.7");
		await focus("[data-curve-editor]");
		await press("ArrowUp", 2);
		await says("[data-curve-point]", "to 0.72");
		await browser.click("[data-channel=r]");
		await focus("[data-curve-editor]");
		await press("Delete");
		await says("[data-badge]", "Preview");
		await shot("curves-dark");
		await browser.click("[data-apply]");
		await shows("[data-steps='1']");
		const { params } = [...backend.editor.sessions.values()][0]!.steps[0]!;
		assert.equal((params.points as unknown[]).length, 5);
		assert.equal((params.points_r as unknown[]).length, 4);
		await clean();
	});

	it("crops by frame and by number, turned too", async () => {
		const browser = await open();
		await begin();
		await browser.click("[data-command=crop]");
		await shows("[data-crop-frame]");
		await still("[data-crop-handle='1,1']");
		const handle = await boxOf("[data-crop-handle='1,1']");
		const from = [handle.left + handle.width / 2, handle.top + handle.height / 2] as const;
		await drag(from, [from[0] - 150, from[1] - 100]);
		const wide = await browser.evaluate<number>(`Number(${find("[data-number=w]")}.value.replace(/\\D/g, ""))`);
		assert.ok(wide < 560, String(wide));
		await type("angle", "15");
		await type("w", "320");
		await shot("crop");
		await browser.click("[data-apply]");
		await shows("[data-steps='1']");
		const { type: kind, params } = [...backend.editor.sessions.values()][0]!.steps[0]!;
		assert.deepEqual([kind, params.w, params.angle], ["crop_rotated", 320, 15]);
		await clean();
	});

	it("names the file before it writes one, and says when it would replace it", async () => {
		const browser = await open();
		await begin();
		await browser.click("[data-command=invert]");
		await browser.click("[data-apply]");
		await shows("[data-steps='1']");
		await browser.click("[data-format=png]");
		await says("[data-export-asked]", "will be written to outputs/live_image_export_");
		assert.equal(posts("/export"), 0);
		await browser.click("[data-export-write]");
		await says("[data-exported]", "Written: /made-up/night-2/outputs/live_image_export_");
		await browser.click("[data-format=png]");
		await says("[data-export-asked]", "is there already and would be replaced");
		await browser.evaluate(`${find("[data-preset-name]")}.focus()`);
		await browser.call("Input.insertText", { text: "My nebula" });
		await says("[data-preset-file]", "File: My_nebula.json");
		await browser.click("[data-preset-save]");
		await says("[data-preset-said]", "Saved: My_nebula.json.");
		await browser.evaluate(`${find("[data-preset-name]")}.focus()`);
		await browser.call("Input.insertText", { text: "My nebula" });
		await says("[data-preset-file]", "is there already");
		await says("[data-preset-save]", "Replace it");
		await clean();
	});

	it("offers a new result, its steps staying, and lets people choose when someone else edited the run", async () => {
		const browser = await open();
		await begin();
		await browser.click("[data-command=invert]");
		await browser.click("[data-apply]");
		await shows("[data-steps='1']");
		backend.editor.elsewhere("night-2", { type: "contrast", params: { amount: 0.5 } });
		await browser.click("[data-undo-step]");
		await says("[data-note=conflict]", "Nothing was overwritten.");
		await says("[data-note=conflict]", "Contrast: Amount 0.5");
		await shot("conflict");
		await browser.click("[data-take=mine]");
		await shows("[data-editor=open] [data-steps='1']");
		assert.deepEqual(held(), ["invert"]);
		await browser.click("[data-large=editor] header button:not([data-ai-side-toggle])");
		await browser.click("[data-run=night-1] button");
		// The tile is of the run shown; the edit of the other one is a press away, as it was.
		await says("[data-tile=editor] [data-follows=ready]", "night-1");
		await says("[data-tile=editor] [data-other-edit=night-2]", "Edit of night-2, 1 step");
		await shot("tile");
		await browser.click("[data-tile=editor] [data-other-open]");
		await shows("[data-large=editor] [data-editor=open] [data-steps='1']");
		assert.deepEqual(held(), ["invert"]);
		await clean();
	});

	it("shows no picture of before while a new run is computed, then the new one by itself", async () => {
		const browser = await open();
		await shows("[data-tile=editor] [data-follows=ready] img");
		const night = runningRun("night-3");
		backend.runs.unshift(night);
		await says("[data-tile=editor] [data-computing=new]", "being computed, ");
		assert.equal(await count("[data-tile=editor] img"), 0);
		await says("[data-tile=editor]", "night-3");
		await browser.click("[data-tile=editor] [data-editor-large]");
		await shows("[data-large=editor] [data-follows=computing] progress");
		assert.equal(await count("[data-large=editor] img, [data-large=editor] [data-editor-open]"), 0);
		await shot("computing");
		night.files["outputs/stacked_rgb_hms.fits"] = "fits";
		backend.end(night, "completed");
		backend.tell(night);
		await shows("[data-large=editor] [data-follows=ready] img");
		assert.equal(backend.editor.sessions.size, 0, "no session was begun for it");
		// Computed once more, the picture of before says so.
		backend.begin(night, "BGE");
		await says("[data-large=editor] [data-computing=previous]", "Previous result, being computed anew");
		backend.end(night, "completed");
		await shows("[data-large=editor] [data-follows=ready] img");
		// Edited and then computed anew: one note says so, when it was, and what can be done.
		await browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
		await browser.click("[data-editor-open]");
		await shows("[data-viewer] img[data-loaded]");
		await browser.click("[data-command=invert]");
		await browser.click("[data-apply]");
		await shows("[data-steps='1']");
		backend.begin(night, "HYPERMETRIC_STRETCH");
		await shows("[data-large=editor] [data-computing=previous]");
		const ended = { resume_from: "HYPERMETRIC_STRETCH", ts: new Date().toISOString(), success: true, status: "ok" };
		night.events.push({ type: "resume_end", ...ended });
		backend.end(night, "completed");
		await says("[data-note=new]", "(HYPERMETRIC_STRETCH)");
		await says("[data-note=new]", "The picture here is still the one before.");
		assert.equal(await count("[data-large=editor] [data-note]"), 1);
		await says("[data-restart]", "Take my step over to the new picture");
		await shot("newer");
		await browser.click("[data-restart-fresh]");
		await shows("[data-large=editor] [data-steps='0']");
		await gone("[data-note=new]");
		await says("[data-aside] summary", "Remembered steps of night-3 (1)");
		await clean();
	});

	it("lets an Editor of the table look, and says who may edit", async () => {
		const browser = await open({ role: "editor" });
		await shows("[data-tile=editor] [data-follows=ready] img");
		assert.equal(await count("[data-tile=editor] [data-editor-open]"), 0);
		await browser.click("[data-tile=editor] [data-editor-large]");
		await says("[data-editor-who]", "Only an Admin of this Pi may edit pictures.");
		assert.equal(await count("[data-large=editor] [data-command], [data-large=editor] [data-editor-open]"), 0);
		assert.deepEqual(backend.posts, []);
		await clean();
	});

	it("asks before it takes memory beside a run, and says what stays held when steps of others can't be written over", async () => {
		// Only a backend from before 6377fa2c would write over them.
		backend.editor.binds = false;
		backend.runs.push({ ...runningRun("night-0"), modified: "2020-01-01T00:00:00Z" });
		const browser = await open();
		await shows("[data-run=night-0]");
		await browser.click("[data-run=night-2] button");
		await says("[data-tile=monitor]", "night-2");
		await browser.wait(`${find("[data-tile=editor] [data-editor-open]")}?.disabled === false`);
		await browser.click("[data-tile=editor] [data-editor-open]");
		await says("[data-tile=editor] [data-note=ask]", "A run is being computed.");
		assert.deepEqual(backend.posts, []);
		await shot("ask");
		await browser.click("[data-tile=editor] [data-open-sure]");
		await browser.wait(`${find("[data-tile=editor] [data-editor-open]")} === null`);
		await browser.click("[data-tile=editor] [data-editor-large]");
		await browser.click("[data-command=invert]");
		await browser.click("[data-apply]");
		await shows("[data-steps='1']");
		backend.editor.elsewhere("night-2", { type: "contrast", params: { amount: 0.5 } });
		await browser.click("[data-editor-close]");
		await says("[data-note=left]", "for an earlier session of night-2");
		await shot("left");
		await clean();
	});

	it("names the file edited, and says why editing can't end or a result isn't opened", async () => {
		const browser = await open({ viewport: PHONE, language: "de-DE" });
		await browser.click("[data-card=editor]");
		await browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
		backend.editor.undecided = {
			code: "RESULT_AMBIGUOUS",
			candidates: ["outputs/stacked_rgb_bge.fits", "outputs/stacked_rgb_hms.fits"],
		};
		await browser.click("[data-editor-open]");
		await says("[data-note=trouble]", "Nichts geöffnet: Mehr als eine Datei kommt als Ergebnis infrage");
		await says("[data-note=trouble]", "outputs/stacked_rgb_bge.fits, outputs/stacked_rgb_hms.fits");
		await shot("ambiguous");
		backend.editor.undecided = undefined;
		backend.editor.old = [174e6, 174e6];
		await browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
		await browser.click("[data-editor-open]");
		await drawn();
		await says("[data-edited-file]", "Bearbeitete Datei: outputs/stacked_rgb_hms.fits");
		await says("[data-old-copies]", "Aufbewahrte frühere Bilder in outputs/: 2 (348 MB)");
		await browser.evaluate(`${find("[data-editor-more]")}.open = true`);
		await browser.evaluate(`${find("[data-delete-copy]")}.scrollIntoView({ block: "center" })`);
		await browser.click("[data-delete-copy]");
		await shows("[data-delete-copy-confirm]");
		await shot("delete-copy");
		await browser.click("[data-delete-copy-confirm] [data-things-confirm-go]");
		await says("[data-old-copies]", ": 1 (174 MB)");
		await gone("[data-delete-copy-confirm]");
		await browser.evaluate(`${find("[data-command=invert]")}.scrollIntoView({ block: "center" })`);
		await browser.click("[data-command=invert]");
		await shows("[data-apply]");
		// Below the picture, which stays in sight as the page scrolls.
		await browser.evaluate(`${find("[data-apply]")}.scrollIntoView({ block: "center" })`);
		await browser.click("[data-apply]");
		await shows("[data-steps='1']");
		backend.editor.full = "Kein Platz mehr auf dem Laufwerk";
		await browser.evaluate(`${find("[data-editor-close]")}.scrollIntoView({ block: "center" })`);
		await browser.click("[data-editor-close]");
		await says("[data-note=trouble]", "Das Backend konnte die letzten Schritte nicht speichern. Kein Platz mehr");
		assert.equal(await count("[data-note=left]"), 0);
		assert.ok(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"));
		await shot("unwritten");
		assert.ok(browser.errors.every((error) => !error.includes(backend.address)));
		await clean();
	});

	it("asks how to go on with an earlier picture that isn't of the result", async () => {
		const run = backend.runs.find(({ id }) => id === "night-2")!;
		run.files["outputs/live_edit.fits"] = "fits";
		backend.editor.saved.set("night-2", { steps: [{ type: "invert", params: {} }], redo: [] });
		const browser = await open({ viewport: PHONE, language: "de-DE" });
		await browser.click("[data-card=editor]");
		await browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
		await browser.click("[data-editor-open]");
		await says("[data-note=choice]", "ein Bild aus einer früheren Bearbeitung, ohne Angabe zum Ergebnis.");
		await says("[data-note=choice]", "Die Liste hat 1 Schritt.");
		assert.equal(await count("[data-choose]"), 3);
		const edge = (selector: string) =>
			browser.evaluate<number>(
				`Math.max(...[...document.querySelectorAll(${JSON.stringify(selector)})].map((one) => one.getBoundingClientRect().right))`,
			);
		assert.ok((await edge("[data-choose]")) < (await edge("[data-note=choice]")), "the buttons fit");
		assert.equal(backend.editor.sessions.size, 0);
		assert.ok(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"));
		await browser.evaluate(`${find("[data-note=choice]")}.scrollIntoView({ block: "center" })`);
		await shot("choice");
		await browser.click("[data-choose=rebuild]");
		await drawn();
		await shows("[data-steps='1']");
		assert.deepEqual([await count("[data-note=choice]"), backend.editor.chosen], [0, ["rebuild"]]);
		await clean();
	});

	it("says that computing slows a run in progress", async () => {
		const browser = await open();
		await begin();
		assert.equal(await count("[data-loads-run]"), 0);
		backend.runs.push({ ...runningRun("night-3"), modified: "2031-01-01T00:00:00Z" });
		await browser.evaluate("history.back()");
		await shows("[data-tile=editor]");
		await browser.reload();
		// The table follows the run that is computed; the picture of the other one is opened beside it.
		await shows("[data-tile=editor] [data-follows=computing]");
		await browser.click("[data-run=night-2] button");
		await says("[data-tile=editor]", "Each step here slows it down a little.");
	});
});

describe("the live editor on a phone", { skip: BROWSER_SKIP }, () => {
	it("fits, takes fingers, and is in German", async () => {
		const browser = await open({ viewport: PHONE, language: "de-DE", colorScheme: "dark" });
		await browser.click("[data-card=editor]");
		await browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
		await browser.click("[data-editor-open]");
		await drawn();
		await browser.click("[data-command=saturation]");
		await says("[data-command-panel]", "Sättigung");
		await type("amount", "0,5");
		await says("[data-badge]", "Vorschau, noch nicht angewendet");
		await shot("phone");
		const [stage, slider] = [await boxOf("[data-viewer]"), await boxOf("[data-set=amount]")];
		assert.ok(stage.top + stage.height > 60 && stage.top + stage.height <= slider.top, "the picture stays in sight");
		await browser.click("[data-apply]");
		await says("[data-steps='1']", "Sättigung: Betrag 0,5");
		await browser.click("[data-command=crop]");
		await browser.evaluate(`${find("[data-viewer]")}.scrollIntoView({ block: "center" })`);
		await still("[data-crop-frame]");
		const frame = await boxOf("[data-crop-frame]");
		const [x, y] = [frame.left + frame.width / 2, frame.top + frame.height / 2];
		await type("w", "300");
		await still("[data-crop-frame]");
		await browser.evaluate(`${find("[data-viewer]")}.scrollIntoView({ block: "center" })`);
		await still("[data-crop-frame]");
		const touch = (kind: string, at?: readonly [number, number]) =>
			browser.call("Input.dispatchTouchEvent", {
				type: kind,
				touchPoints: at === undefined ? [] : [{ x: at[0], y: at[1] }],
			});
		const middle = await boxOf("[data-crop-frame]");
		const from = [middle.left + middle.width / 2, middle.top + middle.height / 2] as const;
		await touch("touchStart", from);
		await touch("touchMove", [from[0] + 20, from[1]]);
		await touch("touchMove", [from[0] + 50, from[1]]);
		await touch("touchEnd");
		await browser.wait(`${find("[data-crop-frame]")}.getBoundingClientRect().left > ${middle.left + 25}`);
		assert.ok(x > 0 && y > 0);
		await shot("phone-crop");
		assert.equal(
			await browser.evaluate(
				`(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
			),
			false,
			"it scrolls sideways",
		);
		await clean();
	});
});
