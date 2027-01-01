// Starting runs, queues, reports, deletions and folders in a real browser: what is shown before it is confirmed, that
// nothing but the last button sends anything, keys, a reload on the way, and a phone.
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
import { FakeBackend, type FakeRun, finishedRun, runningRun } from "../fake-backend.ts";
import { CONFIG, SCHEMA } from "../fake-config.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };
const LIGHTS = "/made-up/lights";
const fits = (n: number, name = "light") =>
	Array.from({ length: n }, (_, at) => ({ name: `${name}_${at}.fits`, type: "file" as const }));

let backend: FakeBackend;
let run: FakeRun;
let page: OpenedPage | undefined;
let nights = 0;
beforeEach(async () => {
	run = finishedRun(`old-${++nights}`);
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	run.config = CONFIG.replace("star_topk: 80", "star_topk: 70");
	backend = await FakeBackend.start(run);
	backend.folders[LIGHTS] = fits(40);
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

type Look = { viewport?: Viewport; role?: "editor" | "admin" | "owner"; language?: string };
async function open({ viewport = WIDE, role = "admin", language = "en-GB" }: Look = {}) {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport,
			colorScheme: "light",
			as: async (server, ctx) => {
				if (role === "owner") return owner(server, ctx);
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
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
	await opened.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	await shows("[data-tile-compile]");
	// The canvas shows its tiles once they are in order: before that none takes the focus.
	await page!.browser.wait(`${find("[data-stage]")} === null || ${find("[data-measured]")} !== null`);
	await page!.browser.evaluate('document.querySelector("[data-show-all]")?.click()');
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
	await page!.browser.screenshot(join(SHOTS, `tile-compile-start-${name}.png`));
}
const KEYS: Readonly<Record<string, number>> = { Enter: 13, Escape: 27, Tab: 9, " ": 32 };
async function press(key: string) {
	const text = key === "Enter" ? "\r" : key === " " ? " " : undefined;
	const event = { key, windowsVirtualKeyCode: KEYS[key]!, ...(text === undefined ? {} : { text }) };
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode: KEYS[key]! });
}
/** Types `text` in the place of what a field has. */
async function type(selector: string, text: string) {
	await shows(selector);
	await page!.browser.evaluate(`(() => { const e = ${find(selector)}; e.focus(); e.select(); })()`);
	await page!.browser.call("Input.insertText", { text });
}
const fill = async (field: string, text: string) => {
	await type(`[data-tile-compile] [data-field="${field}"]`, text);
	await press("Enter");
};
/** Presses a question's last button: by the page, as the sheet may still be moving to its place. */
const confirm = async (sheet: string) => {
	await shows(`${sheet} [data-things-confirm-go]`);
	await page!.browser.evaluate(`${find(`${sheet} [data-things-confirm-go]`)}.click()`);
};
/** The question before a new run over the lights, open. */
async function question() {
	await fill("input", LIGHTS);
	await page!.browser.click("[data-tile=monitor] [data-new-run]");
	await shows("[data-start=ready]");
}
const GO = "[data-start-confirm] [data-things-confirm-go]";
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
const fitsTheScreen = async () =>
	assert.equal(await page!.browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);

describe("starting a run on a desktop", { skip: BROWSER_SKIP }, () => {
	it("shows what is started and with which config, and sends it only when it is confirmed, once", async () => {
		const browser = await open();
		await fill("pcc.k_max", "2.5");
		await question();
		await says("[data-start-item]", LIGHTS);
		await says("[data-start-item]", "40");
		await says("[data-start]", "Free space");
		await says("[data-start-change='pcc.k_max']", "3.5 → 2.5");
		await says("[data-start-last]", `Last run over this folder: ${run.id}`);
		await says("[data-start-last]", "2 differing values");
		await says("[data-start-hint=noScan]", "No finished scan");
		await says("[data-start]", "The shared config isn't saved");
		await browser.click("[data-start-config] input[value=saved]");
		await says("[data-start-last]", "1 differing value");
		await shows("[data-start=ready]");
		await browser.click("[data-start-config] input[value=draft]");
		await says("[data-start-last]", "2 differing values");
		await shows("[data-start=ready]");
		await shot("plan");
		await browser.click("[data-start-go]");
		await says("[data-start-confirm]", "run: 40 FITS files. With 1 open change.");
		await shot("confirm");
		await press("Escape");
		await gone("[data-start-confirm]");
		await browser.reload();
		await shows("[data-start=ready]");
		assert.deepEqual(backend.writes, [], "neither opening, choosing, closing nor reloading starts it");
		await browser.click("[data-start-go]");
		await shows(GO);
		// As fast as a hand may be.
		await browser.evaluate(`(() => { const go = ${find(GO)}; go.click(); go.click(); })()`);
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.starts.length, 1);
		const { body } = backend.starts[0]!;
		assert.match(String(body.config_yaml), /k_max: 2.5/);
		assert.equal(backend.config, CONFIG);
		await says("[data-large=monitor]", String(body.run_id));
		await browser.reload();
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.writes.length, 1);
		// The second press of two is all there is to complain of.
		assert.ok(page!.browser.errors.every((error) => String(error).includes("run answered busy")));
	});

	it("says what stands in the way, and offers no start", async () => {
		backend.check = {
			ok: false,
			errors: ["an invented error"],
			warnings: [],
			path_issues: [{ key: "pcc.catalog", configured: "/gone", message: "not found", blocking: true }],
		};
		const browser = await open();
		await browser.click("[data-tile=monitor] [data-new-run]");
		await says("[data-start-obstacle=noInput]", "No input folder");
		await says("[data-start-obstacle=invalid]", "The config has errors");
		await says("[data-start-obstacle=path]", "pcc.catalog");
		await says("[data-start]", "an invented error");
		assert.equal(await browser.evaluate(`${find("[data-start-go]")}.disabled`), true);
		await clean();
	});

	it("asks for a tick of its own while another run is computed, whoever started it", async () => {
		backend.runs.push({ ...runningRun("another"), modified: "2019-01-01T00:00:00Z" });
		backend.jobs.set("job_7", { type: "run", state: "running", run_id: "another", data: {} });
		const browser = await open();
		await question();
		await says("[data-start-others]", "Computed now: another");
		await browser.click("[data-start-go]");
		await confirm("[data-start-confirm]");
		await says("[data-start-confirm]", "Not started: another run is being computed");
		assert.deepEqual(backend.starts, []);
		await browser.click("[data-start-beside]");
		await confirm("[data-start-confirm]");
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.starts.length, 1);
	});

	it("tells that no answer came, sends nothing again, and follows the run once it is found", async () => {
		backend.onStart = "late";
		const browser = await open();
		await question();
		await browser.click("[data-start-go]");
		await confirm("[data-start-confirm]");
		await says("[data-start-went=unclear]", "it is not sent again");
		await shot("unclear");
		await browser.click("[data-tile-compile] [data-view=monitor]");
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.starts.length, 1);
	});

	it("shows what is known of one without an answer where a new run is begun", async () => {
		backend.onStart = "lose";
		const browser = await open();
		await question();
		await browser.click("[data-start-go]");
		await confirm("[data-start-confirm]");
		await shows("[data-start=blocked] [data-start-obstacle=unclear]");
		await browser.click("[data-start] [data-unclear-look]");
		await says("[data-start] [data-unclear-said]", "Still being looked up");
		assert.equal(backend.starts.length, 1);
	});

	it("works by keys alone", async () => {
		const browser = await open();
		await fill("input", LIGHTS);
		await browser.evaluate(`${find("[data-tile=monitor] [data-new-run]")}.focus()`);
		await press("Enter");
		await shows("[data-start=ready]");
		await browser.evaluate(`${find("[data-start-go]")}.focus()`);
		await press("Enter");
		await shows(GO);
		assert.equal(
			await browser.evaluate(`${find("[data-start-confirm]")}.contains(document.activeElement)`),
			true,
			"the question has the focus",
		);
		for (let n = 0; n < 10; n += 1) {
			if (await browser.evaluate(`document.activeElement === ${find(GO)}`)) break;
			await press("Tab");
		}
		await press("Enter");
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.starts.length, 1);
	});
});

