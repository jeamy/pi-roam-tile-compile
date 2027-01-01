// Fingers on the canvas, as a browser sends them, all the way to what they do: a tablet, and a phone held sideways.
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
	SHOTS,
	targetPath,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../../contract.ts";
import { FakeBackend, type FakeRun, finishedRun } from "../fake-backend.ts";
import { CONFIG, RESUME_SCHEMA } from "../fake-config.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const PAGES = {
	upright: { width: 820, height: 1180, phone: true },
	tablet: { width: 1024, height: 768, phone: true },
	phone: { width: 844, height: 390, phone: true },
} as const;
const FOLDERS = Array.from({ length: 60 }, (_, at) => ({ name: `night_${at}`, type: "dir" as const }));

let backend: FakeBackend;
let run: FakeRun;
let page: OpenedPage | undefined;
beforeEach(async () => {
	run = finishedRun("night-1");
	run.config = CONFIG;
	backend = await FakeBackend.start(run);
	backend.schema = RESUME_SCHEMA;
	backend.begin(run, "BGE");
	backend.folders["/made-up/lights"] = [];
	backend.folders["/made-up"] = FOLDERS;
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

type Spot = { readonly x: number; readonly y: number };
const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const ask = <T>(script: string) => page!.browser.evaluate<T>(script);
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
const gone = (selector: string) => page!.browser.wait(`${find(selector)} === null`);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-fingers-${name}.png`));
}

/** Puts fingers down, moves them to `to` in steps, and lifts them. `holds`: how long they stay before they move. */
async function touch(from: readonly Spot[], to: readonly Spot[] = from, holds = 0) {
	const send = (type: string, touchPoints: readonly object[]) =>
		page!.browser.call("Input.dispatchTouchEvent", { type, touchPoints });
	const at = (part: number) =>
		from.map(({ x, y }, id) => ({ id, x: x + (to[id]!.x - x) * part, y: y + (to[id]!.y - y) * part }));
	// One after the other, as fingers come.
	for (let n = 1; n <= from.length; n += 1) await send("touchStart", at(0).slice(0, n));
	if (holds > 0) await pause(holds);
	if (to !== from) for (let n = 1; n <= 8; n += 1) await send("touchMove", at(n / 8));
	await send("touchEnd", []);
	await pause(200);
}
const middle = async (selector: string): Promise<Spot> => {
	const { x, y, width, height } = await page!.browser.box(selector);
	return { x: x + width / 2, y: y + height / 2 };
};
const tap = async (selector: string) => touch([await middle(selector)]);
/** A place of the canvas where nothing is, with room around it. */
async function free(): Promise<Spot> {
	const at = await ask<Spot | null>(
		`(() => { const s = ${find("[data-stage]")}; const r = s.getBoundingClientRect(); for (let y = r.top + 20; y < r.bottom - 20; y += 7) for (let x = r.left + 20; x < r.right - 20; x += 7) if ([[0,0],[12,0],[-12,0],[0,12],[0,-12],[12,12],[12,-12],[-12,12],[-12,-12]].every(([a, b]) => document.elementFromPoint(x + a, y + b) === s)) return { x, y }; return null; })()`,
	);
	assert.ok(at !== null, "some of the canvas is free");
	return at;
}
type Look = Spot & { readonly zoom: number };
const view = () =>
	ask<Look>(
		`(() => { const m = new DOMMatrix(getComputedStyle(${find("[data-measured]")}).transform); return { x: m.e, y: m.f, zoom: m.a }; })()`,
	);
const isFar = () => ask<boolean>(`${find("[data-stage]")}.hasAttribute("data-far")`);
const near = (a: number, b: number, by = 2) => assert.ok(Math.abs(a - b) <= by, `${a} is ${b}`);

async function open(size: keyof typeof PAGES) {
	page = await openPage(
		{
			plugins: [PLUGIN],
			viewport: PAGES[size],
			colorScheme: "light",
			as: (server, ctx) => owner(server, ctx),
			ownServer: "each case has a backend of its own",
		},
		context,
	);
	const things = await thingsStore(page.server.host, context);
	const { pi } = things;
	const table = await things.make({ kind: TableKind.name, name: "Nights", workspace: pi, input: {}, by: BY }, context);
	const userAgent = await ask<string>("navigator.userAgent");
	await page.browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en-GB" });
	await page.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	// A phone begins with the flow of the work.
	if (size === "phone") {
		await shows("[data-home=board]");
		await tap("[data-home=board]");
	}
	await shows("[data-measured]");
	await shows("[data-tile=parameters] [data-field]");
	await pause(300);
}
/** Zooms by the button until tiles show their content, and brings `selector` to the middle. */
async function closeTo(selector: string) {
	for (let n = 0; n < 12 && (await view()).zoom < 0.8; n += 1) await tap("[aria-label='Zoom in']");
	assert.equal(await isFar(), false);
	for (let n = 0; n < 12; n += 1) {
		const [at, stage] = [await middle(selector), await middle("[data-stage]")];
		const by = { x: stage.x - at.x, y: stage.y - at.y };
		if (Math.hypot(by.x, by.y) < 30) return;
		const step = Math.min(1, 150 / Math.max(Math.abs(by.x), Math.abs(by.y)));
		const from = await free();
		await touch([from], [{ x: from.x + by.x * step, y: from.y + by.y * step }]);
	}
}

describe("fingers on the canvas", { skip: BROWSER_SKIP }, () => {
	for (const size of ["tablet", "phone"] as const) {
		it(`pans by one and zooms by two around their middle, on a ${size}`, async () => {
			await open(size);
			assert.equal(await isFar(), true, "it begins with the whole table");
			await shot(`${size}-far`);
			const [at, before] = [await free(), await view()];
			await touch([at], [{ x: at.x + 60, y: at.y + 35 }]);
			const panned = await view();
			near(panned.x - before.x, 60);
			near(panned.y - before.y, 35);
			assert.equal(panned.zoom, before.zoom);
			// Two fingers, apart and along: what was between them stays between them.
			const mid = await middle("[data-stage]");
			const stage = await page!.browser.box("[data-stage]");
			const under = (camera: Look, { x, y }: Spot) => ({
				x: (x - stage.x - camera.x) / camera.zoom,
				y: (y - stage.y - camera.y) / camera.zoom,
			});
			// The whole table is smaller on a phone: nearer together first, they come as close to the tiles.
			const apart = size === "phone" ? 30 : 40;
			await touch(
				[
					{ x: mid.x - apart, y: mid.y },
					{ x: mid.x + apart, y: mid.y },
				],
				[
					{ x: mid.x - 160, y: mid.y + 20 },
					{ x: mid.x + 200, y: mid.y + 20 },
				],
			);
			const zoomed = await view();
			near(zoomed.zoom / panned.zoom, 180 / apart, 0.05);
			const [was, is] = [under(panned, mid), under(zoomed, { x: mid.x + 20, y: mid.y + 20 })];
			near(was.x, is.x, 3);
			near(was.y, is.y, 3);
			assert.equal(await isFar(), false);
			assert.equal(await ask(`${find("[data-large]")} === null`), true, "no tile opened by it");
			await shot(`${size}-near`);
			// Two taps beside the tiles show all again.
			const beside = await free();
			await touch([beside]);
			assert.equal((await view()).zoom, zoomed.zoom, "one tap does nothing");
			await pause(300);
			for (let n = 0; n < 2; n += 1) {
				await page!.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [beside] });
				await page!.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			}
			await pause(500);
			near((await view()).zoom, before.zoom, 0.01);
			assert.equal(await isFar(), true);
			clean();
		});
	}

	it("opens a tile by a tap, from afar and near by, and leaves its buttons theirs", async () => {
		await open("tablet");
		await tap("[data-tile=statistics]");
		await shows("[data-large=statistics]");
		await tap("[data-step-close]");
		await shows("[data-measured]");
		await closeTo("[data-tile=monitor] [data-head]");
		await tap("[data-tile=monitor] [data-head] h2");
		await shows("[data-large=monitor]");
		await tap("[data-step-close]");
		await closeTo("[data-tile=monitor] [data-head]");
		await tap("[data-tile=monitor] [data-head] [aria-expanded]");
		await shows("[data-tile=monitor][data-folded]");
		assert.equal(await ask(`${find("[data-large]")} === null`), true);
		clean();
	});

	it("moves a tile held by its head, for tablets alone, and by the buttons", async () => {
		await open("tablet");
		const left = () => ask<number>(`parseFloat(${find("[data-tile=runs]")}.style.left)`);
		const [start, { zoom }] = [await left(), await view()];
		const others = () =>
			ask<string>(
				`[...document.querySelectorAll("[data-tile]:not([data-tile=runs])")].map((e) => e.style.left).join()`,
			);
		const stood = await others();
		const at = await middle("[data-tile=runs]");
		// Moved at once, it is the view that goes.
		await touch([at], [{ x: at.x + 50, y: at.y }]);
		assert.equal(await left(), start);
		await touch(
			[at].map(({ x, y }) => ({ x: x + 50, y })),
			[{ x: at.x + 90, y: at.y }],
			600,
		);
		near(await left(), start + 40 / zoom, 10);
		assert.equal(await ask(`${find("[data-large]")} === null`), true);
		const held = await left();
		await tap("[data-move-mode]");
		await tap("[data-tile=runs]");
		await shows("[data-tile=runs][data-picked]");
		await shot("tablet-move");
		await tap("[aria-label='To the right']");
		assert.equal(await left(), held + 20);
		const now = await middle("[data-tile=runs]");
		await touch([now], [{ x: now.x - 40, y: now.y }]);
		near(await left(), held + 20 - 40 / zoom, 10);
		const last = await left();
		await page!.browser.call("Page.reload");
		await shows("[data-measured]");
		assert.equal(await left(), last, "it is kept");
		assert.equal(await others(), stood, "and so is where the page had put the others");
		// The desktop's own is as it was.
		await page!.browser.call("Emulation.setTouchEmulationEnabled", { enabled: false });
		await page!.browser.call("Emulation.setDeviceMetricsOverride", {
			...{ width: 1500, height: 900, deviceScaleFactor: 1, mobile: false },
		});
		await page!.browser.wait(`!${find("[data-stage]")}.hasAttribute("data-by-finger")`);
		await shows("[data-measured]");
		assert.notEqual(await left(), last);
		clean();
	});

	it("leaves a list its finger, and a sheet from a tile all of them", async () => {
		await open("tablet");
		await closeTo("[data-tile=lights] [data-choose]");
		await tap("[data-tile=lights] [data-choose]");
		await shows("[data-folder-picker] li button");
		await tap("[data-folder-picker] li button");
		const list = "[data-folder-picker] ul";
		await page!.browser.wait(`${find(list)}?.scrollHeight > ${find(list)}?.clientHeight + 100`);
		await closeTo(list);
		const [before, at] = [await view(), await middle(list)];
		await touch([at], [{ x: at.x, y: at.y - 80 }]);
		assert.ok((await ask<number>(`${find(list)}.scrollTop`)) > 30, "the list scrolls");
		assert.deepEqual(await view(), before, "the canvas doesn't");
		await touch(
			[
				{ x: at.x - 30, y: at.y },
				{ x: at.x + 30, y: at.y },
			],
			[
				{ x: at.x - 60, y: at.y },
				{ x: at.x + 60, y: at.y },
			],
		);
		assert.ok((await view()).zoom > before.zoom * 1.5, "two fingers zoom over it");
		await tap("[data-show-all]");
		await closeTo("[data-tile=monitor] [data-stop]");
		await tap("[data-tile=monitor] [data-stop]");
		await shows("[data-stop-confirm]");
		await page!.browser.settled("[data-stop-confirm]");
		const [still, sheet] = [await view(), await page!.browser.box("[data-stop-confirm]")];
		await touch([{ x: sheet.x + 30, y: sheet.y + 14 }], [{ x: sheet.x + 110, y: sheet.y + 40 }]);
		assert.deepEqual(await view(), still);
		await tap("[data-stop-confirm] [data-things-confirm-go]");
		await gone("[data-stop-confirm]");
		assert.equal(backend.stops.length, 1);
		clean();
	});

	it("keeps the legend off its buttons beside an open side bar", async () => {
		await open("upright");
		const [legend, button] = [
			await page!.browser.box("ul:has(> [data-carries])"),
			await page!.browser.box("[data-show-all]"),
		];
		await shot("tablet-upright");
		assert.ok(legend.width > 0 && legend.y + legend.height <= button.y, JSON.stringify([legend, button]));
		clean();
	});

	it("tells of a wire by a tap, also between two tiles seen from afar", async () => {
		await open("tablet");
		const at = await ask<Spot>(
			`(() => { const p = ${find("[data-wire] path")}; const at = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM()); return { x: at.x, y: at.y }; })()`,
		);
		await touch([at]);
		await shows("[data-told]");
		await shot("tablet-wire");
		await tap("[data-told] button");
		await gone("[data-told]");
		clean();
	});
});
