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
import { FakeBackend, finishedRun, scanResult } from "../fake-backend.ts";
import { CONFIG } from "../fake-config.ts";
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
	// The canvas shows its tiles once they are in order: before that none takes the focus.
	await page!.browser.wait(`${find("[data-stage]")} === null || ${find("[data-measured]")} !== null`);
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
const boxOfStage = () =>
	page!.browser.evaluate<Box>(
		"(() => { const { left, top, right, bottom } = document.querySelector('[data-stage]').getBoundingClientRect(); return { name: '', left, top, right, bottom }; })()",
	);
const overlaps = (all: readonly Box[]) =>
	all.flatMap((a, n) =>
		all
			.slice(n + 1)
			.filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
			.map((b) => `${a.name} ${b.name}`),
	);

describe("the table", { skip: BROWSER_SKIP }, () => {
	it("opens with all tiles in order and in sight, and goes to what keys reach", async () => {
		const browser = await open({ language: "de-DE" });
		await still("[data-tile=editor]");
		const width = (name: string) =>
			browser.evaluate<number>(`${find(`[data-tile=${name}]`)}.getBoundingClientRect().width`);
		const all = await boxes();
		assert.deepEqual(overlaps(all), []);
		const stage = await boxOfStage();
		assert.ok(all.every((box) => box.left >= stage.left && box.right <= stage.right && box.bottom <= stage.bottom));
		const fitted = await width("monitor");
		await shot("opened");
		await browser.evaluate("document.querySelector('[data-show-all]').previousElementSibling.click()");
		for (let n = 0; n < 4; n += 1)
			await browser.evaluate("document.querySelector('[data-show-all]').nextElementSibling.click()");
		// What is reached by keys comes into sight.
		await browser.evaluate(`${find("[data-tile=lights] input")}.focus()`);
		await browser.wait(
			`(() => { const { left, right } = ${find("[data-tile=lights] input")}.getBoundingClientRect(); return left >= ${stage.left} && right <= ${stage.right}; })()`,
		);
		await browser.evaluate(
			"[...document.querySelectorAll('button')].find((one) => one.textContent === 'Alles zeigen').click()",
		);
		await browser.wait(`${find("[data-tile=monitor]")}.getBoundingClientRect().width < ${fitted + 1}`);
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
		const stage = await boxOfStage();
		assert.ok(all.every((box) => box.left >= stage.left && box.right <= stage.right && box.bottom <= stage.bottom));
		await shot("tidy");
	});

	it("keeps the lights above the calibration with five filters, before and after tidying", async () => {
		backend.config = CONFIG.replace("color_mode: OSC", "color_mode: MONO").replace(
			"use_dark: false",
			"use_flat: true",
		);
		const browser = await open({ viewport: { ...DESKTOP, width: 1900, height: 1000 }, language: "de-DE" });
		await browser.click("[data-tile=lights] [data-edit-filters]");
		for (const [at, name] of ["L", "R", "G", "B", "Ha"].entries()) {
			await browser.click("[data-large=lights] [data-add-filter]");
			const field = (n: number) =>
				`document.querySelectorAll("[data-large=lights] [data-filter]")[${at}].querySelectorAll("input")[${n}]`;
			await browser.wait(`document.querySelectorAll("[data-large=lights] [data-filter]").length === ${at + 1}`);
			for (const [n, text] of [name, `${name}_*`].entries()) {
				await browser.evaluate(`(() => { ${field(n)}.focus(); ${field(n)}.select(); })()`);
				await browser.call("Input.insertText", { text });
				await browser.evaluate(`${field(n)}.blur()`);
			}
			await shows(`[data-large=lights] [data-filter=${name}]`);
		}
		await browser.click("[data-tile-compile] [data-view=table]");
		await shows("[data-tile=lights] [data-filter-line=Ha]");
		await browser.wait(`${find("[data-filter-line=Ha]")}.textContent.includes("keine eigenen Flats")`);
		const input = find("[data-tile=lights] [data-field=input]");
		await browser.evaluate(`(() => { ${input}.focus(); ${input}.select(); })()`);
		await browser.call("Input.insertText", { text: "/made-up/lights" });
		await browser.evaluate(`${input}.blur()`);
		await browser.wait(`${find("[data-scan]")}?.disabled === false`);
		await browser.click("[data-scan]");
		await browser.wait(`${find("[data-tile=lights] output")} !== null`);
		const result = {
			...scanResult("/made-up/lights"),
			warnings: ["An invented warning", "Another one", "A third one"],
		};
		backend.jobs.set("job_1", { type: "scan", state: "ok", data: { result } });
		await shows("[data-tile=lights] [data-scan-result]");
		assert.ok(
			await browser.evaluate(
				`(() => { const e = ${find("[data-filter-line=Ha]")}.parentElement; return e.scrollHeight <= e.clientHeight + 1; })()`,
			),
			"five filters are in sight without scrolling",
		);
		const press = (words: string) =>
			browser.evaluate(
				`[...document.querySelectorAll('button')].find((one) => one.textContent === '${words}').click()`,
			);
		await press("Alles zeigen");
		await still("[data-tile=editor]");
		await still("[data-tile=calibration]");
		await shot("five-filters");
		assert.deepEqual(overlaps(await boxes()), []);
		await press("Aufräumen");
		await still("[data-tile=editor]");
		await still("[data-tile=calibration]");
		await shot("five-filters-tidy");
		assert.deepEqual(overlaps(await boxes()), []);
	});

	it("keeps the bar in one line, and the open view's name in sight", async () => {
		const browser = await open({ viewport: { ...DESKTOP, width: 800, height: 700 }, language: "de-DE" });
		await still("[data-view=editor]");
		await browser.evaluate(`${find("[data-view=editor]")}.click()`);
		await shows("[data-large=editor]");
		// The line glides there.
		await still("[data-view=editor]");
		const seen = await browser.evaluate<{ wide: boolean; seen: boolean; high: number }>(
			`(() => { const nav = ${find("nav[class*=bar]")}; const views = nav.firstElementChild.getBoundingClientRect(); const open = ${find("[data-view=editor]")}.getBoundingClientRect(); return { wide: document.documentElement.scrollWidth > innerWidth, seen: open.left >= views.left - 1 && open.right <= views.right + 1, high: nav.getBoundingClientRect().height }; })()`,
		);
		assert.deepEqual([seen.wide, seen.seen, seen.high < 60], [false, true, true], JSON.stringify(seen));
		await shot("bar");
	});
});