describe("a queue, a report, a deletion and a folder", { skip: BROWSER_SKIP }, () => {
	it("takes flats of each filter, says which have none, and sends each its own", async () => {
		const schema = structuredClone(SCHEMA) as {
			properties: { calibration: { properties: Record<string, unknown> } };
		};
		schema.properties.calibration.properties.flat_pattern = { type: "string", default: "" };
		backend.schema = schema;
		backend.features = ["nested_run_id"];
		backend.config = CONFIG.replace("color_mode: OSC", "color_mode: MONO").replace(
			"calibration:",
			"calibration:\n  use_flat: true",
		);
		backend.folders[LIGHTS] = [...fits(35, "Ha"), ...fits(35, "OIII")];
		backend.folders["/made-up/flats"] = [...fits(5, "Ha_flat"), ...fits(5, "OIII_flat")];
		const browser = await open();
		await fill("input", LIGHTS);
		const row = (at: number) => `document.querySelectorAll("[data-large=lights] [data-filter]")[${at}]`;
		const into = async (at: number, n: number, text: string) => {
			const field = `${row(at)}.querySelectorAll("input")[${n}]`;
			await browser.wait(`${field} !== undefined`);
			await browser.evaluate(`(() => { ${field}.focus(); ${field}.select(); })()`);
			await browser.call("Input.insertText", { text });
			await press("Enter");
		};
		await browser.click("[data-tile=lights] [data-edit-filters]");
		for (const [at, name] of ["Ha", "OIII"].entries()) {
			await browser.click("[data-large=lights] [data-add-filter]");
			await browser.wait(`${row(at)} !== undefined`);
			await into(at, 0, name);
			await into(at, 1, `${name}_*`);
			await shows(`[data-large=lights] [data-filter=${name}]`);
		}
		await browser.click("[data-tile-compile] [data-view=table]");
		await says("[data-tile=lights] [data-filter-line=OIII]", "no own flats");
		await says("[data-tile=calibration] [data-flats-own='0']", "Filters with flats of their own: 0 of 2.");
		await browser.click("[data-tile=monitor] [data-new-run]");
		await says("[data-start=blocked] [data-start-obstacle=flatMissing]", "have none of their own: Ha, OIII");
		await shot("flats-missing");
		await browser.click("[data-tile-compile] [data-view=lights]");
		await shows("[data-large=lights] [data-filter=OIII]");
		for (const [at, name] of ["Ha", "OIII"].entries()) {
			await browser.evaluate(`(() => {
				const select = ${row(at)}.querySelector("[data-filter-flat] select");
				select.value = "folder";
				select.dispatchEvent(new Event("change", { bubbles: true }));
			})()`);
			await browser.wait(`${row(at)}.querySelector("[data-filter-flat=folder]") !== null`);
			await into(at, 3, "/made-up/flats");
			await into(at, 4, `${name}_flat_*`);
		}
		await browser.evaluate(`${row(0)}.scrollIntoView({ block: "center" })`);
		await shot("flats-lights");
		await browser.click("[data-tile-compile] [data-view=table]");
		await shows("[data-tile=calibration] [data-flats-own='2']");
		await says("[data-tile=lights] [data-filter-line=OIII]", "OIII_*own flats");
		await browser.click("[data-tile=monitor] [data-new-run]");
		await shows("[data-start=ready]");
		await says("[data-start-item=OIII]", "/made-up/flats: OIII_flat_*");
		await says("[data-start]", "Flat: each filter its own");
		await shot("flats-plan");
		await browser.click("[data-start-go]");
		await confirm("[data-start-confirm]");
		await shows("[data-large=monitor] [data-queue=running]");
		assert.deepEqual(
			(backend.starts[0]!.body.queue as Record<string, string>[]).map(({ flats_dir, flat_pattern }) => [
				flats_dir,
				flat_pattern,
			]),
			[
				["/made-up/flats", "Ha_flat_*"],
				["/made-up/flats", "OIII_flat_*"],
			],
		);
		clean();
	});

	it("computes filter after filter, tells each one's state, and is stopped as a whole", async () => {
		backend.config = CONFIG.replace("color_mode: OSC", "color_mode: MONO");
		backend.folders[LIGHTS] = [...fits(35, "Ha"), ...fits(35, "OIII"), ...fits(35, "SII")];
		const browser = await open();
		await fill("input", LIGHTS);
		await browser.click("[data-tile=lights] [data-edit-filters]");
		for (const [at, name] of ["Ha", "OIII", "SII"].entries()) {
			await browser.click("[data-large=lights] [data-add-filter]");
			await browser.wait(`document.querySelectorAll("[data-large=lights] [data-filter]").length === ${at + 1}`);
			const field = (n: number) =>
				`document.querySelectorAll("[data-large=lights] [data-filter]")[${at}].querySelectorAll("input")[${n}]`;
			for (const [n, text] of [name, `${name}_*`].entries()) {
				await browser.evaluate(`(() => { ${field(n)}.focus(); ${field(n)}.select(); })()`);
				await browser.call("Input.insertText", { text });
				await press("Enter");
			}
			await shows(`[data-large=lights] [data-filter=${name}]`);
		}
		await browser.click("[data-tile-compile] [data-view=table]");
		await browser.click("[data-tile=monitor] [data-new-run]");
		// A backend whose runner doesn't take a queue's ids: each filter alone, once it has a folder of its own.
		await says("[data-start=blocked] [data-start-obstacle=queueIds]", "FORWARD_RUN_INVALID_ID");
		await browser.click("[data-start-filter] input[value=OIII]");
		await says("[data-start=blocked] [data-start-obstacle=patternAlone]", "OIII_*");
		assert.equal(await count("[data-start-item]"), 1);
		await shot("filter");
		backend.features = ["nested_run_id"];
		await browser.click("[data-start-filter] input[value=all]");
		await shows("[data-start=ready]");
		assert.equal(await count("[data-start-item]"), 3);
		await says("[data-start-item=OIII]", "OIII_*");
		await browser.click("[data-start-go]");
		await says("[data-start-confirm]", "Start 3 runs, one after the other?");
		await confirm("[data-start-confirm]");
		await says("[data-large=monitor] [data-queue=running]", "0 of 3 runs finished");
		backend.queueAt("job_1", 1, backend.config);
		await says("[data-large=monitor] [data-queue]", "1 of 3 runs finished");
		await says("[data-queued=running]", "OIII");
		await browser.click("[data-queued=ok] button");
		await says("[data-large=monitor] > header", "Ha");
		await shot("queue");
		await browser.click("[data-tile-compile] [data-view=table]");
		await says("[data-tile=monitor] [data-queue-line]", "Queue: running, 1 of 3 runs finished");
		await browser.click("[data-tile-compile] [data-view=monitor]");
		await browser.click("[data-stop-queue]");
		await says("[data-stop-queue-confirm]", "The waiting runs are not started");
		await confirm("[data-stop-queue-confirm]");
		await says("[data-queue=cancelled]", "the remaining runs were not started");
		await says("[data-queued=pending]", "not started");
		assert.equal(backend.writes.length, 2);
		await clean();
	});

	it("says before a report what it writes, and opens it once it is there", async () => {
		const browser = await open();
		await browser.click("[data-tile-compile] [data-view=statistics]");
		await browser.click("[data-make-report]");
		await says("[data-report-confirm]", "report.html and stats.json");
		await says("[data-report-confirm]", "learning history");
		await press("Escape");
		await gone("[data-report-confirm]");
		assert.deepEqual(backend.writes, []);
		await browser.click("[data-make-report]");
		await confirm("[data-report-confirm]");
		await shows("[data-report-state=running]");
		backend.report("job_1");
		await shows("[data-report-state=done]");
		await shows("[data-report]");
		assert.equal(backend.writes.length, 1);
		await clean();
	});

	it("deletes the one run whose name was typed, and not without a second word what can't be archived", async () => {
		backend.onDelete = {
			code: "LEARNING_SNAPSHOT_INCOMPLETE",
			message: "invented words",
			details: { capture_issues: [{ path: "config.yaml", reason: "size_limit" }] },
		};
		run.hidden = ["outputs/my_picture.xisf"];
		const browser = await open({ role: "owner" });
		await browser.click("[data-tile-compile] [data-view=monitor]");
		await browser.wait(`${find("[data-delete]")}?.disabled === false`);
		// The picture moves the button down once it is there: a press before that misses it.
		await browser.wait(`${find("[data-large=monitor] img")}?.naturalHeight > 0`);
		await browser.click("[data-delete]");
		await says("[data-delete-confirm]", run.dir);
		await says("[data-delete-size]", "files without a known size: 1");
		await says("[data-delete-named=foreign]", "outputs/my_picture.xisf");
		await says("[data-delete-lights]", LIGHTS);
		await says("[data-delete-hidden]", "only the link is deleted, not what it leads to");
		await confirm("[data-delete-confirm]");
		await says("[data-delete-confirm]", "the name doesn't match");
		await type("[data-delete-name]", "old");
		await confirm("[data-delete-confirm]");
		await says("[data-delete-confirm]", "the name doesn't match");
		assert.deepEqual(backend.writes, []);
		await type("[data-delete-name]", run.id);
		await shot("delete");
		await confirm("[data-delete-confirm]");
		await says("[data-delete-missing]", "config.yaml: size_limit");
		assert.equal(await browser.evaluate(`${find("[data-delete-anyway]")}.checked`), false);
		await confirm("[data-delete-confirm]");
		await says("[data-delete-confirm]", "the archive would be incomplete");
		assert.equal(backend.deletes.length, 1);
		await browser.click("[data-delete-anyway]");
		await confirm("[data-delete-confirm]");
		await gone("[data-delete-confirm]");
		await browser.wait(`!${find("[data-tile-compile]")}.textContent.includes(${JSON.stringify(run.id)})`);
		// The second one asked whether still just that is missing.
		assert.deepEqual([backend.deletes.length, backend.runs.length], [3, 0]);
	});

	it("lets an owner allow a folder, with what that means", async () => {
		const browser = await open({ role: "owner" });
		await fill("input", "/nights/2030");
		await browser.click("[data-tile=lights] [data-choose]");
		await browser.click("[data-folder-picker] [data-grant]");
		await says("[data-grant-confirm]", "stored permanently");
		// By the page: the sheet moves as its text grows.
		const look = () => browser.evaluate(`${find("[data-grant-check]")}.click()`);
		assert.equal(await browser.evaluate(`${find("[data-grant-path]")}.value`), "/nights/2030");
		await type("[data-grant-path]", "/");
		await confirm("[data-grant-confirm]");
		await says("[data-grant-confirm]", "check first where the path leads");
		await look();
		await says("[data-grant-look=whole]", "the root would open the whole machine");
		assert.deepEqual(backend.writes, []);
		// A link: the folder it leads to is shown first, and is what is allowed.
		backend.links.set("/nights/2030", "/drive/nights");
		await type("[data-grant-path]", "/nights/2030");
		await gone("[data-grant-look]");
		await look();
		await says(
			"[data-grant-look=ready]",
			"This other folder will be allowed, with everything below it: /drive/nights",
		);
		await says("[data-grant-confirm]", ".allowed_roots");
		await shot("grant");
		await confirm("[data-grant-confirm]");
		await says("[data-granted]", "Allowed: /drive/nights");
		await browser.click("[data-take-folder]");
		assert.equal(backend.writes.length, 1);
		await clean();
	});

	it("offers each only to who may", async () => {
		const browser = await open({ role: "editor" });
		await says("[data-tile=statistics]", "75 px");
		assert.equal(await count("[data-new-run], [data-choose]"), 0);
		await browser.click("[data-tile-compile] [data-view=statistics]");
		await shows("[data-key-figures]");
		assert.equal(await count("[data-make-report]"), 0);
		await browser.click("[data-tile-compile] [data-view=monitor]");
		await shows("[data-large=monitor] [data-phases]");
		assert.equal(await count("[data-delete], [data-new-run]"), 0);
		await clean();
	});

	it("offers an Admin who isn't an owner no deletion and no folder", async () => {
		const browser = await open();
		await browser.click("[data-tile=lights] [data-choose]");
		await shows("[data-folder-picker]");
		assert.equal(await count("[data-grant]"), 0);
		await browser.click("[data-tile-compile] [data-view=monitor]");
		await shows("[data-large=monitor] [data-new-run]");
		assert.equal(await count("[data-delete]"), 0);
	});
});

describe("starting a run on a phone", { skip: BROWSER_SKIP }, () => {
	it("fits its question and its confirmation, in German", async () => {
		const browser = await open({ viewport: PHONE, language: "de-DE", role: "owner" });
		await browser.click("[data-card=lights]");
		await fill("input", LIGHTS);
		await browser.click("[data-large] > header button:not([data-ai-side-toggle])");
		await browser.click("[data-card=monitor]");
		await browser.click("[data-large=monitor] [data-new-run]");
		await shows("[data-start=ready]");
		await says("[data-start]", "Gespeicherte Config. Es gibt keine offenen Änderungen.");
		await fitsTheScreen();
		await shot("phone");
		await browser.evaluate(`${find("[data-start-go]")}.scrollIntoView({ block: "center" })`);
		await browser.click("[data-start-go]");
		await says("[data-start-confirm]", "Diesen Lauf starten?");
		await fitsTheScreen();
		await shot("phone-confirm");
		await confirm("[data-start-confirm]");
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.starts.length, 1);
		await fitsTheScreen();
	});
});
