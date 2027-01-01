// A run's files, its log, where it came from and the reports of two runs, in a real browser.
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
import { FakeBackend, type FakeRun, finishedRun } from "../fake-backend.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
/** As large as a picture of a run, and no multiple of what is read at once. */
const BIG = 100 * 1024 * 1024 + 7;
const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };

let backend: FakeBackend;
let run: FakeRun;
let page: OpenedPage | undefined;
beforeEach(async () => {
	run = finishedRun("night-1");
	Object.assign(run.files, {
		"outputs/stacked.fits": "x".repeat(BIG),
		"logs/an_invented_log_with_a_long_name_that_goes_on_and_on.jsonl": { one: 1 },
	});
	const other = finishedRun("night-2", { day: 4 });
	for (const one of [run, other]) one.files["artifacts/report.html"] = "<h1>an invented report</h1>";
	run.origin = { source: "mcp", aktionen: [{ aktion: "start_run", source: "mcp", zeit: "2030-01-05T20:00:00Z" }] };
	backend = await FakeBackend.start(run, other);
	backend.sizes.set("outputs/stacked.fits", BIG);
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

type Look = { viewport?: Viewport; role?: "editor" | "admin"; language?: string };
async function open({ viewport = WIDE, role = "admin", language = "en-GB" }: Look = {}) {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport,
			colorScheme: "light",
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
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
	await opened.open(targetPath([pi], { kind: "thing", workspace: pi, thing: table }));
	await shows("[data-tile-compile]");
	await browser.evaluate('document.querySelector("[data-show-all]")?.click()');
	return browser;
}
const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
const says = (selector: string, text: string) =>
	page!.browser.wait(`(${find(selector)}?.textContent ?? "").includes(${JSON.stringify(text)})`);
const sideways = () =>
	page!.browser.evaluate<boolean>(
		`(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
	);
// What loads late moves the page: a press is aimed once it has come to rest.
const press = async (selector: string) => {
	await shows(selector);
	await page!.browser.evaluate(
		`new Promise((done) => { let was = ""; let same = 0; const look = () => { const e = ${find(selector)}; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); const now = r.x + " " + r.y; same = now === was ? same + 1 : 0; was = now; if (same > 10) done(); else requestAnimationFrame(look); }; look(); })`,
	);
	await page!.browser.click(selector);
};
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-run-${name}.png`));
}

for (const [device, viewport] of [
	["desktop", WIDE],
	["phone", { ...PHONE, width: 390 }],
] as const) {
	describe(`what a run left, on a ${device}`, { skip: BROWSER_SKIP }, () => {
		const view = async (name: string) => {
			if (device === "desktop") await page!.browser.click(`[data-view=${name}]`);
			else await page!.browser.click(`[data-card=${name}]`);
		};

		it("lists the run's files and opens its folder on this machine", async () => {
			const browser = await open({ viewport });
			await view("statistics");
			await shows("[data-large] [data-files-show]");
			await press("[data-large] [data-files-show]");
			await shows("[data-large] [data-file]");
			await press("[data-large] [data-open-folder]");
			await says("[data-large] [data-run-files]", "was opened");
			assert.equal(backend.posts.at(-1)?.path, "/api/fs/open");
			assert.equal(await sideways(), false);
			await browser.evaluate(`${find("[data-large] [data-run-files]")}.scrollIntoView()`);
			await shot(`files-${device}`);
			await browser.evaluate(
				`(() => { window.saved = []; HTMLAnchorElement.prototype.click = function () { window.saved.push(this.href); }; })()`,
			);
			await press('[data-large] [data-file="outputs/stacked.fits"] button:last-of-type');
			await browser.wait("window.saved.length === 1");
			const url = await browser.evaluate<string>("window.saved[0]");
			const got = await browser.evaluate<string>(
				`fetch(${JSON.stringify(url)}).then(async (r) => r.status + " " + r.headers.get("content-length") + " " + (await r.arrayBuffer()).byteLength)`,
			);
			assert.equal(got, `200 ${BIG} ${BIG}`);
			clean();
		});

		it("saves the run's log and shows all its lines", async () => {
			const browser = await open({ viewport });
			await view("protocol");
			await shows("[data-large] [data-log-save]");
			await browser.evaluate(
				`(() => { window.saved = []; const press = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.saved.push(this.href); }; })()`,
			);
			await press("[data-large] [data-log-save]");
			await browser.wait("window.saved.length === 1");
			const url = await browser.evaluate<string>("window.saved[0]");
			const text = await browser.evaluate<string>(
				`fetch(${JSON.stringify(url)}).then(async (r) => r.status + " " + r.headers.get("content-disposition") + "\\n" + (await r.text()))`,
			);
			assert.match(text, /^200 attachment.*log\.jsonl[\s\S]*run_end/);
			assert.equal(await sideways(), false);
			await shot(`log-${device}`);
			clean();
		});

		it("marks what the AI or MCP started, and opens the report of either compared run", async () => {
			const browser = await open({ viewport });
			await view("runs");
			await says("[data-large] [data-run=night-1] [data-origin]", "MCP");
			await press("[data-large] [data-run=night-1] input");
			await press("[data-large] [data-run=night-2] input");
			await press("[data-large] [data-compare-runs]");
			await shows("[data-large] [data-compared-report=night-2]");
			await shows("[data-large] [data-origin-actions]");
			assert.equal(await sideways(), false);
			await browser.evaluate(`${find("[data-large] [data-comparison]")}.scrollIntoView()`);
			await shot(`compare-${device}`);
			await browser.evaluate(
				`(() => { window.went = []; window.open = () => ({ location: { replace: (u) => window.went.push(u) }, close() {} }); })()`,
			);
			await press("[data-large] [data-compared-report=night-2]");
			await browser.wait("window.went.length === 1");
			const url = await browser.evaluate<string>("window.went[0]");
			const text = await browser.evaluate<string>(`fetch(${JSON.stringify(url)}).then((r) => r.text())`);
			assert.match(text, /an invented report/);
			clean();
		});
	});
}
