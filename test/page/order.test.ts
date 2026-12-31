// The table as a whole in a real browser: its tiles in order along the work, and the bar of the views in a narrow window.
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
	person,
	SHOTS,
	targetPath,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../../contract.ts";
import { FakeBackend, finishedRun } from "../fake-backend.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const USUAL: Viewport = { ...DESKTOP, width: 1280, height: 800 };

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

type Look = { viewport?: Viewport; colorScheme?: "light" | "dark"; role?: "editor" | "admin"; language?: string };
async function open({ viewport = USUAL, colorScheme = "light", role = "admin", language = "en-GB" }: Look = {}) {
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
	return browser;
}
const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
/** Waits until what `selector` matches has stood in one place for ten frames. */
const still = (selector: string) =>
	page!.browser.evaluate(
		`new Promise((done) => { let last = ""; let same = 0; const look = () => { const r = ${find(selector)}?.getBoundingClientRect(); const now = r === undefined ? "" : [r.left, r.top, r.width].join(); same = now !== "" && now === last ? same + 1 : 0; last = now; if (same >= 10) done(true); else requestAnimationFrame(look); }; look(); })`,
	);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-table-${name}.png`));
}
type Box = { name: string; left: number; top: number; right: number; bottom: number };
const boxes = () =>
	page!.browser.evaluate<Box[]>(
		"[...document.querySelectorAll('[data-stage] [data-tile]')].map((e) => { const { left, top, right, bottom } = e.getBoundingClientRect(); return { name: e.dataset.tile, left, top, right, bottom }; })",
	);
const overlaps = (all: readonly Box[]) =>
	all.flatMap((a, n) =>
		all
			.slice(n + 1)
			.filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
			.map((b) => `${a.name} ${b.name}`),
	);

describe("the table", { skip: BROWSER_SKIP }, () => {
	it("opens with the parameters and the run to be read, and shows all on a press", async () => {
		const browser = await open({ language: "de-DE" });
		await still("[data-tile=editor]");
		const width = (name: string) =>
			browser.evaluate<number>(`${find(`[data-tile=${name}]`)}.getBoundingClientRect().width`);
		assert.ok(Math.abs((await width("monitor")) - 390 * 0.7) < 2);
		await shot("opened");
		// What is reached by keys comes into sight.
		await browser.evaluate(`${find("[data-tile=lights] input")}.focus()`);
		await browser.wait(`${find("[data-tile=lights] input")}.getBoundingClientRect().left > 300`);
		await browser.evaluate(
			"[...document.querySelectorAll('button')].find((one) => one.textContent === 'Alles zeigen').click()",
		);
		await browser.wait(`${find("[data-tile=monitor]")}.getBoundingClientRect().width < 200`);
	});

	it("is tidied along the work, no tile over another and all in sight", async () => {
		const browser = await open({ language: "de-DE" });
		await shows("[data-tile=statistics] [data-hint], [data-tile=statistics] button");
		await still("[data-tile=editor]");
		const { server } = page!;
		assert.deepEqual(server.errors, []);
		await browser.click("[data-tile=calibration] [aria-expanded]");
		await browser.evaluate(
			"[...document.querySelectorAll('button')].find((one) => one.textContent === 'Aufräumen').click()",
		);
		await still("[data-tile=editor]");
		await still("[data-tile=calibration]");
		const all = await boxes();
		assert.deepEqual(overlaps(all), []);
		const at = Object.fromEntries(all.map((box) => [box.name, box]));
		const [lights, parameters, monitor, statistics, editor] = [
			"lights",
			"parameters",
			"monitor",
			"statistics",
			"editor",
		];
		const course = [lights, parameters, monitor, statistics, editor].map((name) => at[name!]!.left);
		assert.deepEqual(
			course,
			[...course].sort((a, b) => a - b),
		);
		const stage = await browser.evaluate<Box>(
			"(() => { const { left, top, right, bottom } = document.querySelector('[data-stage]').getBoundingClientRect(); return { name: '', left, top, right, bottom }; })()",
		);
		assert.ok(all.every((box) => box.left >= stage.left && box.right <= stage.right && box.bottom <= stage.bottom));
		await shot("tidy");
	});

	it("keeps the bar in one line, and the open view's name in sight", async () => {
		const browser = await open({ viewport: { ...DESKTOP, width: 800, height: 700 }, language: "de-DE" });
		await still("[data-view=editor]");
		await browser.evaluate(`${find("[data-view=editor]")}.click()`);
		await shows("[data-large=editor]");
		const seen = await browser.evaluate<{ wide: boolean; seen: boolean; high: number }>(
			`(() => { const nav = ${find("nav[class*=bar]")}; const views = nav.firstElementChild.getBoundingClientRect(); const open = ${find("[data-view=editor]")}.getBoundingClientRect(); return { wide: document.documentElement.scrollWidth > innerWidth, seen: open.left >= views.left - 1 && open.right <= views.right + 1, high: nav.getBoundingClientRect().height }; })()`,
		);
		assert.deepEqual([seen.wide, seen.seen, seen.high < 60], [false, true, true], JSON.stringify(seen));
		await shot("bar");
	});
});
