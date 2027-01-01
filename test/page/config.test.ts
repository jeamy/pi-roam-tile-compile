// The config's ways back in a real browser: older versions, a template of one's own, and the run's config as text.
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
import { RESUME_SCHEMA } from "../fake-config.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const WIDE: Viewport = { ...DESKTOP, width: 1700, height: 1000 };
const SHARED = "/made-up/an_invented_folder_with_a_long_name_that_goes_on_and_on/config.yaml";
const OWN = "# the run's own\nbge:\n  method: auto\npcc:\n  k_max: 3.5\n";

let backend: FakeBackend;
let run: FakeRun;
let page: OpenedPage | undefined;
beforeEach(async () => {
	run = finishedRun("night-1");
	run.events = JSON.parse(JSON.stringify(run.events).replaceAll("2030-", "2020-"));
	run.modified = run.modified.replace("2030-", "2020-");
	run.config = OWN;
	run.versions = [
		{ revision_id: "cfg_1", created_at: "2020-01-05T10:00:00Z", source: "run_start", config: "pcc:\n  k_max: 2\n" },
	];
	backend = await FakeBackend.start(run);
	backend.schema = RESUME_SCHEMA;
	backend.versions = [
		{
			...{ revision_id: "cfg_a", path: SHARED, source: "found_on_disk", created_at: "2020-01-04T09:00:00Z" },
			config: "pcc:\n  k_max: 1.5\n",
		},
	];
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
const set = (selector: string, value: string) =>
	page!.browser.evaluate(
		`(() => { const e = ${find(selector)}; const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement : e instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event(e instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); })()`,
	);
const sideways = () =>
	page!.browser.evaluate<boolean>(
		`(() => { const e = ${find("[data-large]")}; return e.scrollWidth > e.clientWidth || document.documentElement.scrollWidth > innerWidth; })()`,
	);
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `tile-compile-config-${name}.png`));
}

for (const [device, viewport] of [
	["desktop", WIDE],
	["phone", { ...PHONE, width: 390 }],
] as const) {
	describe(`the config's ways back on a ${device}`, { skip: BROWSER_SKIP }, () => {
		const parameters = async () => {
			const { browser } = page!;
			if (device === "desktop") await browser.click("[data-view=parameters]");
			else {
				await browser.click("[data-card=parameters]");
				await browser.click("[data-large] [data-more-values] summary");
			}
			await shows("[data-large] [data-versions]");
		};

		it("loads an older version as changes and keeps the draft as a template", async () => {
			const browser = await open({ viewport });
			await parameters();
			await browser.click("[data-large] [data-show-versions]");
			await says("[data-large] [data-version=cfg_a]", "found in the file");
			await browser.click("[data-large] [data-version=cfg_a] button");
			await says("[data-large] [data-versions]", "taken in");
			await set("[data-large] [data-template-name]", "Wide");
			// The list of changes has grown: a press before it is laid out would fall beside the button.
			await browser.wait(`${find("[data-large] [data-template-save]")}.disabled === false`);
			await browser.evaluate(
				`new Promise((done) => { const e = ${find("[data-large] [data-template-save]")}; e.scrollIntoView({ block: "center" }); requestAnimationFrame(() => requestAnimationFrame(done)); })`,
			);
			await browser.click("[data-large] [data-template-save]");
			await shows("[data-template-replace]");
			await browser.click("[data-template-replace] [data-things-confirm-go]");
			await says("[data-large] [data-template]", "Saved:");
			assert.equal(await sideways(), false);
			await shot(`versions-${device}`);
			assert.ok(
				backend.posts.every(({ path, body }) => path !== "/api/config/save" || typeof body.path === "string"),
			);
			clean();
		});

		it("resumes with the run's config written by hand, from one of its versions", async () => {
			const browser = await open({ viewport });
			if (device === "desktop") await browser.click("[data-view=monitor]");
			else await browser.click("[data-card=monitor]");
			await browser.click("[data-large] [data-phase=PCC] [data-entry=yes]");
			await browser.click("[data-edit-text]");
			await shows("[data-run-version] option[value=cfg_1]");
			await set("[data-run-version]", "cfg_1");
			await browser.wait(`${find("[data-text]")}.value.includes("k_max: 2")`);
			await set("[data-text]", OWN.replace("k_max: 3.5", "k_max: 2.5"));
			await browser.click("[data-check-text]");
			await shows("[data-resume=ready]");
			await says("[data-text-changes]", "3.5 → 2.5");
			assert.equal(await sideways(), false);
			await shot(`text-${device}`);
			await browser.click("[data-resume-go]");
			await browser.click("[data-resume-confirm] [data-things-confirm-go]");
			while (backend.resumes.length === 0) await new Promise((done) => setTimeout(done, 20));
			assert.equal(backend.resumes[0]?.body.config_yaml, OWN.replace("k_max: 3.5", "k_max: 2.5"));
			clean();
		});
	});
}
