// Drawing on the background's preview in a real browser, with a mouse, fingers and keys, all the way to what it does: the
// question to the backend, the table's draft and the resume. And the histogram of the picture shown.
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
} from "@earendil-works/pi-roam/v1/testing";
import { type TableId, TableKind } from "../../contract.ts";
import { TableDesk } from "../../own.server.ts";
import { TablePreview } from "../../preview/own.ts";
import { FakeBackend, type FakeRun, finishedRun } from "../fake-backend.ts";
import { RESUME_SCHEMA } from "../fake-config.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const CONFIG = "bge:\n  method: autobge\n  autobge:\n    poly_degree: 2\n";
const AREAS = "bge.autobge.exclusion_polygons";
const PLACES = "bge.autobge.user_sample_points";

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

const GO = "[data-resume-confirm] [data-things-confirm-go]";
type Spot = readonly [x: number, y: number];
const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const ask = <T>(script: string) => page!.browser.evaluate<T>(script);
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
const gone = (selector: string) => page!.browser.wait(`${find(selector)} === null`);
const says = (selector: string, text: string) =>
	page!.browser.wait(`(${find(selector)}?.textContent ?? "").includes(${JSON.stringify(text)})`);
const count = (selector: string) => ask<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const drawn = () => ask("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-draw-${name}.png`));
}
const wide = () =>
	ask<boolean>(
		`(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
	);

type Look = { phone?: boolean; role?: "editor" | "admin"; language?: string; colorScheme?: "light" | "dark" };
/** The background's preview, computed. */
async function open({ phone = false, role = "admin", language = "en-GB", colorScheme = "light" }: Look = {}) {
	page = await openPage(
		{
			plugins: [PLUGIN],
			viewport: phone ? { ...PHONE, width: 390 } : { ...DESKTOP, width: 1700, height: 1000 },
			colorScheme,
			as: async (server, ctx) => {
				const { pi } = await thingsStore(server.host, ctx);
				return person(server, { name: "Ann", in: [pi], role }, ctx);
			},
			ownServer: "each case has a backend of its own",
		},
		context,
	);
	const { browser, server } = page;
	const things = await thingsStore(server.host, context);
	const { pi } = things;
	const table = await things.make({ kind: TableKind.name, name: "Nights", workspace: pi, input: {}, by: BY }, context);
	tableId = table as TableId;
	const userAgent = await ask<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
	await page.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	await shows("[data-tile-compile]");
	await ask('document.querySelector("[data-show-all]")?.click()');
	const press = async (selector: string) => {
		await shows(selector);
		await ask(`${find(selector)}.click()`);
	};
	if (role === "admin") {
		await press(phone ? "[data-card=monitor]" : "[data-view=monitor]");
		await press("[data-large] [data-phase=BGE] [data-entry=yes]");
		await press("[data-resume] [data-open-preview=bge]");
	} else {
		await press("[data-view=parameters]");
		await press("[data-group=bge]");
		await press(`[data-param='${AREAS}'] button`);
		await press("[data-help] [data-open-preview=bge]");
	}
	if (role === "admin") await press("[data-compute]:not(:disabled)");
	else {
		await server.host.root(async (inner) => {
			const preview = await inner.get(TablePreview, { table: tableId });
			await preview.render({ kind: "bge", run: { id: run.id, dir: run.dir }, values: {}, besideRun: false }, inner);
		}, context);
	}
	await shows("[data-viewer] img[data-loaded]");
	await gone("[data-preview-busy]");
	await ask(`${find("[data-viewer]")}.scrollIntoView({ block: "center" })`);
	await drawn();
	return browser;
}
const choose = async (tool: string) => {
	await ask(`${find(`[data-draw-tool=${tool}]`)}.click()`);
	await shows(`[data-draw-layer=${tool}]`);
};
const act = async (name: string) => {
	await shows(`[data-draw=${name}]:not(:disabled)`);
	await ask(`${find(`[data-draw=${name}]`)}.click()`);
	await drawn();
};
/** Where a place of the picture, in shares, is on the screen. */
async function onScreen([x, y]: Spot): Promise<Spot> {
	const box = await page!.browser.box("[data-draw-layer]");
	return [box.x + x * box.width, box.y + y * box.height];
}
const mouse = async (type: string, [x, y]: Spot) =>
	void (await page!.browser.call("Input.dispatchMouseEvent", {
		type,
		x,
		y,
		button: "left",
		buttons: 1,
		clickCount: 1,
	}));
async function tapAt(spot: Spot) {
	const at = await onScreen(spot);
	await mouse("mousePressed", at);
	await mouse("mouseReleased", at);
	await drawn();
}
async function pull(from: Spot, to: Spot) {
	const [a, b] = [await onScreen(from), await onScreen(to)];
	await mouse("mousePressed", a);
	await mouse("mouseMoved", [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
	await mouse("mouseMoved", b);
	await mouse("mouseReleased", b);
	await drawn();
}
/** Fingers down at `from`, moved to `to`, lifted; in the screen's pixels. */
async function fingers(from: readonly Spot[], to: readonly Spot[] = from) {
	const send = (type: string, spots: readonly Spot[]) =>
		page!.browser.call("Input.dispatchTouchEvent", { type, touchPoints: spots.map(([x, y], id) => ({ id, x, y })) });
	for (let n = 1; n <= from.length; n += 1) await send("touchStart", from.slice(0, n));
	if (to !== from) {
		for (let n = 1; n <= 6; n += 1) {
			await send(
				"touchMove",
				from.map(([x, y], id) => [x + ((to[id]![0] - x) * n) / 6, y + ((to[id]![1] - y) * n) / 6] as const),
			);
		}
	}
	await send("touchEnd", []);
	await drawn();
}
const KEYS: Readonly<Record<string, number>> = {
	Enter: 13,
	Escape: 27,
	ArrowLeft: 37,
	ArrowUp: 38,
	ArrowRight: 39,
	Delete: 46,
};
async function press(key: string) {
	const event = { key, windowsVirtualKeyCode: KEYS[key]!, ...(key === "Enter" ? { text: "\r" } : {}) };
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	await drawn();
}

type Asked = {
	readonly exclusion_polygons: readonly (readonly Spot[])[];
	readonly manual_sample_points: readonly Spot[];
};
const asked = () => backend.previews.at(-1)!.body as unknown as Asked;
async function until(is: () => boolean) {
	for (let n = 0; n < 400; n += 1) {
		if (is()) return;
		await new Promise((done) => setTimeout(done, 25));
	}
	throw new Error("it didn't come");
}
const areNear = (now: readonly Spot[], wanted: readonly Spot[]) =>
	now.length === wanted.length &&
	now.every((spot, at) => Math.abs(spot[0] - wanted[at]![0]) < 0.006 && Math.abs(spot[1] - wanted[at]![1]) < 0.006);
/** The backend was asked with these lists last. */
const sent = (areas: readonly (readonly Spot[])[], places: readonly Spot[]) =>
	until(() => {
		const { exclusion_polygons: a, manual_sample_points: p } = asked();
		return a.length === areas.length && a.every((area, at) => areNear(area, areas[at]!)) && areNear(p, places);
	}).catch(() => assert.fail(`asked with ${JSON.stringify(asked())}`));
const inDraft = () =>
	page!.server.host.root(async (inner) => {
		const desk = await inner.get(TableDesk, { table: tableId });
		return desk.draft.value.edits;
	}, context);

const TRIANGLE: readonly Spot[] = [
	[0.3, 0.3],
	[0.7, 0.3],
	[0.5, 0.7],
];

describe("drawn with a mouse", { skip: BROWSER_SKIP }, () => {
	it("an area and a point are computed with, go into the draft and with the resume into the run", async () => {
		const browser = await open();
		await choose("area");
		for (const spot of TRIANGLE) await tapAt(spot);
		await says("[data-draw-state]", "Open area with 3 corners");
		assert.equal(await count("[data-draw-layer] [data-area]"), 0);
		const before = backend.previews.length;
		await ask("new Promise((done) => setTimeout(done, 700))");
		assert.equal(backend.previews.length, before, "an open area counts for nothing");
		// A press beside the first corner's middle closes it.
		await tapAt([0.305, 0.305]);
		await shows("[data-draw-layer] [data-area]");
		await gone("[data-open-area]");
		await sent([TRIANGLE], []);
		await choose("place");
		await tapAt([0.1, 0.8]);
		await tapAt([0.5, 0.4]);
		await says("[data-drawn]", "1 exclusion area, 2 own sample points");
		await says("[data-covered]", "1 sample point lies in an exclusion area");
		await pull([0.5, 0.4], [0.9, 0.2]);
		await gone("[data-covered]");
		await sent(
			[TRIANGLE],
			[
				[0.1, 0.8],
				[0.9, 0.2],
			],
		);
		await gone("[data-other-values]");
		await gone("[data-preview-busy]");
		await shot("desktop");
		assert.deepEqual(Object.keys(await inDraft()), []);
		await browser.click("[data-take]");
		await says("[data-preview=bge]", "Taken into the draft");
		const edits = await inDraft();
		assert.ok(areNear((JSON.parse(edits[AREAS]!.json) as Spot[][])[0]!, TRIANGLE));
		assert.equal((JSON.parse(edits[PLACES]!.json) as Spot[]).length, 2);

		await browser.click("[data-to-resume]");
		await shows("[data-resume=ready]");
		for (const path of [AREAS, PLACES]) {
			assert.equal(await ask(`${find(`[data-option='${path}'] input`)}.checked`), true, path);
		}
		await shot("resume");
		await browser.click("[data-resume-go]");
		await browser.click(GO);
		await until(() => backend.resumes.length === 1);
		assert.ok(run.config.includes(`exclusion_polygons: ${edits[AREAS]!.json}`), run.config);
		assert.ok(run.config.includes(`user_sample_points: ${edits[PLACES]!.json}`), run.config);
		clean();
	});

	it("corners are moved and deleted, an area too, and each step is taken back", async () => {
		await open({ language: "de-DE" });
		await choose("area");
		const square: readonly Spot[] = [
			[0.2, 0.2],
			[0.6, 0.2],
			[0.6, 0.6],
			[0.2, 0.6],
		];
		for (const spot of square) await tapAt(spot);
		await act("close");
		await sent([square], []);
		await pull([0.6, 0.6], [0.8, 0.8]);
		const pulled = square.with(2, [0.8, 0.8]);
		await sent([pulled], []);
		await says("[data-draw-state]", "Ecke 3 von 4");
		await shot("corner");
		await act("deleteCorner");
		await sent([pulled.toSpliced(2, 1)], []);
		assert.equal(await ask(`${find("[data-draw=deleteCorner]")}.disabled`), true);
		// Within the area a press chooses it.
		await tapAt([0.3, 0.3]);
		await says("[data-draw-state]", "Fläche 1 von 1 gewählt");
		await act("deleteArea");
		await sent([], []);
		await act("undo");
		await sent([pulled.toSpliced(2, 1)], []);
		await act("undo");
		await act("undo");
		await sent([square], []);
		// Also back into the area as it was open, corner by corner.
		await act("undo");
		await shows("[data-open-area]");
		await sent([], []);
		assert.equal(await count("[data-corner]"), 4);
		await act("undo");
		assert.equal(await count("[data-corner]"), 3);
		clean();
	});

	it("the picture is still moved and zoomed beside what is drawn", async () => {
		await open();
		await choose("place");
		await tapAt([0.3, 0.5]);
		await sent([], [[0.3, 0.5]]);
		const at = await onScreen([0.5, 0.5]);
		await page!.browser.call("Input.dispatchMouseEvent", {
			type: "mouseWheel",
			x: at[0],
			y: at[1],
			deltaX: 0,
			deltaY: -500,
		});
		await drawn();
		const zoomed = await onScreen([0, 0]);
		await pull([0.5, 0.5], [0.55, 0.55]);
		assert.notDeepEqual(await onScreen([0, 0]), zoomed, "dragged beside a point the picture moves");
		assert.equal(await count("[data-place]"), 1, "and no point is set");
		await pull([0.3, 0.5], [0.35, 0.5]);
		await sent([], [[0.35, 0.5]]);
		await choose("look");
		await tapAt([0.5, 0.6]);
		assert.equal(await count("[data-place]"), 1);
		clean();
	});

	it("keys set, choose, move and delete", async () => {
		await open({ colorScheme: "dark" });
		await choose("place");
		await ask(`${find("[data-draw-layer]")}.focus()`);
		await press("Enter");
		await sent([], [[0.5, 0.5]]);
		await press("Enter");
		await says("[data-draw-state]", "Point 1 of 1: x 50 %, y 50 %");
		for (let n = 0; n < 4; n += 1) await press("ArrowRight");
		await press("ArrowUp");
		await sent([], [[0.52, 0.495]]);
		await shot("dark");
		await act("undo");
		await sent([], [[0.5, 0.5]]);
		await ask(`${find("[data-draw-layer]")}.focus()`);
		await press("Enter");
		await press("Delete");
		await sent([], []);
		clean();
	});

	it("what the draft holds is shown and computed with, and what is too long isn't taken", async () => {
		const many = Array.from({ length: 245 }, (_, n) => [Math.round((0.0011 + n * 0.004) * 1e4) / 1e4, 0.0123]);
		run.config = `${CONFIG}    user_sample_points: ${JSON.stringify(many)}\n`;
		await open();
		assert.equal(asked().manual_sample_points.length, 245);
		assert.equal(await count("[data-place]"), 245);
		await choose("place");
		for (let n = 1; n < 9; n += 1) await tapAt([0.1 * n + 0.0123, 0.5123]);
		await shows("[data-full]");
		const held = await count("[data-place]");
		assert.ok(held > 245 && held < 253, String(held));
		await act("undo");
		await gone("[data-full]");
		clean();
	});
});

describe("drawn with fingers on a phone", { skip: BROWSER_SKIP }, () => {
	it("an area is set, a point beside its middle taken hold of, two fingers zoom without setting any", async () => {
		await open({ phone: true, language: "de-DE" });
		const tap = async (spot: Spot, [dx, dy]: Spot = [0, 0]) => {
			const [x, y] = await onScreen(spot);
			await fingers([[x + dx, y + dy]]);
		};
		await choose("area");
		for (const spot of TRIANGLE) await tap(spot);
		// 44 pixels across are a corner's: 20 beside its middle are still on it.
		await tap(TRIANGLE[0]!, [-14, -14]);
		await shows("[data-draw-layer] [data-area]");
		await sent([TRIANGLE], []);
		const [x, y] = await onScreen(TRIANGLE[1]!);
		// Taken beside its middle it doesn't jump there.
		const to = await onScreen([0.9, 0.2]);
		await fingers([[x + 14, y + 14]], [[to[0] + 14, to[1] + 14]]);
		await sent([TRIANGLE.with(1, [0.9, 0.2])], []);

		await choose("place");
		await tap([0.15, 0.85]);
		await sent([TRIANGLE.with(1, [0.9, 0.2])], [[0.15, 0.85]]);
		const size = async () => (await page!.browser.box("[data-draw-layer]")).width;
		const before = await size();
		const [a, b] = [await onScreen([0.4, 0.5]), await onScreen([0.6, 0.5])];
		await fingers(
			[a, b],
			[
				[a[0] - 40, a[1]],
				[b[0] + 40, b[1]],
			],
		);
		assert.ok((await size()) > before * 1.5, "zoomed");
		assert.equal(await count("[data-place]"), 1);
		const low = await ask<number[]>(
			`[...document.querySelectorAll("[data-draw-tool], [data-draw]")].map((e) => e.getBoundingClientRect().height)`,
		);
		assert.ok(
			low.every((height) => height >= 44),
			low.join(),
		);
		assert.equal(await wide(), false);
		await gone("[data-preview-busy]");
		await shot("phone");
		await ask(`${find("[data-draw-tools]")}.scrollIntoView({ block: "start" })`);
		await shot("phone-tools");
		clean();
	});

	it("the picture stays in its place while the tools below it are scrolled", async () => {
		await open({ phone: true });
		const top = () => ask<number>(`${find("[data-viewer]")}.getBoundingClientRect().top`);
		const before = await top();
		await ask(`${find("[data-editor-rest]")}.scrollTop = 500`);
		assert.ok((await ask<number>(`${find("[data-editor-rest]")}.scrollTop`)) > 100);
		assert.equal(await top(), before);
		await shows("[data-editor-rest] [data-histogram]");
		clean();
	});
});

describe("who may only look", { skip: BROWSER_SKIP }, () => {
	it("sees what was drawn, without tools", async () => {
		run.config = `${CONFIG}    exclusion_polygons: ${JSON.stringify([TRIANGLE])}\n`;
		await open({ role: "editor" });
		await shows("[data-draw-layer] [data-area]");
		assert.deepEqual(asked().exclusion_polygons, [TRIANGLE]);
		assert.equal(await count("[data-draw-tools], [data-compute]"), 0);
		await tapAt([0.1, 0.1]);
		assert.equal(await count("[data-place], [data-open-area]"), 0);
		clean();
	});
});

describe("the histogram", { skip: BROWSER_SKIP }, () => {
	it("is of the picture shown, per channel", async () => {
		const browser = await open({ language: "de-DE" });
		await shows("[data-histogram]");
		assert.equal(await count("[data-histogram] path[data-tone]"), 3);
		await says("[data-histogram] h3", "Nachher");
		const median = (channel: string) =>
			ask<number>(`Number(${find(`[data-tones-of=${channel}]`)}.children[2].textContent)`);
		const after = await median("R");
		// The sky of the made-up picture is 0.08 and a little more, its blue 1.3 times as much.
		assert.ok(after >= 20 && after < 50, String(after));
		assert.ok((await median("B")) > after);
		await ask(`${find("[data-view-of=before]")}.click()`);
		await says("[data-histogram] h3", "Vorher");
		await browser.wait(`Number(${find("[data-tones-of=R]")}.children[2].textContent) > ${after + 20}`);
		await ask(`${find("[data-histogram]")}.scrollIntoView({ block: "center" })`);
		await shot("histogram");
		clean();
	});
});
