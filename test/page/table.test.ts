// The table in a real browser on a real Pi, over a made-up backend: the canvas, a tile large, the phone, and that the
// browser itself never calls the backend.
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
	person,
	SHOTS,
	targetPath,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../../contract.ts";
import { FakeBackend, finishedRun, runningRun, USUAL, withStacking } from "../fake-backend.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

let backend: FakeBackend;
let page: OpenedPage | undefined;

beforeEach(async () => {
	backend = await FakeBackend.start(withStacking(finishedRun("night-2", { day: 7 })), finishedRun("night-1"));
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

type Look = { viewport?: Viewport; colorScheme?: "light" | "dark"; role?: "viewer" | "editor" | "admin" | "owner" };

/** Opens a new table as a person who is `role` in the Pi; answers the page's browser and the table's address. */
async function open({ viewport = DESKTOP, colorScheme = "light", role = "editor" }: Look = {}) {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport,
			colorScheme,
			as: async (server, ctx) => {
				if (role === "owner") return owner(server, ctx);
				const { pi } = await thingsStore(server.host, ctx);
				return person(server, { name: "Ann", in: [pi], role }, ctx);
			},
			// The backend's address is read as the plugin's server starts to follow it.
			ownServer: "each case has a backend of its own",
		},
		context,
	);
	page = opened;
	const things = await thingsStore(opened.server.host, context);
	const { pi } = things;
	const table = await things.make({ kind: TableKind.name, name: "Nights", workspace: pi, input: {}, by: BY }, context);
	const path = targetPath([pi], { kind: "thing", workspace: pi, thing: table });
	const { browser } = opened;
	// English, whatever the machine speaks.
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en-GB" });
	await opened.open(path);
	await shows("[data-tile-compile]");
	return {
		browser,
		path,
		settings: targetPath([pi], { kind: "thing", workspace: pi, thing: table }, { kind: "settings" }),
	};
}

const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
const says = (selector: string, text: string) =>
	page!.browser.wait(`(${find(selector)}?.textContent ?? "").includes(${JSON.stringify(text)})`);
const gone = (selector: string) => page!.browser.wait(`${find(selector)} === null`);
/** A key pressed on what has the focus. */
const press = async (key: string, times = 1) => {
	const code = { ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27 }[key] ?? key.charCodeAt(0);
	const text = key === "Enter" ? "\r" : key.length === 1 ? key : undefined;
	for (let n = 0; n < times; n += 1) {
		await page!.browser.call("Input.dispatchKeyEvent", {
			type: "keyDown",
			key,
			windowsVirtualKeyCode: code,
			...(text === undefined ? {} : { text }),
		});
		await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode: code });
	}
};

