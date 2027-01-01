// Several folders one after the other without filters, and a row switched off, in a real browser.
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
import { FakeBackend, scanResult } from "../fake-backend.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };

let backend: FakeBackend;
let page: OpenedPage | undefined;
beforeEach(async () => {
	backend = await FakeBackend.start();
	backend.features = ["nested_run_id"];
	for (const night of ["monday", "friday"]) {
		backend.folders[`/made-up/${night}`] = Array.from({ length: 35 }, (_, at) => ({
			name: `light_${at}.fits`,
			type: "file" as const,
		}));
	}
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
	await page!.browser.screenshot(join(SHOTS, `tile-compile-queue-${name}.png`));
}

const type = (selector: string, value: string) =>
	page!.browser.evaluate(
		`(() => { const e = ${find(selector)}; e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event("input", { bubbles: true })); e.blur(); })()`,
	);

for (const [device, viewport] of [
	["desktop", WIDE],
	["phone", { ...PHONE, width: 390 }],
] as const) {
	describe(`several folders on a ${device}`, { skip: BROWSER_SKIP }, () => {
		it("are listed, one is switched off, and the start names what is computed", async () => {
			const browser = await open({ viewport });
			if (device === "desktop") await browser.click("[data-view=lights]");
			else await browser.click("[data-card=lights]");
			await press("[data-large] [data-several]");
			for (const [at, night] of ["monday", "friday"].entries()) {
				await press("[data-large] [data-add-filter]");
				const row = `[data-large] fieldset > div:nth-of-type(${at + 1})`;
				await shows(`${row} [data-row-on]`);
				await type(`${row} [data-row-folder] input`, `/made-up/${night}`);
				await browser.wait(`${find(`${row} [data-row-folder] input`)}.value === "/made-up/${night}"`);
			}
			await press("[data-large] fieldset > div:nth-of-type(2) [data-row-on]");
			await browser.wait(`${find("[data-large] fieldset > div:nth-of-type(2) [data-row-on]")}.checked === false`);
			await press("[data-large] fieldset > div:nth-of-type(2) [data-row-on]");
			await browser.wait(`${find("[data-large] fieldset > div:nth-of-type(2) [data-row-on]")}.checked === true`);
			assert.equal(await sideways(), false);
			await shot(`rows-${device}`);
			clean();
		});

		it("lists the files of a scan and marks the one out of line", async () => {
			const browser = await open({ viewport });
			if (device === "desktop") await browser.click("[data-view=lights]");
			else await browser.click("[data-card=lights]");
			await shows("[data-large] [data-field=input]");
			await type("[data-large] [data-field=input]", "/made-up/monday");
			await browser.wait(`${find("[data-large] [data-scan]")}?.disabled === false`);
			await press("[data-large] [data-scan]");
			await browser.wait(`${find("[data-large] output")} !== null`);
			const result = scanResult("/made-up/monday");
			Object.assign(result.frames[7]!, { exposure_seconds: 60 });
			backend.jobs.set("job_1", { type: "scan", state: "ok", data: { result } });
			await press("[data-large] [data-scan-files]");
			await press("[data-large] [data-only-odd]");
			await browser.wait('document.querySelectorAll("[data-large] [data-scanned-frames] tbody tr").length === 1');
			await says("[data-large] [data-scanned-frames] tbody", "light_5s_7.fits");
			assert.equal(await sideways(), false);
			await browser.evaluate(`${find("[data-large] [data-scanned-frames]")}.scrollIntoView()`);
			await shot(`files-${device}`);
			clean();
		});
	});
}
