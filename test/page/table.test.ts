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
import { CONFIG } from "../fake-config.ts";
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
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-wire]').length"), 7);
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
			await says("[data-tile=statistics]", "FWHM per frame");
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

describe("the desk", { skip: BROWSER_SKIP }, () => {
	const field = (path: string) => `[data-tile-compile] [data-field="${path}"]`;
	/** Types `text` into a field in the place of what is there, and takes it with Enter. */
	const fill = async (selector: string, text: string) => {
		await shows(selector);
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
		await says("[data-save-panel]", "for the next run, also one started from tile_compile's own page");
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
			await says("[data-folder-picker]", "Allow it in tile_compile's own page");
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
			await browser.click(`[data-tile-compile] button:nth-of-type(${n}):has(b)`);
			await shows("[data-large]");
			// The parameters: their file's long path has to break too.
			if (n === 3) await says("[data-save-panel]", "config.yaml");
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
