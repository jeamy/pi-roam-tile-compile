// The table in a real browser on a real Pi, over a made-up backend: the canvas, a tile large, the phone, and that the
// browser itself never calls the backend.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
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
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type TableId, TableKind } from "../../contract.ts";
import { FakeBackend, finishedRun, runningRun, scanResult, USUAL, withStacking } from "../fake-backend.ts";
import { CONFIG, SCHEMA } from "../fake-config.ts";
import { CLOUDS } from "../fake-frames.ts";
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
	// The canvas fits its tiles anew as their contents come, which moves a button between the look for it and the press.
	const click = browser.click.bind(browser);
	browser.click = async (selector) => {
		await still(selector);
		await click(selector);
	};
	// English, whatever the machine speaks.
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en-GB" });
	await opened.open(path);
	await shows("[data-tile-compile]");
	await browser.evaluate('document.querySelector("[data-show-all]")?.click()');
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
/** Waits until what `selector` matches has stood in one place for ten frames. */
const still = (selector: string) =>
	page!.browser.evaluate(
		`new Promise((done) => { let last = ""; let same = 0; const look = () => { const r = ${find(selector)}?.getBoundingClientRect(); const now = r === undefined ? "" : [r.left, r.top, r.width].join(); same = now !== "" && now === last ? same + 1 : 0; last = now; if (same >= 10) done(true); else requestAnimationFrame(look); }; look(); })`,
	);
