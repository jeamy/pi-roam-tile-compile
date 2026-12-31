// The previews in a real browser: both ways in, the picture before and after, what is tried stays here until it is taken
// over, keys, a phone and the dark look.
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
import { TablePreview } from "../../preview/own.ts";
import { FakeBackend, type FakeRun, finishedRun } from "../fake-backend.ts";
import { RESUME_SCHEMA } from "../fake-config.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };
const CONFIG = "bge:\n  method: autobge\n  autobge:\n    poly_degree: 2\nhypermetric_stretch:\n  target_bg: 0.15\n";

let backend: FakeBackend;
let run: FakeRun;
let page: OpenedPage | undefined;
let tableId: TableId;
beforeEach(async () => {
	run = finishedRun("night-1");
	run.config = CONFIG;
	backend = await FakeBackend.start(run);
	backend.schema = RESUME_SCHEMA;
	backend.config = CONFIG;
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

type Look = { viewport?: Viewport; role?: "editor" | "admin"; language?: string; colorScheme?: "light" | "dark" };
async function open({ viewport = WIDE, role = "admin", language = "en-GB", colorScheme = "light" }: Look = {}) {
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
	tableId = table as TableId;
	const { browser } = opened;
	// While the table loads its tiles still move: a press measured then lands beside.
	const click = browser.click.bind(browser);
	browser.click = async (selector) => {
		await shows(selector);
		await browser.evaluate(
			`new Promise((done) => { let last = ""; let same = 0; const look = () => { const r = ${find(selector)}?.getBoundingClientRect(); const now = r === undefined ? "" : [r.left, r.top, r.width].join(); same = now !== "" && now === last ? same + 1 : 0; last = now; if (same >= 10) done(true); else requestAnimationFrame(look); }; look(); })`,
		);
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
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-preview-${name}.png`));
}
const KEYS: Readonly<Record<string, number>> = {
	...{ Home: 36, End: 35, PageUp: 33, ArrowLeft: 37 },
	Enter: 13,
	ArrowRight: 39,
	ArrowLeft: 37,
	"+": 187,
};
async function press(key: string) {
	const text = key === "Enter" ? { text: "\r" } : key === "+" ? { text: "+" } : {};
	const event = { key, windowsVirtualKeyCode: KEYS[key]! };
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}
/** The picture shown has arrived. */
const loaded = () => shows("[data-viewer] img[data-loaded]");
/** Sets a slider as dragging it would, to each of `values` in one go. */
const drag = (path: string, ...values: number[]) =>
	page!.browser.evaluate(
		`(() => { const e = ${find(`[data-slider="${path}"]`)}; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; for (const v of ${JSON.stringify(values)}) { set.call(e, String(v)); e.dispatchEvent(new Event("input", { bubbles: true })); } })()`,
	);
const wide = () =>
	page!.browser.evaluate<boolean>(
		`(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
	);
/** From the monitor over the resume to the preview of `kind`. */
async function viaResume(kind: "bge" | "hms") {
	const { browser } = page!;
	await browser.click("[data-view=monitor]");
	await browser.click(`[data-large] [data-phase=${kind === "bge" ? "BGE" : "HYPERMETRIC_STRETCH"}] [data-entry=yes]`);
	await browser.click(`[data-resume] [data-open-preview=${kind}]`);
	await shows(`[data-preview=${kind}]`);
}
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);

/** The line between before and after: its middle, the visible picture's edges, what it tells, and where the picture is cut. */
const line = () =>
	page!.browser.evaluate<{
		x: number;
		y: number;
		now: number;
		cut: number;
		left: number;
		right: number;
		picture: string;
	}>(
		`(() => {
			const of = (selector) => document.querySelector(selector).getBoundingClientRect();
			const [line, stage, picture] = [of("[data-split-line]"), of("[data-viewer]"), of("[data-half]")];
			const cut = parseFloat(${find("[data-half]")}.style.clipPath.split(" ")[1]);
			return {
				x: line.left + line.width / 2, y: line.top + line.height / 2,
				now: Number(${find("[data-split-line]")}.getAttribute("aria-valuenow")),
				cut: picture.right - (picture.width * cut) / 100,
				left: Math.max(stage.left, picture.left), right: Math.min(stage.right, picture.right),
				picture: [picture.left, picture.top].map(Math.round).join(),
			};
		})()`,
	);
async function pull(from: readonly [number, number], to: readonly [number, number]) {
	const mouse = (type: string, [x, y]: readonly [number, number]) =>
		page!.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
	await mouse("mousePressed", from);
	await mouse("mouseMoved", [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]);
	await mouse("mouseMoved", to);
	await mouse("mouseReleased", to);
	await drawn();
}
/** Two frames on: what a pointer did is drawn. */
const drawn = () =>
	page!.browser.evaluate(
		"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))",
	);
const isNear = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a} and ${b}`);

describe("the line between before and after", { skip: BROWSER_SKIP }, () => {
	async function parted(look: Look = {}) {
		const browser = await open(look);
		if (look.viewport === undefined) await viaResume("bge");
		else {
			await browser.click("[data-card=monitor]");
			await browser.click("[data-large] [data-phase=BGE] [data-entry=yes]");
			await browser.click("[data-resume] [data-open-preview=bge]");
		}
		await browser.click("[data-compute]");
		await loaded();
		await browser.click("[data-view-of=split]");
		await shows("[data-split-line]");
		await browser.evaluate(`${find("[data-viewer]")}.scrollIntoView({ block: "center" })`);
		return browser;
	}

	it("is dragged in the picture and by keys, names its sides, and leaves the picture where it is", async () => {
		const browser = await parted();
		await says("[data-side=left]", "Before");
		await says("[data-side=right]", "After");
		const first = await line();
		isNear(first.cut, first.x, "the picture is cut at the line");
		assert.equal(first.now, 50);
		// Taken beside its middle it doesn't jump.
		await pull([first.x + 10, first.y - 60], [first.x + 110, first.y]);
		const second = await line();
		isNear(second.x, first.x + 100, "it follows");
		isNear(second.cut, second.x, "with the picture's cut");
		await shot("line");
		await pull([second.x, second.y], [second.right - 20, second.y]);
		await gone("[data-side=right]");
		assert.equal(await count("[data-side=left]"), 1);

		await browser.evaluate(`${find("[data-split-line]")}.focus()`);
		await press("Home");
		assert.equal((await line()).now, 0);
		await gone("[data-side=left]");
		for (const [key, now] of [
			["ArrowRight", 2],
			["PageUp", 12],
			["ArrowLeft", 10],
			["End", 100],
		] as const) {
			await press(key);
			assert.equal((await line()).now, now, key);
		}
		await says("[data-tile-compile]", "Before");
		assert.equal(
			await browser.evaluate(`${find("[data-split-line]")}.getAttribute("aria-valuetext")`),
			"Before 100 %, After 0 %",
		);
		assert.equal((await line()).picture, first.picture, "the picture never moved");
	});

	it("stays in reach however the picture is zoomed and moved, which is done beside it", async () => {
		const browser = await parted();
		await browser.evaluate(`${find("[data-viewer]")}.focus()`);
		for (let n = 0; n < 8; n += 1) await press("+");
		const near = await line();
		await pull([near.x + 120, near.y], [near.x + 420, near.y + 40]);
		const moved = await line();
		assert.notEqual(moved.picture, near.picture, "beside the line the picture moves");
		assert.equal(moved.now, near.now);
		assert.ok(moved.x >= moved.left && moved.x <= moved.right);
		isNear(moved.cut, moved.x, "the cut goes with the line");
		await pull([moved.x, moved.y], [moved.x - 150, moved.y]);
		const after = await line();
		isNear(after.x, moved.x - 150, "it is dragged");
		assert.equal(after.picture, moved.picture, "the picture isn't");
		await shot("line-zoomed");
	});

	it("follows a finger, in German", async () => {
		const browser = await parted({ viewport: { ...PHONE, width: 390 }, language: "de-DE" });
		await says("[data-side=left]", "Vorher");
		await says("[data-side=right]", "Nachher");
		const { x, y, picture } = await line();
		const touch = (type: string, at?: readonly [number, number]) =>
			browser.call("Input.dispatchTouchEvent", {
				type,
				touchPoints: at === undefined ? [] : [{ x: at[0], y: at[1] }],
			});
		await touch("touchStart", [x + 12, y]);
		await touch("touchMove", [x - 20, y]);
		await touch("touchMove", [x - 68, y]);
		await touch("touchEnd");
		await drawn();
		const now = await line();
		isNear(now.x, x - 80, "the finger");
		assert.equal(now.picture, picture);
		assert.equal(await wide(), false);
		await shot("phone-line");
		clean();
	});
});

describe("a preview on a desktop", { skip: BROWSER_SKIP }, () => {
	it("is computed on a press, shows before, after, split and the background's model, and takes nothing over", async () => {
		const browser = await open();
		await viaResume("bge");
		await shows("[data-no-preview]");
		assert.deepEqual(backend.previews, [], "opening it computes nothing");
		await browser.click("[data-compute]");
		await loaded();
		await says("[data-measures]", "R");
		await says("[data-measures]", "not applied: made up");
		await says("[data-limits]", "at most 1600 px");
		assert.equal(await count("[data-viewer] img"), 1);
		await shot("bge");
		await browser.click("[data-dots]");
		await shows("[data-points] circle");
		assert.equal(await count("[data-points] circle"), 40);
		await browser.click("[data-view-of=split]");
		await shows("[data-half]");
		await shot("bge-split");
		await browser.click("[data-view-of=model]");
		await gone("[data-half]");
		await loaded();
		await shot("bge-model");

		// By keys: the slider recomputes, the picture zooms.
		const sent = backend.previews.length;
		await browser.evaluate(`${find('[data-slider="bge.autobge.poly_degree"]')}.focus()`);
		await press("ArrowRight");
		await browser.wait(`${find('[data-preview-params] [data-field="bge.autobge.poly_degree"]')}.value === "3"`);
		await shows("[data-take]:not(:disabled)");
		await says("[data-preview=bge]", "Computed in");
		while (backend.previews.length < sent + 3) await new Promise((done) => setTimeout(done, 20));
		await gone("[data-preview-busy]");
		await gone("[data-other-values]");
		await browser.evaluate(`${find("[data-viewer]")}.focus()`);
		await press("+");
		await shows("[data-viewer][data-zoomed]");

		assert.equal(
			await browser.evaluate(`${find("[data-preview=bge]")}.querySelector("[data-to-resume]") === null`),
			true,
		);
		await browser.click("[data-view=parameters]");
		await says("[data-large]", "no open changes");
		assert.equal(run.config, CONFIG);
		assert.ok(
			backend.posts.every(
				({ path, body }) => path.endsWith("-preview") || body.dry_run === true || path.endsWith("/validate"),
			),
		);
		clean();
	});

	it("takes what was tried into the draft on a press, and leads on to the resume with it", async () => {
		const browser = await open({ language: "de-DE" });
		await viaResume("hms");
		await browser.click("[data-compute]");
		await loaded();
		await says("[data-measures]", "log D");
		const sent = backend.previews.length;
		// Drawn over many values: one computation, of where it stopped.
		await drag("hypermetric_stretch.target_bg", 0.2, 0.22, 0.25, 0.3);
		while (backend.previews.length === sent) await new Promise((done) => setTimeout(done, 20));
		await gone("[data-preview-busy]");
		await gone("[data-other-values]");
		assert.equal(backend.previews.length, sent + 1);
		assert.equal((backend.previews.at(-1)?.body.params as { target_bg: number }).target_bg, 0.3);
		await browser.click("[data-view-of=before]");
		await loaded();
		await shot("hms");
		await browser.click("[data-take]");
		await says("[data-preview=hms]", "In den Entwurf übernommen");
		await browser.click("[data-to-resume]");
		await shows("[data-resume=ready]");
		await says("[data-option='hypermetric_stretch.target_bg']", "0.15 → 0.3");
		assert.equal(backend.resumes.length, 0);
		assert.equal(run.config, CONFIG);
		clean();
	});

	it("is reached from a parameter too, warns beside a run and then computes on a press alone", async () => {
		backend.jobs.set("job_7", { type: "run", state: "running", run_id: "another", data: { runs_dir: "/made-up" } });
		backend.runs.push({ ...finishedRun("another"), status: "running", phases: [], modified: "2019-01-01T00:00:00Z" });
		const browser = await open({ colorScheme: "dark" });
		await browser.click("[data-view=runs]");
		await browser.click("[data-run=night-1] button");
		await browser.click("[data-view=parameters]");
		await browser.click("[data-group=bge]");
		await browser.click("[data-param='bge.method'] button");
		await browser.click("[data-help='bge.method'] [data-open-preview=bge]");
		await shows("[data-preview=bge]");
		await says("[data-preview=bge]", "A run is being computed");
		await browser.click("[data-compute]");
		await loaded();
		const sent = backend.previews.length;
		await drag("bge.autobge.poly_degree", 4);
		await browser.evaluate("new Promise((done) => setTimeout(done, 900))");
		assert.equal(backend.previews.length, sent);
		await shows("[data-other-values]");
		await shot("dark");
		await browser.click("[data-compute]");
		await gone("[data-other-values]");
		clean();
	});

	it("says why there is none, and what the backend refuses", async () => {
		backend.previewRefusal = "an invented bound";
		const browser = await open();
		await viaResume("bge");
		await browser.click("[data-compute]");
		await says("[data-preview-trouble=refused]", "Refused by the backend: an invented bound");
		await browser.evaluate(
			`(() => { const e = ${find('[data-preview-params] [data-field="bge.method"]')}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, '"classic"'); e.dispatchEvent(new Event("change", { bubbles: true })); })()`,
		);
		await says("[data-preview=bge]", "computes AutoBGE alone");
		assert.equal(await browser.evaluate(`${find("[data-compute]")}.disabled`), true);
	});

	it("is shown to an Editor as it was computed, without a way to compute", async () => {
		const browser = await open({ role: "editor" });
		await shows("[data-tile=parameters] [data-field]");
		await browser.click("[data-view=parameters]");
		await browser.click("[data-group=hypermetric_stretch]");
		await browser.click("[data-param='hypermetric_stretch.target_bg'] button");
		await browser.click("[data-help] [data-open-preview=hms]");
		await shows("[data-preview-who]");
		assert.equal(await count("[data-compute], [data-take]"), 0);
		assert.equal(await count("[data-preview-params] [data-field]:enabled, [data-slider]:enabled"), 0);
		assert.deepEqual(backend.posts, []);
		clean();
	});
});

describe("what was tried or chosen", { skip: BROWSER_SKIP }, () => {
	const shared = CONFIG.replace("target_bg: 0.15", "target_bg: 0.3");

	it("goes on to the resume as chosen also where the shared config says it already", async () => {
		backend.config = shared;
		const browser = await open();
		await viaResume("hms");
		await drag("hypermetric_stretch.target_bg", 0.3);
		await browser.click("[data-take]");
		await says("[data-preview=hms]", "already in the shared config");
		assert.equal(await browser.evaluate(`${find('[data-slider="hypermetric_stretch.target_bg"]')}.value`), "0.3");
		await browser.click("[data-to-resume]");
		await shows("[data-resume=ready]");
		await says("[data-option='hypermetric_stretch.target_bg']", "0.15 → 0.3");
		assert.equal(
			await browser.evaluate(`${find("[data-option='hypermetric_stretch.target_bg'] input")}.checked`),
			true,
		);
		clean();
	});

	it("is unticked when the value chosen becomes another one", async () => {
		backend.config = shared;
		const browser = await open();
		await viaResume("hms");
		await drag("hypermetric_stretch.target_bg", 0.25);
		await browser.click("[data-take]");
		await browser.click("[data-to-resume]");
		await shows("[data-resume=ready]");
		await says("[data-option='hypermetric_stretch.target_bg']", "0.15 → 0.25");
		// Someone else takes the change back in the draft: what would be taken now is the shared config's value.
		await page!.server.host.root(async (inner) => {
			const desk = await inner.get(TableDesk, { table: tableId });
			const changes = [{ path: "hypermetric_stretch.target_bg", typed: null }];
			await desk.editParams({ changes, from: "hand", owner: false }, inner);
		}, context);
		await says("[data-resume]", "was unticked");
		await shows("[data-saved]");
		assert.equal(
			await browser.evaluate(`${find("[data-option='hypermetric_stretch.target_bg'] input")}.checked`),
			false,
		);
		clean();
	});

	it("isn't computed by itself when another run ends, and says when another question took its place", async () => {
		backend.jobs.set("job_7", { type: "run", state: "running", run_id: "another", data: { runs_dir: "/made-up" } });
		const another = { ...finishedRun("another"), status: "running", phases: [], modified: "2019-01-01T00:00:00Z" };
		backend.runs.push(another);
		const browser = await open();
		await browser.click("[data-view=runs]");
		await browser.click("[data-run=night-1] button");
		await viaResume("hms");
		await browser.click("[data-compute]");
		await loaded();
		await drag("hypermetric_stretch.target_bg", 0.3);
		const sent = backend.previews.length;
		backend.jobs.delete("job_7");
		backend.end(another, "completed");
		await browser.wait(`!(${find("[data-preview=hms]")}.textContent ?? "").includes("A run is being computed")`);
		await browser.evaluate("new Promise((done) => setTimeout(done, 900))");
		assert.equal(backend.previews.length, sent, "nothing was changed since");

		// Another asker computes; the page's question waits and is then replaced by a later one of this table.
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		backend.previewHold = () => held;
		const run1 = { id: run.id, dir: run.dir };
		await page!.server.host.root(async (inner) => {
			const preview = await inner.get(TablePreview, { table: tableId });
			const ask = (kind: "bge" | "hms") => preview.render({ kind, run: run1, values: {}, besideRun: true }, inner);
			const first = ask("bge");
			while (backend.previewing.now === 0) await new Promise((done) => setTimeout(done, 10));
			await drag("hypermetric_stretch.target_bg", 0.35);
			await says("[data-preview-busy]", "Another preview");
			const last = ask("hms");
			await new Promise((done) => setTimeout(done, 200));
			release();
			await Promise.all([first, last]);
		}, context);
		await says("[data-preview-trouble=old]", "another request at this table");
		clean();
	});

	const option = "[data-option='hypermetric_stretch.target_bg'] input";
	const ticked = () => page!.browser.evaluate<boolean>(`${find(option)}.checked`);
	/** Someone else's change to the draft. */
	const elsewhere = (typed: string | null) =>
		page!.server.host.root(async (inner) => {
			const desk = await inner.get(TableDesk, { table: tableId });
			const changes = [{ path: "hypermetric_stretch.target_bg", typed }];
			await desk.editParams({ changes, from: "hand", owner: false }, inner);
		}, context);
	/** At the resume, coming from the preview with `value` tried and taken. */
	async function handedOver(value: number) {
		await viaResume("hms");
		// The run's own values are there: before, the slider stands at the default.
		await shows("[data-compute]:not(:disabled)");
		await drag("hypermetric_stretch.target_bg", value);
		await page!.browser.click("[data-take]");
		await shows("[data-to-resume]");
	}

	it("is handed over with the value the preview shows: another one in its place isn't ticked", async () => {
		backend.config = shared;
		const browser = await open();
		await handedOver(0.3);
		await elsewhere("0.4");
		await browser.click("[data-to-resume]");
		await says("[data-unticked]", "was unticked");
		await shows("[data-resume=ready], [data-resume=choose]");
		await shows(option);
		assert.equal(await ticked(), false);
		clean();
	});

	it("stays unticked after back and forward in the browser", async () => {
		backend.config = shared;
		const browser = await open();
		await handedOver(0.25);
		await browser.click("[data-to-resume]");
		await shows("[data-resume=ready]");
		await elsewhere(null);
		await says("[data-resume]", "was unticked");
		await browser.evaluate("history.back()");
		await gone("[data-resume]");
		await browser.evaluate("history.forward()");
		await shows("[data-resume=choose]");
		await shows(option);
		assert.equal(await ticked(), false);
		await says("[data-unticked]", "was unticked");
		clean();
	});

	it("is given to the resume also where it is the default and the shared config says nothing", async () => {
		backend.config = "bge:\n  method: autobge\n";
		run.config = CONFIG.replace("target_bg: 0.15", "target_bg: 0.2");
		const browser = await open();
		await handedOver(0.1);
		await says("[data-preview=hms]", "matches the default");
		await browser.click("[data-to-resume]");
		await shows("[data-resume=ready]");
		await says("[data-option='hypermetric_stretch.target_bg']", "0.2 → 0.1");
		assert.equal(await ticked(), true);
		clean();
	});

	it("is told as had already, not as changed, once the run has it", async () => {
		backend.config = shared;
		const browser = await open();
		await handedOver(0.25);
		await browser.click("[data-to-resume]");
		await shows("[data-resume=ready]");
		run.config = CONFIG.replace("target_bg: 0.15", "target_bg: 0.25");
		await browser.click("[data-resume-again]");
		await says("[data-had]", "has the chosen value already");
		assert.equal(await count("[data-unticked]"), 0);
		clean();
	});

	it("is computed also when another run begins and ends while the value comes to rest", async () => {
		const browser = await open();
		// Chosen by hand: the other run that comes would be shown in its place else.
		await browser.click("[data-view=runs]");
		await browser.click("[data-run=night-1] button");
		await viaResume("hms");
		await browser.click("[data-compute]");
		await loaded();
		// The rest before a computation is held, so that another run can come and go within it.
		await browser.evaluate(`(() => {
			const [set, clear] = [window.setTimeout.bind(window), window.clearTimeout.bind(window)];
			const held = new Map();
			let ids = 1e9;
			window.setTimeout = (act, ms, ...more) => (ms === 300 ? (held.set(++ids, act), ids) : set(act, ms, ...more));
			window.clearTimeout = (id) => (held.delete(id) ? undefined : clear(id));
			window.release = () => { window.setTimeout = set; for (const act of held.values()) act(); held.clear(); };
		})()`);
		await drag("hypermetric_stretch.target_bg", 0.3);
		const sent = backend.previews.length;
		backend.jobs.set("job_7", { type: "run", state: "running", run_id: "another", data: { runs_dir: "/made-up" } });
		const another = { ...finishedRun("another"), status: "running", phases: [], modified: "2019-01-01T00:00:00Z" };
		backend.runs.push(another);
		await says("[data-preview=hms]", "A run is being computed");
		backend.jobs.delete("job_7");
		backend.end(another, "completed");
		await browser.wait(`!(${find("[data-preview=hms]")}.textContent ?? "").includes("A run is being computed")`);
		await browser.evaluate("window.release()");
		while (backend.previews.length === sent) await new Promise((done) => setTimeout(done, 20));
		await gone("[data-other-values]");
		clean();
	});

	it("names what the preview's bounds don't take, and shows no slider that would tell another value", async () => {
		const own = `${CONFIG}  protect_b: 20\n`;
		run.config = own;
		backend.config = own;
		await open();
		await viaResume("hms");
		await says("[data-limits]", "protect_b only between 0.1 and 15");
		assert.equal(await count('[data-slider="hypermetric_stretch.protect_b"]'), 0);
		assert.equal(await count('[data-slider="hypermetric_stretch.target_bg"]'), 1);
	});
});

describe("a preview on a phone", { skip: BROWSER_SKIP }, () => {
	it("fits 390 px, computed, split and with its measures", async () => {
		const browser = await open({ viewport: { ...PHONE, width: 390 } });
		await browser.click("[data-card=monitor]");
		await browser.click("[data-large] [data-phase=BGE] [data-entry=yes]");
		await browser.click("[data-resume] [data-open-preview=bge]");
		await shows("[data-compute]");
		// Where the buttons below the picture stand, in every frame from the first on: none may move under a finger.
		await browser.evaluate(
			`(() => { window.__tops = new Set(); const look = () => { const e = ${find("[data-view-of=split]")}; if (e !== null) window.__tops.add(Math.round(e.getBoundingClientRect().top - ${find("[data-compute]")}.getBoundingClientRect().top + ${find("[data-compute]")}.offsetTop)); requestAnimationFrame(look); }; look(); })()`,
		);
		await browser.click("[data-compute]");
		await loaded();
		await gone("[data-preview-busy]");
		await drawn();
		assert.equal(await browser.evaluate("window.__tops.size"), 1, "nothing moved as the computing ended");
		assert.equal(await wide(), false);
		await shot("phone");
		await browser.click("[data-view-of=split]");
		await shows("[data-half]");
		assert.equal(await wide(), false);
		await shot("phone-split");
		clean();
	});
});
