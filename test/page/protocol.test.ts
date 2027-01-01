// The log's tile in a real browser: counts, kinds and course, why a run ended, a new error, keys, and a phone.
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
import { FakeBackend, type FakeRun, finishedRun, runningRun } from "../fake-backend.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

let backend: FakeBackend;
let page: OpenedPage | undefined;
beforeEach(async () => {
	backend = await FakeBackend.start();
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function open(viewport: Viewport = DESKTOP, language = "en-GB") {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport,
			colorScheme: "light",
			as: async (server, ctx) => {
				const { pi } = await thingsStore(server.host, ctx);
				return person(server, { name: "Ann", in: [pi], role: "viewer" }, ctx);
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
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
	await opened.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	await shows("[data-tile-compile]");
	// The canvas shows its tiles once they are in order: before that none takes the focus.
	await page!.browser.wait(`${find("[data-stage]")} === null || ${find("[data-measured]")} !== null`);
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
	await page!.browser.screenshot(join(SHOTS, `tile-compile-protocol-${name}.png`));
}
const KEYS: Readonly<Record<string, number>> = { ArrowRight: 39, ArrowLeft: 37, Enter: 13, End: 35, Tab: 9 };
async function press(key: string) {
	const text = key === "Enter" ? { text: "\r" } : {};
	const event = { key, windowsVirtualKeyCode: KEYS[key]! };
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

/** 29 warnings of one kind among others. */
function withWarnings(run: FakeRun, n = 29): FakeRun {
	const warnings = Array.from({ length: n }, (_, at) => ({
		type: "warning",
		ts: new Date(Date.UTC(2030, 0, 5, 20, 3, 0, at)).toISOString(),
		message: `MADE_UP outlier rejected: frame=${at} (img_${at}.fit) cc=0.${at} reasons=low`,
	}));
	run.events.splice(9, 0, ...warnings);
	return run;
}

const AT = "2030-01-05T20:30:05Z";
/** A run stopped in REGISTRATION, as the backend tells it. */
function stoppedRun(id: string): FakeRun {
	const run = runningRun(id);
	Object.assign(run, { status: "cancelled", listed: "running", current: null });
	const payload = { runs_dir: "/made-up" };
	backend.uiEvents.push(
		{ event: "run.start", ts: "2030-01-05T19:59:59Z", run_id: id, job_id: "job_1", payload },
		{ event: "run.stop", ts: AT, run_id: id, payload: { run_dir: run.dir, cancelled_jobs: ["job_1"] } },
	);
	backend.jobs.set("job_1", {
		...{ type: "run", state: "cancelled", exit_code: 143, started_at: "2030-01-05T19:59:59Z", ended_at: AT },
		data: { run_id: id, ...payload, stderr: "\u001b[31man invented line\u001b[0m", stdout: "x".repeat(100_000) },
	});
	return run;
}

describe("the log on a desktop", { skip: BROWSER_SKIP }, () => {
	it("counts warnings whole and by kind, opens a kind's cases, finds one, and shows it as written", async () => {
		backend.runs.push(withWarnings(finishedRun("night-1")));
		const browser = await open();
		await says("[data-tile=protocol] [data-count=errors]", "0 errors");
		await says("[data-tile=protocol] [data-count=warnings]", "30 warnings2 kinds");
		await says("[data-tile=protocol] [data-run-state]", "Run: finished");
		await shot("small");
		await browser.click("[data-tile=protocol] [data-count=warnings]");
		await shows("[data-large=protocol] [data-group='29']");
		await says("[data-group='29'] summary", "29×MADE_UP outlier rejected, reasons=low");
		assert.equal(await browser.evaluate(`${find("[data-group='29'] details")}.open`), false);
		await browser.click("[data-group='29'] summary");
		assert.equal(await count("[data-group='29'] [data-case]"), 29);
		await browser.click("[data-group='29'] [data-case] [data-raw]");
		await says("[data-group='29'] pre", '"type": "warning"');
		await shot("warnings");
		await browser.type("[data-protocol-search]", "frame=17 ");
		await says("[data-group='29'] summary", "1 of 29");
		assert.equal(await count("[data-protocol-list] [data-case]"), 1);
		await browser.reload();
		await shows("[data-large=protocol] [data-step]");
		assert.equal(await count("[data-step=phase]"), 15);
		await says("[data-step=phase]", "SCAN_INPUT finished, 1:00 min");
		await shot("course");
		assert.deepEqual([browser.errors, page!.server.errors], [[], []]);
	});

	it("says on every tile why a stopped run ended, in German as well", async () => {
		backend.runs.push(stoppedRun("night-1"));
		const browser = await open(DESKTOP, "de-DE");
		const time = await browser.evaluate<string>(
			`new Date(${JSON.stringify(AT)}).toLocaleTimeString([], { timeStyle: "medium" })`,
		);
		const line = `Gestoppt, ${time}, Phase REGISTRATION, 40 %, Stopp-Anforderung an das Backend, Exit-Code 143 (SIGTERM)`;
		for (const place of ["[data-tile=monitor]", "[data-tile=protocol]", "[data-run=night-1]"]) {
			await says(place, line);
		}
		await shot("stopped");
		await browser.click("[data-view=protocol]");
		await says("[data-ending-facts]", "143 (SIGTERM)");
		assert.equal(await browser.evaluate(`${find("[data-stderr]")}.textContent`), "an invented line");
		await says("[data-step=stop]", "Stopp angefordert");
		await says("[data-step=exit]", "Prozess beendet, Exit-Code 143 (SIGTERM)");
		await shot("stopped-large");
		assert.deepEqual([browser.errors, page!.server.errors], [[], []]);
	});

	it("tells in its own words that the flats are of another filter, and what to do, beside the runner's", async () => {
		const said =
			"FLAT_FILTER_MISMATCH: lights have FILTER HA (l.fit), flats have FILTER R (f.fit); give each its own";
		const run = finishedRun("night-1");
		run.status = "failed";
		run.events = [
			{ type: "run_start", ts: "2030-01-05T20:00:00Z" },
			{ type: "phase_start", phase_name: "SCAN_INPUT", ts: "2030-01-05T20:00:01Z" },
			{
				type: "warning",
				ts: "2030-01-05T20:00:02Z",
				message: "Calibration flat filter not checked: no FILTER header in the lights",
			},
			{ type: "phase_end", phase_name: "SCAN_INPUT", ts: "2030-01-05T20:00:03Z", status: "error", error: said },
			{
				...{ type: "run_end", ts: "2030-01-05T20:00:03Z", success: false, status: "error" },
				message: `Error during SCAN_INPUT: ${said}`,
			},
		];
		backend.runs.push(run);
		const browser = await open(DESKTOP, "de-DE");
		for (const place of ["[data-tile=monitor]", "[data-tile=protocol]"]) {
			await says(place, "Lights HA (l.fit), Flats R (f.fit)");
		}
		await shot("flat-filter");
		await browser.click("[data-view=protocol]");
		await says("[data-ending-facts]", "beim Filter in den Lights");
		await says("[data-ending-facts]", "FLAT_FILTER_MISMATCH");
		await browser.click("[data-part=errors]");
		await says("[data-case] [data-known]", "Lights: HA (l.fit). Flats: R (f.fit).");
		await shot("flat-filter-errors");
		await browser.click("[data-part=warnings]");
		await says("[data-case] [data-known]", "In den Headern der Lights fehlt FILTER.");
		await shot("flat-filter-warning");
		assert.deepEqual([browser.errors, page!.server.errors], [[], []]);
	});

	it("says so without an exit code once the backend forgot the job, and never that the run goes on", async () => {
		backend.runs.push(Object.assign(stoppedRun("night-1"), { status: "aborted" }));
		backend.jobs.clear();
		await open();
		for (const place of ["[data-tile=monitor]", "[data-tile=protocol]", "[data-run=night-1]"]) {
			await says(place, "stop request to the backend, exit code not available (job no longer");
		}
		await says("[data-run=night-1] [data-tone]", "stopped");
		await says("[data-tile=statistics] [data-partial]", "Run stopped.");
		assert.equal(await count("[data-tone=going]"), 0);
		await says("[data-tile=statistics]", "0 of 5 to check");
		await shot("restarted");
	});

	it("says that no reason is to be had, and what was looked at", async () => {
		const run = runningRun("night-1");
		Object.assign(run, { status: "aborted", listed: "running", current: null });
		backend.runs.push(run);
		await open();
		await says("[data-run=night-1]", "reason not available, last event phase_progress");
		// As the backend calls it, in every tile: neither in progress nor of an unknown state.
		await says("[data-run=night-1] [data-tone]", "broken off");
		await says("[data-tile=monitor]", "broken off");
		assert.equal(await count("[data-tone=going]"), 0);
		await says("[data-tile=protocol] [data-ending]", "no reason in: log (no end), job (not in the backend");
		await shot("no-reason");
	});

	it("shows a run whose resume broke off as that, also where it has a result from before", async () => {
		const run = finishedRun("night-1");
		Object.assign(run, { status: "aborted", result: true });
		run.phases = run.phases.map((phase, at) => {
			if (at < 11) return phase;
			return { phase: phase.phase, status: at === 11 ? "aborted" : "pending", pct: at === 11 ? 0.3 : 0 };
		});
		run.events.push(
			{ type: "phase_start", phase_name: "ASTROMETRY", ts: "2030-01-05T23:00:00Z" },
			{ type: "phase_progress", phase_name: "ASTROMETRY", ts: "2030-01-05T23:00:09Z", progress: 0.3 },
		);
		backend.runs.push(run);
		await open(DESKTOP, "de-DE");
		await says("[data-run=night-1] [data-tone]", "abgebrochen");
		await says("[data-run=night-1] [data-has-result]", "Ergebnisbild vorhanden");
		await says("[data-tile=monitor]", "Backend findet keinen laufenden Prozess");
		await says("[data-tile=monitor]", "abgebrochen");
		await shot("resume-broken-off");
		assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
	});

	it("keeps every row of the list where it is when a reason comes late, and tells it in full by hover and keys", async () => {
		backend.runs.push(stoppedRun("night-1"), finishedRun("night-0"));
		Object.assign(backend.runs[0]!, { modified: "2030-01-06T21:00:00Z" });
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		// Held back: what every reason waits for.
		backend.instead.set("/ui-events", (_request, response) => {
			void held.then(() => {
				backend.instead.clear();
				return response.writeHead(503).end();
			});
		});
		const browser = await open();
		await shows("[data-run=night-0]");
		// The rest of the table has settled by then: what moves now moves by the reason.
		await shows("[data-tile=calibration] [data-field]");
		const row = (run: string) =>
			browser.evaluate<number[]>(
				`(() => { const e = ${find(`[data-run=${run}]`)}; return [e.offsetTop, e.offsetHeight, ${find("[data-tile=runs]")}.offsetHeight]; })()`,
			);
		await gone("[data-run=night-1] [data-ending]");
		const before = [await row("night-1"), await row("night-0")];
		release();
		await shows("[data-run=night-1] [data-ending=stopped]");
		assert.deepEqual([await row("night-1"), await row("night-0")], before);
		await says("[data-run=night-1] [data-ending=stopped]", "Stopped, ");
		assert.equal(await count("[data-run-why]"), 0);
		await press("Tab");
		await browser.evaluate(`${find("[data-run=night-1] [tabindex='0']")}.focus({ focusVisible: true })`);
		await says("[data-run-why]", "phase REGISTRATION, 40 %, stop request to the backend, exit code 143 (SIGTERM)");
		await browser.evaluate("document.activeElement.blur()");
		await gone("[data-run-why]");
		const { x, y } = await browser.box("[data-run=night-1] [data-ending]");
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 4, y: y + 3 });
		await says("[data-run-why]", "stop request to the backend");
		await shot("why");
	});

	it("marks a new error on its tile without taking the focus, until the log is opened", async () => {
		const run = runningRun("night-1");
		backend.runs.push(run);
		const browser = await open();
		await says("[data-tile=protocol]", "0 errors");
		assert.equal(await count("[data-tile=protocol][data-alert]"), 0);
		await browser.evaluate(`${find("[data-stage]")}.focus()`);
		run.events.push({ type: "error", ts: AT, message: "an invented error" });
		backend.tell(run);
		await shows("[data-tile=protocol][data-alert]");
		await says("[data-new-errors]", "1 new error");
		assert.equal(await browser.evaluate(`document.activeElement === ${find("[data-stage]")}`), true);
		await shot("alert");
		await browser.click("[data-view=protocol]");
		await says("[data-large=protocol] [data-case]", "an invented error");
		await browser.click("[data-view=table]");
		await says("[data-tile=protocol]", "1 error");
		await gone("[data-tile=protocol][data-alert]");
	});

	it("follows new entries only for who stands at the end", async () => {
		const run = withWarnings(runningRun("night-1"), 0);
		const add = (from: number, n: number) => {
			for (let at = from; at < from + n; at += 1) run.events.push({ type: "warning", ts: AT, message: word(at) });
			backend.tell(run);
		};
		// Each a kind of its own.
		const word = (n: number) => `word ${String.fromCharCode(97 + (n % 26))}${String.fromCharCode((97 + n / 26) | 0)}`;
		add(0, 80);
		backend.runs.push(run);
		const browser = await open();
		await browser.click("[data-tile=protocol] [data-count=warnings]");
		const list = find("[data-protocol-list]");
		const cases = (n: number) => browser.wait(`document.querySelectorAll("[data-case]").length === ${n}`);
		const below = () => browser.evaluate<number>(`${list}.scrollHeight - ${list}.scrollTop - ${list}.clientHeight`);
		await cases(80);
		assert.ok((await below()) < 2, "a run in progress is read from its end");
		add(80, 5);
		await cases(85);
		assert.ok((await below()) < 2);
		await browser.evaluate(`(() => { ${list}.scrollTop = 40; })()`);
		await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
		add(85, 5);
		await cases(90);
		assert.equal(await browser.evaluate(`${list}.scrollTop`), 40);
	});

	it("is worked by keys: the tabs with arrows, the list by itself, raw data with Enter", async () => {
		backend.runs.push(withWarnings(finishedRun("night-1")));
		const browser = await open();
		await browser.click("[data-view=protocol]");
		await shows("[data-part=course][aria-selected=true]");
		await browser.evaluate(`${find("[data-part=course]")}.focus()`);
		await press("ArrowLeft");
		await browser.wait(`document.activeElement === ${find("[data-part=warnings]")}`);
		if ((await count("[data-part=warnings][aria-selected=true]")) === 0) await press("Enter");
		await shows("[data-group='29']");
		await browser.evaluate(`${find("[data-protocol-list] > ul > [data-case] [data-raw]")}.focus()`);
		await press("Enter");
		await shows("[data-case] pre");
		await browser.evaluate(`${find("[data-protocol-list]")}.focus()`);
		assert.equal(await browser.evaluate(`document.activeElement === ${find("[data-protocol-list]")}`), true);
	});

	it("keeps what it showed while the backend is away", async () => {
		backend.runs.push(stoppedRun("night-1"));
		await open();
		await shows("[data-tile=protocol] [data-ending=stopped]");
		await backend.down();
		await shows("[data-offline]");
		await shows("[data-tile=protocol] [data-ending=stopped]");
		await backend.up();
	});
});

describe("the log on a phone", { skip: BROWSER_SKIP }, () => {
	it("has a card with the reason, and opens over the whole width without scrolling sideways", async () => {
		backend.runs.push(withWarnings(stoppedRun("night-1")));
		const browser = await open({ ...PHONE, width: 390 });
		await says("[data-card=protocol]", "0 errors, 29 warnings");
		await says("[data-card=protocol] [data-ending=stopped]", "Stopped, ");
		await shot("phone");
		await browser.click("[data-card=protocol]");
		// What asks for a look comes first.
		await browser.click("[data-group='29'] summary");
		await browser.click("[data-case] [data-raw]");
		await shows("[data-case] pre");
		await shot("phone-large");
		const wide = `(() => { const e = ${find("[data-step-body]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`;
		assert.equal(await browser.evaluate(wide), false);
		await browser.click("[data-part=course]");
		await shows("[data-large=protocol] [data-step]");
	});
});
