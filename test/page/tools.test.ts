// The tools in a real browser: what is shown before anything is written, that nothing but the sheet's last button sends
// it, the progress and its cancel, keys, a phone and the dark look.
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
import { backendOf } from "../../send-once.ts";
import { Holds, keeperOf, LOST_MS } from "../../shell/orders.ts";
import { FakeBackend, type FakeRun, finishedRun, scanResult } from "../fake-backend.ts";
import { TOOLS_SCHEMA } from "../fake-config.ts";
import { isOrder } from "../fake-tools.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };

let backend: FakeBackend;
let run: FakeRun;
let page: OpenedPage | undefined;
let ann: Awaited<ReturnType<typeof person>>;
let nth = 0;
beforeEach(async () => {
	// A folder of its own for each case: the Pi remembers what may still begin.
	run = finishedRun(`night-${++nth}`);
	backend = await FakeBackend.start(run);
	backend.schema = TOOLS_SCHEMA;
	backend.tools.disk.add(`${run.dir}/outputs/stacked_rgb.fits`);
	backend.tools.astap = { program: "/made-up/astap/astap_cli", dataDir: "/made-up/astap", catalogs: ["d50"] };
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
				ann = await person(server, { name: "Ann", in: [pi], role }, ctx);
				return ann;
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
	await page!.browser.screenshot(join(SHOTS, `tile-compile-tools-${name}.png`));
}
const KEYS: Readonly<Record<string, number>> = { Enter: 13, Escape: 27, " ": 32 };
async function press(key: string) {
	const text = key === "Enter" ? { text: "\r" } : key === " " ? { text: " " } : {};
	const event = { key, windowsVirtualKeyCode: KEYS[key]! };
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
	await page!.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}
async function fill(field: string, text: string) {
	const input = `[data-large] [data-field="${field}"]`;
	await shows(input);
	await page!.browser.evaluate(`(() => { const e = ${find(input)}; e.focus(); e.select(); })()`);
	await page!.browser.call("Input.insertText", { text });
	await press("Enter");
}
const GO = "[data-tool-confirm] [data-things-confirm-go]";
const orders = () => backend.posts.filter(({ path }) => isOrder(path));
const isWide = () =>
	page!.browser.evaluate<boolean>(
		`(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
	);
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
const solvedJob = (image: string) => {
	const stem = image.replace(/\.fits$/, "");
	backend.tools.end("astrometry_solve", "ok", { result: { ...backend.tools.solution, wcs_path: `${stem}.wcs` } }, [
		`${stem}.wcs`,
		`${stem}.ini`,
	]);
};

describe("the tools on a desktop", { skip: BROWSER_SKIP }, () => {
	it("solve a picture of the shown run: what is written shows first, and only the sheet's button sends it", async () => {
		const browser = await open();
		await browser.click("[data-view=tools]");
		await browser.click("[data-from-run=image]");
		await browser.click("[data-folder-picker] li button");
		const image = `${run.dir}/outputs/stacked_rgb.fits`;
		await browser.wait(`${find("[data-field=image]")}.value === ${JSON.stringify(image)}`);
		await browser.click("[data-look=astap]");
		await shows("[data-astap=found]");
		await browser.click("[data-order=solve]");
		await says("[data-tool-confirm=solve]", "stacked_rgb.wcs");
		await says("[data-plan-program]", "/made-up/astap/astap_cli");
		await says("[data-plan-reads]", image);
		await says("[data-tool-confirm=solve]", `Write into the folder of run ${run.id}`);
		await shot("solve-confirm");
		await press("Escape");
		await gone("[data-tool-confirm]");
		assert.deepEqual(orders(), [], "neither looking, planning nor closing sends anything");

		await browser.click("[data-order=solve]");
		await browser.click(GO);
		await says("[data-tool-confirm]", "Tick first: Write into the folder of run");
		assert.deepEqual(orders(), []);
		// By keys, and as fast as a hand may be.
		await browser.evaluate(`${find("[data-agree=intoRun]")}.focus()`);
		await press(" ");
		await browser.evaluate(`(() => { const go = ${find(GO)}; go.click(); go.click(); })()`);
		await shows("[data-job=solve][data-job-state=running]");
		assert.equal(await count("[data-cancel=solve]"), 0, "the backend can't end it");
		solvedJob(image);
		await says("[data-solution]", "05h 35m 17s, −05° 23′ 28″");
		await says("[data-solution]", "2.4 ″/px");
		assert.equal(orders().length, 1);
		await shot("solution");
		await browser.click("[data-view=table]");
		await says("[data-tile=tools]", "Plate solving: Finished");
		await shot("table");
		// The second press of two is all there is to complain of.
		assert.ok(page!.browser.errors.every((error) => String(error).includes("run answered busy")));
		assert.deepEqual(page!.server.errors, []);
	});

	it("calibrate the solved picture's colours, with values of their own, and show the fit", async () => {
		const browser = await open({ language: "de-DE" });
		await browser.click("[data-view=tools]");
		const image = `${run.dir}/outputs/stacked_rgb.fits`;
		await fill("image", image);
		await browser.wait(`${find("[data-order=solve]")}?.disabled === false`);
		await browser.click("[data-order=solve]");
		await browser.click("[data-agree=intoRun]");
		await browser.click(GO);
		await shows("[data-job=solve][data-job-state=running]");
		solvedJob(image);
		await shows("[data-solution]");
		await browser.click("[data-tools-part=pcc]");
		await browser.click("[data-take-solved]");
		await browser.wait(`${find("[data-field=output]")}.value.endsWith("/stacked_rgb_pcc_tool.fits")`);
		await browser.click("[data-look=siril]");
		await says("[data-siril=complete]", "48 von 48 Teilen");
		await browser.click("[data-look=online]");
		await says("[data-online]", "Invented A: verfügbar, 120 ms");
		await browser.click("[data-values] summary");
		await fill("pcc.min_stars", "25");
		await says("[data-values]", "1 eigener Wert");
		await browser.click("[data-order=pcc]");
		await says("[data-tool-confirm=pcc]", "stacked_rgb_pcc_tool_B.fit");
		await browser.click("[data-agree=intoRun]");
		await browser.click(GO);
		await shows("[data-job=pcc][data-job-state=running] [data-cancel=pcc]");
		assert.equal(orders().at(-1)?.body.min_stars, 25);
		const output = `${run.dir}/outputs/stacked_rgb_pcc_tool.fits`;
		backend.tools.end("pcc_run", "ok", {
			result: { ...backend.tools.calibration, output_rgb: output, output_channels: [] },
		});
		await says("[data-calibrated]", "Sterne im Fit120");
		await says("[data-calibrated]", "1,12 / 1 / 0,87");
		await shot("pcc");
		clean();
	});

	it("load a catalog: size and folder first, then the progress, a cancel, and what became of it", async () => {
		const browser = await open({ language: "de-DE", colorScheme: "dark" });
		await browser.click("[data-view=tools]");
		await browser.click("[data-look=astap]");
		await says("[data-catalog=d50]", "installiert");
		await browser.click("[data-order-catalog=d20]");
		await says("[data-tool-confirm=catalog]", "/made-up/astap");
		await says("[data-tool-confirm=catalog]", "etwa 400 MB");
		await says("[data-plan-source]", "sourceforge.net");
		await says("[data-plan-source]", "d20_star_database.zip");
		await says("[data-note=noChecksum]", "keine Prüfsumme");
		await browser.click(GO);
		await shows("[data-job=catalog][data-job-state=running]");
		backend.tools.tell("astrometry_catalog_download", { progress: 0.5, bytes_received: 2e8, bytes_total: 4e8 });
		await says("[data-progress]", "200 MB von 400 MB, 50 %");
		await shot("download-dark");
		await browser.click("[data-cancel=catalog]");
		await browser.click("[data-cancel-confirm] [data-things-confirm-go]");
		await shows("[data-job=catalog][data-job-state=cancelled]");
		await browser.click("[data-job=catalog] [data-order=catalog]");
		await shows("[data-obstacle=justCancelled]");
		assert.equal(orders().length, 2);
		clean();
	});

	it("stack raw frames: folders, a value, the new folder, the phases, and the report on a page of its own", async () => {
		const lights = `${run.dir}-raw/lights`;
		backend.tools.disk.add(`${lights}/light_1.fits`);
		const browser = await open({ language: "de-DE" });
		await browser.click("[data-view=tools]");
		await browser.click("[data-tools-part=stack]");
		await fill("lights_dir", lights);
		await browser.wait(`${find("[data-order=scan]")}?.disabled === false`);
		await browser.click("[data-order=scan]");
		await browser.click(GO);
		await shows("[data-job=scan][data-job-state=running]");
		backend.tools.end("preprocessing_scan", "ok", { result: scanResult(lights) });
		await says("[data-scanned]", "1000 × 500");
		await browser.click("[data-group=stacking] summary");
		await browser.click("[data-param='rejection.low'] button");
		await says("[data-value-help='rejection.low']", "Schwelle für zu niedrige Werte");
		await fill("rejection.low", "2,5");
		await says("[data-group=stacking]", "1 eigener Wert");
		await fill("stackName", "Orion");
		Object.assign(backend.tools.stackBase.config, { astrometry: { astap_bin: "/made-up/astap/other" } });
		await browser.click("[data-order=stack]");
		await says("[data-obstacle=program]", "/made-up/astap/other");
		await shot("stack-program");
		await browser.click("[data-confirm-program='astrometry.astap_bin']");
		await says("[data-programs]", "nur ein Besitzer dieses Pi");
		await (await thingsStore(page!.server.host, context)).setOwner({ person: ann.person, owner: true }, context);
		await browser.click("[data-confirm-program='astrometry.astap_bin']");
		await says("[data-tool-confirm=stack]", "/made-up/Orion_");
		await says("[data-tool-confirm=stack] [data-program]", "/made-up/astap/other");
		await shot("stack-confirm");
		assert.equal(orders().length, 1, "the scan alone");
		await browser.click(GO);
		await says("[data-stack-phases] [data-phase=STACKING]", "50 %");
		await shot("stack");
		const { run_id } = orders().at(-1)!.body;
		const made = finishedRun(String(run_id));
		made.files = {
			"artifacts/preprocess/preprocessing_report.json": {
				phases: [{ phase: "PCC", status: "skipped", reason: "missing_wcs" }],
				quality: { frames_total: 40, accepted: 38, rejected: 2 },
				stacking: { frames_used: 38, stacked_rgb: `${made.dir}/outputs/stacked_rgb.fits` },
			},
			"artifacts/preprocess/preprocessing_report.html": "<title>made up</title>",
		};
		backend.runs.push(made);
		backend.tools.end("preprocessing_run", "ok");
		await says("[data-stacked]", "Frames angenommen38");
		await says("[data-stacked] [data-phase=PCC]", "keine Lösung");
		// Its page is opened with a press; what it is asked for shows at the backend.
		await browser.click("[data-stack-report]");
		while (!backend.asked.some((one) => one.includes("preprocessing_report.html"))) {
			await new Promise((done) => setTimeout(done, 20));
		}
		await browser.click("[data-solve-stacked]");
		await browser.wait(`${find("[data-field=image]")}?.value.endsWith("/outputs/stacked_rgb.fits")`);
		clean();
	});

	it("hold one without an answer, show what is known of it, and free it on a press alone", async () => {
		backend.tools.onOrder = "lose";
		const browser = await open({ language: "de-DE" });
		await browser.click("[data-view=tools]");
		await fill("image", `${run.dir}/outputs/stacked_rgb.fits`);
		await browser.wait(`${find("[data-order=solve]")}?.disabled === false`);
		await browser.click("[data-order=solve]");
		await browser.click("[data-agree=intoRun]");
		await browser.click(GO);
		await shows("[data-job=solve][data-job-state=unclear]");
		await page!.server.host.root(async (inner) => {
			const when = new Date(Date.now() - LOST_MS - 1000).toISOString();
			await keeperOf(await inner.get(Holds, {})).lost(
				`tool ${backendOf(backend.address)} files ${run.dir}/outputs/stacked_rgb`,
				inner,
				when,
			);
		}, context);
		await browser.click("[data-order=solve]");
		await says("[data-obstacle=unclear]", "nachdem eine Person das geprüft hat");
		await browser.click("[data-unclear-look]");
		await says("[data-unclear-confirm]", "Letzte Jobs dieser Art");
		assert.equal(await count("[data-unclear-log]"), 0, "a tool has no run's log");
		await shot("unclear");
		await browser.click("[data-unclear-confirm] [data-things-confirm-go]");
		// Looked at anew at once: it could be sent now, and isn't.
		await shows("[data-tool-confirm=solve]");
		await shows("[data-job=solve][data-job-state=freed]");
		assert.equal(orders().length, 1);
		clean();
	});

	it("show an Editor how they stand, without a way to run one", async () => {
		const browser = await open({ role: "editor" });
		await browser.click("[data-view=tools]");
		await shows("[data-tools-who]");
		assert.equal(await count("[data-tools] [data-order], [data-look], [data-choose]"), 0);
		await fill("image", "/made-up/a.fits");
		await browser.wait(`${find("[data-field=image]")}.value === "/made-up/a.fits"`);
		assert.deepEqual(backend.posts, []);
		clean();
	});
});

describe("the tools on a phone", { skip: BROWSER_SKIP }, () => {
	it("fit 390 px, with the sheet that asks", async () => {
		const browser = await open({ viewport: { ...PHONE, width: 390 } });
		await browser.click("[data-card=tools]");
		const image = `${run.dir}/outputs/stacked_rgb.fits`;
		await browser.click("[data-tool-part=picture]");
		await fill("image", image);
		await browser.click("[data-tool-part=start]");
		await browser.wait(`${find("[data-order=solve]")}?.disabled === false`);
		assert.equal(await isWide(), false);
		await browser.click("[data-order=solve]");
		await shows(GO);
		await shot("phone-confirm");
		await browser.click("[data-agree=intoRun]");
		await browser.click(GO);
		await shows("[data-job=solve][data-job-state=running]");
		solvedJob(image);
		await shows("[data-solution]");
		assert.equal(await isWide(), false);
		await shot("phone");
		for (const part of ["pcc", "stack"]) {
			await browser.click(`[data-tools-part=${part}]`);
			if (part === "pcc") await browser.click("[data-tool-part=values]");
			await shows(part === "pcc" ? "[data-values]" : "[data-field=lights_dir]");
			assert.equal(await isWide(), false, part);
		}
		await shot("phone-stack");
		clean();
	});
});