const gone = (selector: string) => page!.browser.wait(`${find(selector)} === null`);
/** A key pressed on what has the focus. */
const press = async (key: string, times = 1) => {
	const code =
		{ ArrowLeft: 37, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, Enter: 13, Escape: 27 }[key] ??
		key.charCodeAt(0);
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
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-wire]').length"), 14);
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
		await shows("[data-measured]");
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
		await browser.wait(`${find("[data-tile=statistics] dl")} === null`);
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
		await says("[data-large] [data-protocol-link]", "0 errors, 1 warning");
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

	for (const [size, viewport] of [
		["a usual", DESKTOP],
		["a wide, low", { ...DESKTOP, width: 2560, height: 1000 }],
	] as const) {
		it(`keeps a run's box where it is while the other tiles fill, in ${size} window`, async () => {
			// The config, the log and the measurements come last, once the box was seen.
			let release = () => {};
			const held = new Promise<void>((done) => {
				release = done;
			});
			backend.hold = (path) => (/config|artifacts|logs|jobs|ui-events/.test(path) ? held : undefined);
			const { browser } = await open({ viewport });
			const place = () =>
				browser.evaluate<number[]>(
					`(({ x, y, width }) => [x, y, width])(${find("[data-run=night-1] input")}.getBoundingClientRect())`,
				);
			await browser.wait("document.querySelectorAll('[data-run]').length === 2");
			const before = await place();
			assert.equal(await browser.evaluate(`${find("[data-tile=parameters] [data-param]")} === null`), true);
			release();
			await says("[data-tile=parameters]", "Search 29 parameters");
			await says("[data-tile=monitor]", "differ from this run");
			await says("[data-tile=statistics]", "Open the evaluation");
			await shows("[data-tile=protocol] [data-count]");
			assert.deepEqual(await place(), before);
		});
	}

	it("compares two runs, and shows another one, everything from the tiles", async () => {
		const { browser } = await open();
		await browser.wait("document.querySelectorAll('[data-run]').length === 2");
		await browser.click("[data-run=night-1] input");
		await browser.wait(`${find("[data-run=night-1] input")}.checked`);
		await browser.click("[data-run=night-2] input");
		await browser.wait(`${find("[data-run=night-2] input")}.checked`);
		await browser.click("[data-run=night-1] button");
		await says("[data-tile=monitor]", "night-1");
		await browser.click("[data-tile-compile] [data-view=statistics]");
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
		// Both pictures over each other, asked for on a press alone.
		const asked = () => backend.asked.filter((request) => request.includes("image-preview")).length;
		const before = asked();
		assert.equal(await browser.evaluate("document.querySelector('[data-split-line]')"), null);
		await browser.click("[data-compare-pictures]");
		await shows("[data-compared-pictures] [data-split-line]");
		await says("[data-compared-pictures] [data-side=left]", "night-1");
		await says("[data-compared-pictures] [data-side=right]", "night-2");
		assert.ok(asked() - before <= 2);
		await shot("compared");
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

	it("says 'not available yet' only while something may still come", async () => {
		const failed = runningRun("night-4");
		failed.status = "failed";
		failed.modified = "2031-01-01T00:00:00Z";
		backend.runs.unshift(failed);
		const { browser } = await open();
		await says("[data-tile=statistics]", "not available");
		assert.equal(await browser.evaluate(`/yet/.test(${find("[data-tile=statistics]")}.innerText)`), false);
		await browser.click("[data-tile=monitor] [aria-label='Open Run monitor large']");
		await says("[data-large]", "No result picture.");
		assert.equal(await browser.evaluate(`/yet/.test(${find("[data-large]")}.innerText)`), false);
		backend.runs.unshift({ ...runningRun("night-5"), modified: "2031-01-02T00:00:00Z" });
		await browser.evaluate("history.back()");
		await browser.wait(`${find("[data-tile=monitor]")}?.innerText.includes("night-5")`);
		await says("[data-tile=statistics]", "not available yet");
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
		const line = "phase REGISTRATION, 40 %, stopped early (log, run_end)";
		for (const tile of ["monitor", "protocol"]) await says(`[data-tile=${tile}] [data-ending=failed]`, line);
		await says("[data-run=night-3] [data-ending=failed]", "Failed");
		assert.ok((await browser.evaluate<string>(`${find("[data-run=night-3] button")}.ariaLabel`)).includes(line));
		await browser.click("[data-tile=protocol] [data-count=errors]");
		await says("[data-large=protocol] [data-protocol-list]", "too few invented stars");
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
		await says("[data-large] [data-protocol-link]", "0 errors, 1 warning");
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
		await browser.click("[data-tile-compile] [data-view=statistics]");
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
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-head] [aria-expanded]').length"), 0);
		await browser.wait("document.querySelectorAll('[data-tile] [data-field]').length > 10");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-tile] [data-field]:enabled').length"), 0);
		assert.equal(
			await browser.evaluate("document.querySelectorAll('[data-choose], [data-scan], [data-undo]').length"),
			0,
		);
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

describe("the evaluation of a run", { skip: BROWSER_SKIP }, () => {
	const text = (selector: string) => page!.browser.evaluate<string>(`${find(selector)}.innerText`);
	const openPart = async (part: string) => {
		await shows(`[data-part=${part}]`);
		await page!.browser.click(`[data-part=${part}]`);
		await shows(`[data-shows=${part}]:not([hidden]) section`);
	};
	const large = async () => {
		await shows("[data-tile=statistics] [aria-label='Open Statistics large']");
		await page!.browser.click("[data-tile=statistics] [aria-label='Open Statistics large']");
		await shows("[data-large=statistics]");
	};
	const sideways = () =>
		page!.browser.evaluate<boolean>(
			`(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
		);
	/** The backend's parameters with those whose defaults are limits: the schema says otherwise, the defaults count. */
	const withLimits = () => {
		const { properties } = SCHEMA;
		const pcc = {
			properties: {
				...properties.pcc.properties,
				min_stars: { type: "integer", default: 1 },
				max_residual_rms: { type: "number", default: 9 },
			},
		};
		backend.schema = { properties: { ...properties, pcc } };
		backend.instead.set("/api/config/defaults", (_request, response) =>
			response.end(JSON.stringify({ config: { pcc: { min_stars: 25, max_residual_rms: 0.35 } } })),
		);
	};
	const clouds = () => [finishedRun("night-2", { day: 7, night: CLOUDS }), finishedRun("night-1")];

	it("is there by itself once the run ended: hint and figures on the tile, the summary large", async () => {
		const run = runningRun("night-3");
		run.modified = "2030-01-08T00:00:00Z";
		backend.runs.unshift(run);
		withLimits();
		const { browser } = await open();
		await says("[data-tile=statistics]", "Run running");
		assert.equal((await text("[data-tile=statistics]")).includes("Evaluation available"), false);
		const ended = finishedRun("night-3", { day: 9, night: CLOUDS });
		Object.assign(run, ended);
		backend.tell(run);
		await says("[data-tile=statistics]", "Evaluation available");
		await says("[data-tile=statistics]", "32 of 40");
		await says("[data-tile=statistics]", "2 of 5 to check");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-large], [role=dialog]').length"), 0);
		await shot("evaluation-tile");
		await large();
		await says("[data-key-figures]", "2.75 px");
		await says("[data-key-figures]", "270 of 300");
		await says("[data-rule=sameInput]", "Comparison run: night-2.");
		await says("[data-check=lost]", "Frames left out: 8 of 40, range 21 to 30");
		await says(
			"[data-check=lost]",
			"8 with a predicted position the stars don't confirm: residual not measurable for 7, above the limit of 0.7 proxy pixels for 1.",
		);
		await says("[data-check=lost]", "limit at most 10 % (set by the plugin)");
		await says("[data-check=candidate]", "threshold for Multiband: at most 0.95 (the run's config)");
		await says("[data-check=candidate]", "Source: forward_drizzle.json, effective_config.json");
		await says("[data-check=lost]", "Median left out / used: FWHM 9 px / 4.1 px, background 7 / 2.");
		await says(
			"[data-check=lost]",
			"0.7 proxy pixels (registration.model_prediction_max_residual_px, the run's config)",
		);
		await says("[data-check=pcc]", "limit at least 25 (default of pcc.min_stars). In the run's config: 3.");
		await says("[data-check=pcc]", "limit at most 0.35 (default of pcc.max_residual_rms).");
		await says("[data-check=pcc]", "The run's config breaks PCC off above 0.9.");
		await says(
			"[data-check=pcc]",
			"Of them in the residual after the sigma clip: 12. Comparison run: stars in the fit 20, residual 0.05.",
		);
		await says("[data-check=blurred]", "Used frames with an FWHM above 6.15 px: 0");
		await says("[data-check=candidate]", "follows the threshold");
		assert.equal(await browser.evaluate(`${find("[data-check=pcc]")}.dataset.level`), "check");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-check]').length"), 5);
		await browser.wait(`(${find("[data-large] img")}?.naturalWidth ?? 0) > 0`);
		await shot("evaluation-summary");
		await clean();
	});

	it("shows any frame by keys, by its number and by the pointer, the same in all curves", async () => {
		backend.runs = clouds();
		const { browser } = await open();
		await large();
		await browser.evaluate(`${find("[data-part=summary]")}.focus()`);
		await press("ArrowRight");
		await press("Enter");
		await shows("[data-timeline]");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-curve]').length"), 5);
		const at = () => browser.evaluate<string>(`${find("[data-timeline]")}.value`);
		assert.equal(await at(), "21", "it begins at the first frame left out");
		await says(
			"[data-readout]",
			"Not used: position predicted, not confirmed by the stars (residual not measurable); rejected by the registration before: CC below the limit",
		);
		assert.equal(await text("[data-value=fwhm]"), "9 px");
		await browser.evaluate(`${find("[data-timeline]")}.focus()`);
		await press("ArrowRight", 4);
		assert.equal(await at(), "25");
		await says("[data-readout]", "used, position predicted; rejected by the registration before: CC below the limit");
		await press("Home");
		assert.equal(await at(), "1");
		await press("ArrowLeft");
		assert.equal(await at(), "1");
		await press("End");
		assert.equal(await at(), "40");
		await browser.evaluate(`(() => { const e = ${find("[data-frame-number]")}; e.focus(); e.select(); })()`);
		await browser.call("Input.insertText", { text: "22" });
		await press("Enter");
		await says("[data-readout]", "no link to the neighbouring frames");
		const box = await browser.evaluate<{ left: number; top: number; width: number }>(
			`(() => { const { left, top, width } = ${find("[data-timeline]")}.getBoundingClientRect(); return { left, top, width }; })()`,
		);
		const x = box.left + (box.width * 9.5) / 40;
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: box.top + 60 });
		await browser.wait(`${find("[data-timeline]")}.value === "10"`);
		await shot("evaluation-frames");
		await clean();
	});

	it("shows each phase with its time and result, an unknown one too, and why frames were lost", async () => {
		backend.runs = [withStacking(clouds()[0]!)];
		const { browser } = await open({ colorScheme: "dark" });
		await large();
		await says("[data-rule]", "No comparison run: no earlier completed run");
		await shot("evaluation-summary-dark");
		await openPart("phases");
		await browser.wait("document.querySelectorAll('[data-pipeline]').length === 16");
		await says(
			"[data-pipeline=PCC]",
			"20 stars in the PCC fit, of them in the residual after the sigma clip: 12, residual (RMS)",
		);
		await says("[data-pipeline=PCC]", "1:00 min");
		await says("[data-pipeline=REGISTRATION]", "reference frame 21");
		await says("[data-pipeline=REGISTRATION]", "8 frames left out");
		await says("[data-pipeline=STACKING]", "no figures in the log");
		await says(
			"[data-reasons]",
			"rejected these of them before: 1 CC below the limit, 1 no link to the neighbouring frames.",
		);
		await says("[data-shows=phases]", "1 of the used frames have a predicted position.");
		await shot("evaluation-phases-dark");
		await openPart("frames");
		await shows("[data-curve=weight]");
		await shot("evaluation-frames-dark");
		await clean();
	});

	it("never calls a run that broke off evaluated, and shows what it left", async () => {
		const run = runningRun("night-3");
		run.status = "cancelled";
		run.modified = "2031-01-01T00:00:00Z";
		run.files = {
			"artifacts/global_metrics.json": finishedRun("x", { night: CLOUDS }).files["artifacts/global_metrics.json"],
		};
		backend.runs.unshift(run);
		// The status alone doesn't prove a stop.
		backend.uiEvents.push({ event: "run.stop", ts: run.modified, run_id: run.id, payload: { run_dir: run.dir } });
		const { browser } = await open();
		await says("[data-tile=statistics]", "Run stopped");
		await large();
		await says("[data-check=phases][data-level=ok]", "Phases with an error: 0 of 15");
		await says("[data-check=phases]", "Broken off by the stop: REGISTRATION.");
		await says("[data-key-figures]", "3:00 min (3 of 4 phases begun)");
		await says("[data-check=lost]", "not applicable");
		assert.equal((await text("[data-large]")).includes("Evaluation available"), false);
		await openPart("frames");
		await says("[data-readout]", "used or left out: not known yet");
		await says("[data-curve=fwhm]", "");
		assert.equal(
			await browser.evaluate("document.querySelectorAll('[data-curve]').length"),
			3,
			"neither CC nor weight was written",
		);
		await clean();
	});

	it("marks no frame when all were used, and draws 5000 with each still readable", async () => {
		const night = { frames: 5000, fwhm: (at: number) => (at === 3210 ? 5.5 : 4 + (at % 7) / 100) };
		backend.runs = [finishedRun("night-1", { night })];
		const { browser } = await open();
		await large();
		await says("[data-check=lost]", "Frames left out: 0 of 5000");
		// This backend has no such parameters: the values show, without a verdict.
		await says("[data-check=pcc]", "limit not available");
		await says("[data-check=pcc]", "Stars in the PCC fit: 20");
		await openPart("frames");
		await shows("[data-timeline]");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-curve] rect').length"), 0);
		await browser.evaluate(`(() => { const e = ${find("[data-frame-number]")}; e.focus(); e.select(); })()`);
		await browser.call("Input.insertText", { text: "3211" });
		await press("Enter");
		await browser.wait(`${find("[data-value=fwhm]")}.innerText === "5.5 px"`);
		await clean();
	});

	it("marks a frame whose FWHM is at the ceiling of the measurement, and says so of a whole run", async () => {
		const night = { ...CLOUDS, fwhm: (at: number) => (at >= 20 && at < 30 ? 13.9 : 4) };
		backend.runs = [
			finishedRun("night-2", { day: 7, night }),
			finishedRun("night-1", { night: { frames: 9, fwhm: () => 14.2 } }),
		];
		const { browser } = await open();
		await large();
		await says("[data-check=lost]", "FWHM 13.9 px (at the ceiling) / 4 px");
		await openPart("frames");
		await shows("[data-curve=fwhm] [data-ceiling]");
		await says("[data-shows=frames]", "Dashed: from 13.5 px on at the ceiling of the FWHM measurement (14.3 px)");
		await says("[data-readout]", "FWHM at the ceiling, no star profile measurable");
		await browser.evaluate(`${find("[data-timeline]")}.focus()`);
		await press("Home");
		assert.equal((await text("[data-readout]")).includes("ceiling"), false);
		await browser.click("[data-large] > header button:not([data-ai-side-toggle])");
		await browser.click("[data-run=night-1] button");
		await says("[data-tile=monitor]", "night-1");
		await large();
		await says("[data-check=fwhm]", "FWHM measurement: median at the ceiling");
		await says("[data-check=blurred]", "Not applicable: the median of the used frames is at the ceiling");
		await clean();
	});

	it("fits a phone in all three parts, and takes a finger on the curves", async () => {
		backend.runs = clouds();
		const { browser } = await open({ viewport: PHONE });
		await says("[data-tile-compile]", "Evaluation available");
		await browser.evaluate(
			`[...document.querySelectorAll("[data-tile-compile] button")].find((b) => b.innerText.startsWith("Statistics")).click()`,
		);
		await shows("[data-check=lost]");
		assert.equal(await sideways(), false);
		await shot("evaluation-phone-summary");
		assert.equal(
			await browser.evaluate(
				`(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)(${find("[data-key-figures]")}.parentElement)`,
			),
			false,
			"both runs' figures are seen at once",
		);
		await openPart("phases");
		assert.equal(await sideways(), false);
		await shot("evaluation-phone-phases");
		await openPart("frames");
		await shows("[data-timeline]");
		assert.equal(await sideways(), false);
		await browser.evaluate(`${find("[data-timeline]")}.scrollIntoView({ block: "center" })`);
		const { left, top, width } = await browser.evaluate<{ left: number; top: number; width: number }>(
			`(() => { const { left, top, width } = ${find("[data-timeline]")}.getBoundingClientRect(); return { left, top, width }; })()`,
		);
		const touch = (type: string, share?: number) =>
			browser.call("Input.dispatchTouchEvent", {
				type,
				touchPoints: share === undefined ? [] : [{ x: left + width * share, y: Math.max(top, 0) + 150 }],
			});
		await touch("touchStart", 0.1);
		await touch("touchMove", 0.4);
		await touch("touchMove", 0.7);
		await touch("touchEnd");
		await browser.wait(`${find("[data-timeline]")}.value === "29"`);
		assert.equal(
			await browser.evaluate(
				"[...document.querySelectorAll('[role=dialog]')].some((e) => e.checkVisibility({ visibilityProperty: true }))",
			),
			false,
			"the finger opened no drawer of the page",
		);
		await browser.evaluate("new Promise((done) => setTimeout(done, 500))");
		await shot("evaluation-phone-frames");
		await clean();
	});

	it("shows the comparison of two ticked runs at once when it was asked for", async () => {
		const { browser } = await open();
		await browser.wait("document.querySelectorAll('[data-run]').length === 2");
		for (const run of ["night-1", "night-2"]) {
			await browser.click(`[data-run=${run}] input`);
			await browser.wait(`${find(`[data-run=${run}] input`)}.checked`);
		}
		await browser.evaluate(
			`[...document.querySelectorAll("[data-tile=runs] button")].find((b) => b.innerText === "Compare the chosen ones").click()`,
		);
		await says("[data-config-changes]", "registration.star_topk");
		await browser.wait(
			`(({ top }) => top >= 0 && top < innerHeight)(${find("[data-comparison]")}.getBoundingClientRect())`,
		);
		await says("[data-rule=chosen]", "Rule: the last run ticked");
		await clean();
	});

	it("opens a report the backend once made on a page that can do nothing as the Pi's", async () => {
		const run = finishedRun("night-2", { day: 7 });
		run.files["artifacts/report.html"] =
			"<!doctype html><title>r</title><script>document.title = String(self.origin)</script>";
		backend.runs = [run];
		const { browser } = await open();
		await large();
		await shows("[data-report]");
		await browser.evaluate(
			"(() => { window.wentTo = undefined; window.open = () => ({ opener: window, close() {}, location: { replace: (url) => { window.wentTo = url; } } }); })()",
		);
		await browser.click("[data-report]");
		await browser.wait("window.wentTo !== undefined");
		const url = await browser.evaluate<string>("window.wentTo");
		assert.ok(url.startsWith(`${page!.origin}/x/jeamy.tile-compile/report/`), url);
		const answer = await fetch(url);
		assert.equal(answer.status, 200);
		const policy = answer.headers.get("content-security-policy") ?? "";
		assert.match(policy, /(^|; )sandbox(;|$)/, "nothing is allowed in it, no script either");
		assert.match(policy, /default-src 'none'/);
		assert.ok(!/allow-|script-src/.test(policy));
		assert.equal((await fetch(url.split("?")[0]!)).status, 401);
	});
});

describe("the desk", { skip: BROWSER_SKIP }, () => {
	const field = (path: string) => `[data-tile-compile] [data-field="${path}"]`;
	/** Types `text` into a field in the place of what is there, and takes it with Enter. */
	const fill = async (selector: string, text: string) => {
		await shows(selector);
		// The canvas shows its tiles once they are in order: before that none takes the focus.
		await page!.browser.wait(`${find("[data-stage]")} === null || ${find("[data-measured]")} !== null`);
		await page!.browser.evaluate(`(() => { const e = ${find(selector)}; e.focus(); e.select(); })()`);
		await page!.browser.call("Input.insertText", { text });
		await press("Enter");
	};
	const pick = (selector: string, value: string) =>
		page!.browser.evaluate(
			`(() => { const e = ${find(selector)}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event("change", { bubbles: true })); })()`,
		);
	const count = (selector: string) =>
		page!.browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

	const large = async (tile: string) => {
		await shows(`[data-tile=${tile.toLowerCase()}]`);
		await page!.browser.evaluate(
			`[...document.querySelectorAll("[data-tile-compile] nav button")].find((b) => b.textContent === ${JSON.stringify(tile)}).click()`,
		);
	};
	const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };

	it("edits a value as typed, says at once what isn't allowed, and takes a change back", async () => {
		const { browser } = await open({ viewport: WIDE });
		const stars = `[data-tile=parameters] ${field("registration.star_topk").split(" ")[1]}`;
		await fill(stars, "2");
		await says("[data-tile=parameters]", "allowed is ≥ 3.");
		assert.equal(await browser.evaluate(`${find(stars)}.value`), "2", "what was typed stays to be put right");
		await fill(stars, "1.000");
		await says("[data-tile=parameters]", "whole number");
		await fill(stars, "1200");
		await says("[data-tile=parameters]", "1 change");
		assert.equal(await browser.evaluate(`${find(stars)}.value`), "1200", "as it can be typed again");
		await browser.click("[data-tile=parameters] [data-changes] summary");
		await says("[data-tile=parameters] [data-changes]", "80 → 1200");
		await fill(stars, "120");
		await browser.wait(`${find(stars)}.value === "120"`);
		await gone("[data-tile=parameters] [role=alert]");
		await browser.click("[data-tile=parameters] [data-undo]");
		await says("[data-tile=parameters]", "no open changes");
		assert.equal(await browser.evaluate(`${find(stars)}.value`), "80");
		await browser.click("[data-tile=parameters] [data-param='registration.star_topk'] button");
		await says("[data-help]", "How many invented stars.");
		await browser.click("[data-tile=parameters] [data-suggestion='150']");
		await browser.wait(`${find(stars)}.value === "150"`);
		assert.deepEqual(backend.posts, []);
		await clean();
	});

	it("shows every parameter by group, finds one by its help, and draws help texts as text", async () => {
		const { browser } = await open({ viewport: WIDE });
		await shows(field("bge.method"));
		await large("Parameters");
		const groups = await browser.evaluate<string[]>(
			"[...document.querySelectorAll('[data-group]:not([data-group^=group])')].map((b) => b.dataset.group)",
		);
		let drawn = 0;
		for (const group of groups) {
			await browser.click(`[data-group="${group}"]`);
			await browser.wait(`${find(`[data-group="${group}"]`)}.ariaPressed === "true"`);
			if ((await count("[data-show-hidden]")) > 0) await browser.click("[data-show-hidden]");
			await gone("[data-show-hidden]");
			drawn += await count("[data-param-list] [data-param]");
		}
		assert.equal(drawn, 29);
		await browser.click("[data-group=groupKey]");
		await browser.type("[data-search]", "long invented");
		await browser.wait("document.querySelectorAll('[data-param-list] [data-param]').length === 1");
		await says("[data-help]", "<img src=x onerror=alert(1)>");
		assert.equal(await count("[data-help] img"), 0);
		assert.equal(await browser.evaluate(`${find("[data-help] b")}.textContent`), "invented");
		await clean();
	});

	it("shows the schema's words where the backend has no help text", async () => {
		backend.help = undefined;
		const { browser } = await open({ viewport: WIDE });
		await browser.click("[data-tile=parameters] [data-param='registration.star_topk'] button");
		await says("[data-help]", "No help text in the backend.");
		await says("[data-help]", "An invented number of stars.");
	});

	it("shows what a save changes before it saves, and says what it counts for", async () => {
		const { browser } = await open({ role: "admin", viewport: WIDE });
		await fill(`[data-tile=parameters] [data-field="registration.star_topk"]`, "120");
		await says("[data-tile=parameters]", "1 change");
		await browser.click("[data-to-save]");
		await browser.click("[data-review]");
		await says("[data-looked=ready] [data-change='registration.star_topk']", "80 → 120");
		await says("[data-save-panel]", "for the next run. A run in progress keeps its own copy");
		assert.equal(backend.config, CONFIG);
		await shot("desk-review");
		await browser.click("[data-save]");
		await says("[data-saved=saved]", "Config saved.");
		assert.equal(backend.config, CONFIG.replace("star_topk: 80 ", "star_topk: 120 "));
		await clean();
	});

	it("shows a tiny value exactly in the save view, not rounded to 0", async () => {
		const { browser } = await open({ role: "admin", viewport: WIDE });
		await fill(`[data-tile=parameters] [data-field="pcc.k_max"]`, "1e-13");
		await says("[data-tile=parameters]", "1 change");
		await browser.click("[data-to-save]");
		await browser.click("[data-review]");
		await says("[data-change='pcc.k_max']", "→ 1e-13");
	});

	it("shows both versions when someone else saved, and goes on with the values chosen", async () => {
		const { browser } = await open({ role: "admin", viewport: WIDE });
		await fill(`[data-tile=parameters] [data-field="registration.star_topk"]`, "120");
		await says("[data-tile=parameters]", "1 change");
		await fill(`[data-tile=parameters] [data-field="pcc.k_max"]`, "2.4");
		await says("[data-tile=parameters]", "2 changes");
		await browser.click("[data-to-save]");
		backend.config = CONFIG.replace("star_topk: 80", "star_topk: 99").replace("use_dark: false", "use_dark: true");
		await browser.click("[data-review]");
		await says("[data-foreign] [data-change='registration.star_topk']", "80 → 99");
		await says("[data-foreign] [data-change='calibration.use_dark']", "off → on");
		await shot("desk-foreign");
		await browser.click("[data-foreign] input[value=theirs]");
		await browser.click("[data-rebase]");
		await gone("[data-foreign]");
		await browser.click("[data-review]");
		await shows("[data-looked=ready] [data-change='pcc.k_max']");
		assert.equal(await count("[data-looked] [data-change]"), 1);
		await clean();
	});

	it("keeps the machine to an Admin of the Pi, and lets an Editor work on the draft", async () => {
		const { browser } = await open({ viewport: WIDE });
		await fill(field("input"), "/made-up/lights");
		await browser.wait(`${find(field("input"))}.value === "/made-up/lights"`);
		assert.equal(await count("[data-choose], [data-scan]"), 0);
		await large("Parameters");
		await shows("[data-save-who]");
		assert.equal(await count("[data-review], [data-save]"), 0);
		await clean();
	});

	it("chooses a folder, asks before a scan beside a run, and compares the dark by what names and headers say", async () => {
		backend.runs.unshift({ ...runningRun("night-3"), modified: "2031-01-01T00:00:00Z" });
		const { browser } = await open({ role: "admin", viewport: WIDE });
		await shows(field("bge.method"));
		await browser.click("[data-tile=lights] [data-choose]");
		await browser.click("[data-folder-picker] li button");
		await says("[data-folder-picker]", "darks/");
		await browser.click("[data-folder-picker] li:nth-child(1) button");
		backend.folders["/made-up/lights"] = [];
		await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
		if ((await count("[data-folder-picker] [role=alert]")) > 0) {
			await says("[data-folder-picker]", "An owner of this Pi can allow it below");
			await browser.click("[data-folder-picker] [data-button], [data-folder-picker] button:not([data-take-folder])");
			await browser.click("[data-folder-picker] li button");
			await browser.click("[data-folder-picker] li:nth-child(1) button");
		}
		await browser.click("[data-take-folder]");
		await browser.wait(`${find(field("input"))}.value === "/made-up/lights"`);
		await browser.click("[data-scan]");
		await shows("[data-scan-beside]");
		assert.deepEqual(backend.posts, []);
		await browser.click("[data-scan-beside]");
		await browser.wait(`${find("[data-tile=lights]")}.textContent.includes("reading the files")`);
		backend.jobs.set("job_1", { type: "scan", state: "ok", data: { result: scanResult("/made-up/lights") } });
		await says("[data-scan-result]", "5 s");
		await says(
			"[data-tile=parameters] [data-suggest=fewFrames]",
			"Suggestion: situation “Few frames”. Frames: 40 (< 50).",
		);

		await browser.click(`[data-tile=calibration] [data-field="calibration.use_dark"]`);
		await says("[data-tile=calibration]", "no source given");
		await pick(`[data-tile=calibration] [data-field="calibration.dark_use_master"]`, "true");
		await fill(
			`[data-tile=calibration] [data-field="calibration.dark_master"]`,
			"/made-up/darks/dark_exp_5.0_gain_80.fits",
		);
		await says("[data-dark-match]", "Exposure per frame: within tolerance");
		await says("[data-dark-match]", "Gain: outside tolerance");
		await says("[data-dark-match]", "Sensor temperature: lights not specified");
		await browser.click("[data-suggest=dark_scale] button");
		await browser.wait(`${find(`[data-tile=calibration] [data-field="calibration.dark_scale"]`)}.checked`);
		await says("[data-tile=parameters]", "4 changes");
		await shot("desk-work");
		const covered = await browser.evaluate<string[]>(
			`(() => { const all = [...document.querySelectorAll("[data-stage] [data-tile]")].map((e) => [e.dataset.tile, e.getBoundingClientRect()]); return all.flatMap(([a, r], n) => all.slice(n + 1).filter(([, s]) => r.left < s.right && s.left < r.right && r.top < s.bottom && s.top < r.bottom).map(([b]) => a + " " + b)); })()`,
		);
		assert.deepEqual(covered, [], "a tile that fills up covers none and is covered by none");
		await browser.click("[data-wire=headers] text");
		await says("[data-told]", "40 frames, 5 s, Gain 60, RGGB");
		await clean();
	});

	it("compares sensor temperatures below zero by the config's own tolerance", async () => {
		backend.config = CONFIG.replace("use_dark: false", "use_dark: true\n  dark_use_master: true").replace(
			'dark_master: ""',
			"dark_master: /made-up/darks/dark_exp_5.1_temp_-10.fits",
		);
		const { browser } = await open({ role: "admin", viewport: WIDE });
		await fill(field("input"), "/made-up/lights");
		await browser.wait(`${find("[data-scan]")}?.disabled === false`);
		await browser.click("[data-scan]");
		await browser.wait(`${find("[data-tile=lights]")}.textContent.includes("reading the files")`);
		const result = scanResult("/made-up/lights", { exposure_seconds: 5, temperature_c: -10 });
		backend.jobs.set("job_1", { type: "scan", state: "ok", data: { result } });
		await says("[data-dark-match]", "Sensor temperature: within tolerance");
		await says("[data-dark-match]", "Exposure per frame: within tolerance");
		await gone("[data-suggest=dark_scale]");
		await fill(field("calibration.dark_master"), "/made-up/darks/dark_exp_5.1_temp_-20.fits");
		await says("[data-dark-match]", "Sensor temperature: outside tolerance");
		await shows("[data-suggest=dark_scale]");
		await clean();
	});

	it("says which comparisons with the dark the run itself doesn't make", async () => {
		backend.config = CONFIG.replace("use_dark: false", "use_dark: true").replace(
			'dark_master: ""',
			"darks_dir: /made-up/dark_exp_5.0_gain_60_temp_-10",
		);
		const { browser } = await open({ role: "admin", viewport: WIDE });
		await fill(field("input"), "/made-up/lights");
		await browser.wait(`${find("[data-scan]")}?.disabled === false`);
		await browser.click("[data-scan]");
		await browser.wait(`${find("[data-tile=lights]")}.textContent.includes("reading the files")`);
		const result = scanResult("/made-up/lights", { exposure_seconds: 5, temperature_c: -10 });
		backend.jobs.set("job_1", { type: "scan", state: "ok", data: { result } });
		await says("[data-match=temperature]", "Not checked by the run (calibration.dark_match_use_temp: off).");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-unchecked]').length"), 1);
		await pick(field("calibration.dark_use_master"), "true");
		await fill(field("calibration.dark_master"), "/made-up/dark_exp_5.0_gain_60_temp_-10.fits");
		await says("[data-match=exposure]", "Not checked by the run (calibration.dark_use_master: on).");
		await says("[data-match=temperature]", "Not checked by the run (calibration.dark_use_master: on).");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-unchecked]').length"), 2);
		await clean();
	});

	it("shows where the situations chosen contradict each other instead of picking one", async () => {
		const { browser } = await open({ viewport: WIDE });
		await browser.click("[data-situation=altaz]");
		await says("[data-tile=parameters]", "2 changes");
		await browser.click("[data-situation=wideField]");
		await says("[data-conflict='registration.star_topk']", "180");
		await says("[data-conflict='registration.star_topk']", "300");
		await browser.click("[data-conflict='registration.star_topk'] button:nth-of-type(2)");
		await browser.wait(`${find(`[data-tile=parameters] [data-field="registration.star_topk"]`)}.value === "300"`);
		await clean();
	});

	it("shows one person what the other just changed", async () => {
		const { browser } = await open({ viewport: WIDE });
		await shows(field("bge.method"));
		const things = await thingsStore(page!.server.host, context);
		const thing = decodeURIComponent(
			await browser.evaluate<string>("location.pathname.split('/t/')[1].split('/')[0]"),
		);
		await page!.server.host.root(
			async (ctx) => {
				const ref = await ctx.get(TableKind.contract, { workspace: things.pi, thing: thing as TableId });
				await until(ref.config!, ({ state }) => state === "ready", within("the config", ctx));
				await ref.editParams!({ changes: [{ path: "bge.method", typed: "classic" }], from: "hand" }, ctx);
			},
			context,
			{ principal: await person(page!.server, { name: "Ben", in: [things.pi], role: "editor" }, context) },
		);
		await browser.wait(`${find(`[data-tile=parameters] [data-field="bge.method"]`)}.value === '"classic"'`);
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
		for (const n of [1, 2, 3, 4, 5, 6, 7]) {
			await browser.click(`[data-tile-compile] li:nth-of-type(${n}) [data-card]`);
			await shows("[data-large]");
			await shot(`phone-${n}`);
			const wide = await browser.evaluate<boolean>(
				`(() => { const e = ${find("[data-step-body]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
			);
			assert.equal(wide, false, `tile ${n} scrolls sideways`);
			await browser.back();
			await gone("[data-large]");
		}
		await clean();
	});
});