async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-${name}.png`));
}

/** Nothing the page or the server reported, and no request of the browser to the backend. */
async function clean() {
	const { browser, server } = page!;
	const urls = await browser.evaluate<string[]>("performance.getEntriesByType('resource').map(({ name }) => name)");
	assert.deepEqual(
		urls.filter((url) => url.startsWith(backend.address)),
		[],
	);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
	assert.ok(backend.asked.every((request) => !/\/status(\?|$)/.test(request)));
}

describe("the table on a desktop", { skip: BROWSER_SKIP }, () => {
	it("shows the run's phases, its measures and the runs, joined by wires", async () => {
		const { browser } = await open();
		await browser.wait("document.querySelectorAll('[data-phase]').length === 16");
		await says("[data-tile=statistics]", "2.75 px");
		await says("[data-tile=statistics]", "270 of 300");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-run]').length"), 2);
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-wire]').length"), 2);
		await shot("desktop");
		await browser.click("[data-wire=measures] text");
		await says("[data-told]", "Last passed on: night-2");
		await shot("wire");
		await press("Escape");
		await gone("[data-told]");
		await clean();
	});

	it("keeps where a tile was dragged, moved by keys or folded, over a reload", async () => {
		const { browser } = await open();
		await says("[data-tile=statistics]", "2.75 px");
		const left = (tile: string) => browser.evaluate<number>(`parseFloat(${find(`[data-tile=${tile}]`)}.style.left)`);
		const before = { runs: await left("runs"), monitor: await left("monitor") };
		const { x, y } = await browser.box("[data-tile=runs] [data-head]");
		await browser.drag("[data-tile=runs] [data-head]", x + 20, y + 40);
		const dragged = await left("runs");
		assert.notEqual(dragged, before.runs);
		await browser.evaluate(`${find("[data-tile=monitor] h2 button")}.focus()`);
		await press("ArrowRight", 3);
		await browser.wait(`parseFloat(${find("[data-tile=monitor]")}.style.left) === ${before.monitor + 30}`);
		await browser.click("[data-tile=statistics] [aria-expanded]");
		await browser.wait(`${find("[data-tile=statistics] svg[role=img]")} === null`);
		await browser.reload();
		await browser.wait(`${find("[data-tile=statistics] [aria-expanded=false]")} !== null`);
		assert.equal(await left("runs"), dragged);
		assert.equal(await left("monitor"), before.monitor + 30);
		await clean();
	});

	it("opens a tile large with an address of its own: the picture over the plugin's route, Back to the table", async () => {
		const { browser } = await open();
		await browser.wait("document.querySelectorAll('[data-phase]').length === 16");
		await browser.click("[data-tile=monitor] [aria-label='Open Run monitor large']");
		await shows("[data-large=monitor]");
		await browser.wait(`(${find("[data-large] img")}?.naturalWidth ?? 0) > 0`);
		const src = await browser.evaluate<string>(`${find("[data-large] img")}.src`);
		assert.ok(src.startsWith(`${page!.origin}/x/jeamy.tile-compile/picture/`), src);
		await says("[data-large]", "an invented warning");
		await shot("monitor");
		await browser.reload();
		await shows("[data-large=monitor] [data-phase=STACKING]");
		await browser.back();
		await shows("[data-stage]");
		// Another key than the picture's: nothing, not another file.
		const other = src.replace(/picture\/([^/]+)\/([^/]+)\/[^?]+/, "picture/$1/$2/other");
		assert.ok([401, 403, 404].includes((await fetch(other)).status));
		assert.equal((await fetch(src.split("?")[0]!)).status, 401);
		await clean();
	});

	it("compares two runs, and shows another one, everything from the tiles", async () => {
		const { browser } = await open();
		await browser.wait("document.querySelectorAll('[data-run]').length === 2");
		await browser.click("[data-run=night-1] input");
		await browser.wait(`${find("[data-run=night-1] input")}.checked`);
		await browser.click("[data-run=night-2] input");
		await browser.wait(`${find("[data-run=night-2] input")}.checked`);
		await browser.click("[data-run=night-1] button");
		await says("[data-tile=monitor]", "night-1");
		await browser.click("[data-tile-compile] nav button:nth-of-type(3)");
		await says("[data-comparison]", "15:00 min");
		await says("[data-config-changes]", "registration.star_topk");
		assert.deepEqual(
			await browser.evaluate(
				"[...document.querySelectorAll('[data-config-changes] thead th')].map((th) => th.innerText.split('\\n')[0])",
			),
			["night-1", "night-2"],
		);
		await says("[data-large]", "not measured");
		await shot("statistics");
		await clean();
	});

	it("says that the backend is away, what is shown staying, and goes on by itself", async () => {
		const run = runningRun("night-3");
		backend.runs.unshift(run);
		const { browser } = await open({ colorScheme: "dark" });
		await says("[data-phase=REGISTRATION]", "40 %");
		await backend.down();
		await says("[data-offline]", "Backend can't be reached");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-phase]').length"), 15);
		await shot("offline-dark");
		run.phases[3] = { phase: "REGISTRATION", status: "running", pct: 0.8 };
		await backend.up();
		await browser.click("[data-offline] button");
		await gone("[data-offline]");
		await says("[data-phase=REGISTRATION]", "80 %");
		run.phases[3] = { phase: "REGISTRATION", status: "running", pct: 0.9 };
		backend.tell(run);
		await says("[data-phase=REGISTRATION]", "90 %");
		await clean();
	});

	it("shows the result picture once a backend that was away is back", async () => {
		const { browser } = await open();
		await browser.wait("document.querySelectorAll('[data-phase]').length === 16");
		await says("[data-tile=statistics]", "2.75 px");
		await backend.down();
		await shows("[data-offline]");
		await browser.click("[data-tile=monitor] [aria-label='Open Run monitor large']");
		await shows("[data-large=monitor]");
		// Time for an ask that would fail now.
		await browser.evaluate("new Promise((done) => setTimeout(done, 1500))");
		await backend.up();
		await browser.wait(`(${find("[data-large] img")}?.naturalWidth ?? 0) > 0`);
	});

	it("says 'not there yet' only while something may still come", async () => {
		const failed = runningRun("night-4");
		failed.status = "failed";
		failed.modified = "2031-01-01T00:00:00Z";
		backend.runs.unshift(failed);
		const { browser } = await open();
		await says("[data-tile=statistics]", "not there");
		assert.equal(await browser.evaluate(`/yet/.test(${find("[data-tile=statistics]")}.innerText)`), false);
		await browser.click("[data-tile=monitor] [aria-label='Open Run monitor large']");
		await says("[data-large]", "No result picture.");
		assert.equal(await browser.evaluate(`/yet/.test(${find("[data-large]")}.innerText)`), false);
		backend.runs.unshift({ ...runningRun("night-5"), modified: "2031-01-02T00:00:00Z" });
		await browser.evaluate("history.back()");
		await browser.wait(`${find("[data-tile=monitor]")}?.innerText.includes("night-5")`);
		await says("[data-tile=statistics]", "not there yet");
	});

	it("says why a run failed, on its tile and in its log", async () => {
		const run = runningRun("night-3");
		run.status = "failed";
		run.modified = "2031-01-01T00:00:00Z";
		run.phases[3] = { phase: "REGISTRATION", status: "error", pct: 0.4 };
		run.events.push(
			{ type: "phase_end", phase: 3, phase_name: "REGISTRATION", status: "error", error: "too few invented stars" },
			{ type: "run_end", status: "error", success: false, message: "stopped early" },
		);
		backend.runs.unshift(run);
		const { browser } = await open();
		await says("[data-tile=monitor]", "too few invented stars");
		await browser.click("[data-tile=monitor] [aria-label='Open Run monitor large']");
		await says("[data-large] [data-kind=runEnd]", "stopped early");
		await clean();
	});

	it("says that a run's log could not be read, and reads it when asked again", async () => {
		backend.instead.set("/logs", (_request, response) => response.writeHead(500).end());
		const { browser } = await open();
		await shows("[data-tile=monitor] [data-ask-again]");
		await browser.click("[data-tile=monitor] [aria-label='Open Run monitor large']");
		await shows("[data-large] [data-ask-again]");
		backend.instead.clear();
		await browser.click("[data-large] [data-ask-again]");
		await says("[data-large]", "an invented warning");
		await gone("[data-ask-again]");
		await clean();
	});

	it("names the one file that can't be read, also in the comparison, and reads it when asked again", async () => {
		backend.instead.set("/artifacts/view", (request, response) =>
			request.url!.includes("global_registration") ? response.destroy() : USUAL,
		);
		const { browser } = await open();
		await says("[data-tile=statistics]", "Could not be read: global_registration.json");
		await says("[data-tile=statistics]", "2.75 px");
		for (const run of ["night-1", "night-2"]) await browser.click(`[data-run=${run}] input`);
		await browser.click("[data-tile-compile] nav button:nth-of-type(3)");
		await says("[data-large]", "night-1: Could not be read: global_registration.json");
		backend.instead.clear();
		await browser.click("[data-large] [data-ask-again]");
		await browser.wait(`!${find("[data-large]")}.textContent.includes("Could not be read")`);
		await clean();
	});

	it("says where a stopped run broke off, and turns nothing any more", async () => {
		const run = runningRun("night-3");
		run.status = "cancelled";
		run.modified = "2031-01-01T00:00:00Z";
		backend.runs.unshift(run);
		const { browser } = await open();
		await says("[data-phase=REGISTRATION]", "broken off");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-phases] [role=progressbar]').length"), 0);
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-phases] [data-tone=going]').length"), 0);
		await clean();
	});

	it("gives a Viewer the same to see, and nothing to change", async () => {
		const { browser } = await open({ role: "viewer" });
		await says("[data-tile=statistics]", "2.75 px");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-tile] [aria-expanded]').length"), 0);
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-run] button').length"), 0);
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-run] input:enabled').length"), 0);
		await clean();
	});

	it("shows an Admin the backend's address without a field to change it", async () => {
		const { settings } = await open({ role: "admin" });
		await page!.open(settings);
		await says("main, body", backend.address);
		await gone("[data-tile-compile-address]");
	});

	it("says that the default address is unusable", async () => {
		process.env.TILE_COMPILE_ADDRESS = "not an address";
		await open();
		await says("[data-offline]", "TILE_COMPILE_ADDRESS");
		assert.deepEqual(backend.asked, []);
	});

	it("lets the owner set the backend's address in the Settings", async () => {
		const other = await FakeBackend.start(finishedRun("elsewhere"));
		try {
			const { browser, settings, path } = await open({ role: "owner" });
			await page!.open(settings);
			await shows("[data-tile-compile-address]");
			await browser.evaluate(`${find("[data-tile-compile-address]")}.select()`);
			await browser.call("Input.insertText", { text: other.address });
			await press("Enter");
			await browser.wait(`${find("form:has([data-tile-compile-address]) button[type=submit]")}.disabled`);
			await page!.open(path);
			await says("[data-tile=monitor]", "elsewhere");
			await page!.open(settings);
			await shows("[data-tile-compile-default]");
			await browser.click("[data-tile-compile-default]");
			await browser.wait(`${find("[data-tile-compile-address]")}.value === ${JSON.stringify(backend.address)}`);
		} finally {
			await other.down();
		}
	});
});

describe("the table on a phone", { skip: BROWSER_SKIP }, () => {
	it("draws a tile without content as valid HTML: no paragraph in a button", async () => {
		backend.runs = [];
		const { browser } = await open({ viewport: PHONE });
		await says("[data-tile-compile]", "no runs yet");
		assert.equal(await browser.evaluate("document.querySelectorAll('button p, span p').length"), 0);
		await clean();
	});

	it("lists the tiles one below the other, each opening over the whole width", async () => {
		const { browser } = await open({ viewport: PHONE });
		await says("[data-tile-compile]", "2.75 px");
		await gone("[data-stage]");
		await shot("phone");
		for (const n of [1, 2, 3]) {
			await browser.click(`[data-tile-compile] button:nth-of-type(${n}):has(b)`);
			await shows("[data-large]");
			await shot(`phone-${n}`);
			const wide = await browser.evaluate<boolean>(
				`(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
			);
			assert.equal(wide, false, `tile ${n} scrolls sideways`);
			await browser.back();
			await gone("[data-large]");
		}
		await clean();
	});
});
