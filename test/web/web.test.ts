// The web interface in a real browser, as built by `npm run build:web`, without any Pi: two browsers are two devices.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP, Browser, DESKTOP, PHONE, SHOTS, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { FakeBackend, type FakeRun, finishedRun, withStacking } from "../fake-backend.ts";
import { Site } from "./site.ts";

let run: FakeRun;
let backend: FakeBackend;
let site: Site;
const pages: Browser[] = [];

beforeEach(async () => {
	run = withStacking(finishedRun("night-2", { day: 7 }));
	backend = await FakeBackend.start(run, finishedRun("night-1"));
	site = await Site.start(backend);
});
afterEach(async () => {
	for (const page of pages.splice(0)) await page.close();
	await site.down();
	await backend.down();
});

const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
/** A browser of its own at `view`, as on another device. */
async function device(view = "", viewport: Viewport = DESKTOP, address = site.address) {
	const browser = await Browser.start();
	pages.push(browser);
	await browser.size(viewport);
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "de-DE" });
	await browser.open(`${address}#/${view}`);
	const shows = (selector: string) => browser.wait(`${find(selector)} !== null`);
	const gone = (selector: string) => browser.wait(`${find(selector)} === null`);
	const says = (selector: string, text: string) =>
		browser.wait(`(${find(selector)}?.textContent ?? "").includes(${JSON.stringify(text)})`);
	const shot = async (name: string) => {
		await mkdir(SHOTS, { recursive: true });
		await browser.screenshot(join(SHOTS, `tile-compile-web-${name}.png`));
	};
	const count = (selector: string) =>
		browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
	await shows("[data-tile-compile]");
	return { browser, shows, gone, says, shot, count };
}
type Device = Awaited<ReturnType<typeof device>>;

/** Opens what resumes the run from PCC, up to the question. */
async function ask({ browser, shows }: Device) {
	await shows("[data-large=monitor] [data-entry=yes]");
	await browser.click("[data-large=monitor] [data-phase=PCC] [data-entry=yes]");
	await shows("[data-resume=ready]");
	await browser.click("[data-resume-go]");
	await browser.settled("[data-resume-confirm]");
}
/** Opens the question before the shown run is deleted, once nothing moves the button any more. */
async function askDelete({ browser }: Device) {
	await browser.wait("[...document.images].some((one) => one.naturalWidth > 0)");
	await browser.click("[data-delete]");
	await browser.settled("[data-delete-confirm]");
}
const GO = "[data-resume-confirm] [data-confirm]";
const holds = () => [...site.values.keys()].filter((name) => name.startsWith("hold."));

describe("the web interface", { skip: BROWSER_SKIP }, () => {
	it("shows the table below any path, in the reader's language, and only reads until something is done", async () => {
		await site.down();
		site = await Site.start(backend, "/some/where/");
		const { browser, says, shows, shot, count } = await device();
		await says("[data-tile=monitor]", "HYPERMETRIC_STRETCH");
		await says("[data-tile=statistics]", "75 px");
		await shows("[data-tile=protocol] [data-count]");
		assert.equal(await browser.evaluate("document.documentElement.lang"), "de");
		await shot("table");
		assert.deepEqual(site.written, []);
		assert.equal(await count("[data-read-only]"), 0);
		assert.deepEqual(browser.errors, []);
		assert.ok(!(await browser.evaluate<string>("document.body.innerText")).match(/\bPi\b|Plugin/));
		await browser.evaluate("location.hash = '#/statistics'");
		await says("[data-large=statistics]", "Vorgabe der Seite");
	});

	it("shows a run with its picture, and opens its report in a frame that may do nothing", async () => {
		run.files["artifacts/report.html"] = "<!doctype html><p id=told>made up</p><script>document.title='ran'</script>";
		const { browser, shows, shot } = await device("monitor");
		await shows("[data-large=monitor] [data-phase=PCC]");
		await browser.wait("[...document.images].some((one) => one.src.startsWith('blob:') && one.naturalWidth > 0)");
		await shot("monitor");
		// What the press opens, in this page: a test's window can't look into another.
		await browser.evaluate(
			`window.open = () => ({ location: { replace: (to) => { window.opened = to; } }, close() {} }); location.hash = "#/statistics"`,
		);
		await shows("[data-report]");
		await browser.click("[data-report]");
		await browser.wait("window.opened !== undefined");
		const report = await browser.evaluate<string>("fetch(window.opened).then((one) => one.text())");
		assert.match(report, /<iframe sandbox srcdoc="/);
		await browser.evaluate("location.href = window.opened");
		await browser.wait("document.querySelector('iframe') !== null");
		await shot("report");
		assert.notEqual(await browser.evaluate("document.title"), "ran");
	});

	it("is reached by the address of before too, at the view that one names, and leaves the backend its help texts", async () => {
		const old = site.address.replace(/ui\/$/, "v4/");
		const { browser, shows } = await device("monitor", DESKTOP, old);
		await shows("[data-large=monitor]");
		assert.equal(await browser.evaluate("location.href"), `${site.address}#/monitor`);
		for (let n = 0; n < 100 && !backend.asked.some((one) => one.includes("/ui/i18n/")); n += 1)
			await new Promise((done) => setTimeout(done, 50));
		assert.ok(backend.asked.some((one) => one.includes("/ui/i18n/")));
		assert.ok(!existsSync(new URL("../../dist/web/i18n", import.meta.url)));
		assert.deepEqual(browser.errors, []);
	});

	it("can be put on a home screen below any path, with its own sign", async () => {
		await site.down();
		site = await Site.start(backend, "/some/where/");
		const { browser } = await device();
		const said = await browser.call("Page.getAppManifest", {});
		const { url, errors, data } = said as { url: string; errors: unknown[]; data: string };
		assert.deepEqual([url, errors], [`${site.address}manifest.webmanifest`, []]);
		const { icons, start_url } = JSON.parse(data) as { icons: { src: string; sizes: string }[]; start_url: string };
		assert.equal(new URL(start_url, url).href, site.address);
		const touch = await browser.evaluate<string>("document.querySelector('link[rel=apple-touch-icon]').href");
		for (const [src, sizes] of [...icons.map((one) => [one.src, one.sizes] as const), [touch, "180x180"] as const]) {
			const size = await browser.evaluate(
				`new Promise((done) => { const i = new Image(); i.onload = () => done(i.naturalWidth + "x" + i.naturalHeight); i.onerror = () => done("none"); i.src = ${JSON.stringify(new URL(src, url).href)}; })`,
			);
			assert.equal(size, sizes, src);
		}
		assert.deepEqual(browser.errors, []);
	});

	it("gives a run's files: shown ones in the page, a large picture straight from the backend", async () => {
		run.files["artifacts/notes.txt"] = "made up";
		const { browser, shows, says, shot } = await device("statistics");
		await shows("[data-files-show]");
		await shows("[data-open-folder]");
		await browser.evaluate(
			`HTMLAnchorElement.prototype.click = function () { window.saved = [this.href, this.download]; };
			window.open = () => ({ location: { replace: (to) => { window.opened = to; } }, close() {} })`,
		);
		await browser.click("[data-files-show]");
		await says("[data-run-files]", ".fits");
		await shot("files");
		await browser.evaluate(`${find("[data-file$='.fits'] [data-file-get]")}.click()`);
		await browser.wait("window.saved !== undefined");
		const [address] = await browser.evaluate<[string, string]>("window.saved");
		assert.match(address, /\/api\/runs\/b64_[^/]+\/artifacts\/raw\/.+\.fits\?run_dir=/);
		await browser.evaluate(`${find("[data-file$='notes.txt'] [data-file-get]")}.click()`);
		await browser.wait("window.opened?.startsWith('blob:')");
		assert.deepEqual(site.written, []);
	});

	for (const [name, viewport] of [
		["desk", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`keeps the look and the language chosen on this device (${name})`, async () => {
			const { browser, shows, says, shot } = await device("", viewport);
			await shows("[data-page-menu]");
			const dark = () => browser.evaluate<boolean>("matchMedia('(prefers-color-scheme: dark)').matches");
			const ground = () => browser.evaluate<string>("getComputedStyle(document.body).backgroundColor");
			const before = await ground();
			await browser.click("[data-page-menu]");
			await browser.wait(`${find("[data-page-settings]")}.matches(":popover-open")`);
			await browser.click(`[data-page-settings] [data-choose=${(await dark()) ? "light" : "dark"}]`);
			await browser.wait(`getComputedStyle(document.body).backgroundColor !== ${JSON.stringify(before)}`);
			await shot(`settings-${name}`);
			const chosen = await ground();
			await browser.click("[data-page-settings] [data-choose=en]");
			await says("[data-page-settings]", "Language");
			await browser.reload();
			await shows("[data-page-menu]");
			assert.deepEqual([await ground(), await browser.evaluate("document.documentElement.lang")], [chosen, "en"]);
			await browser.click("[data-page-menu]");
			for (const fieldset of [1, 2]) {
				await browser.click(`[data-page-settings] fieldset:nth-of-type(${fieldset}) [data-choose=device]`);
			}
			await says("[data-page-settings]", "Sprache");
			assert.equal(await ground(), before);
			assert.deepEqual(
				await browser.evaluate("Object.keys(localStorage).filter((key) => /look|lang/.test(key))"),
				[],
			);
			assert.deepEqual(site.written, []);
			assert.deepEqual(browser.errors, []);
		});
	}

	it("writes nothing and ends nothing by looking at a picture that is edited elsewhere", async () => {
		const one = await device("editor");
		await one.browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
		await one.browser.click("[data-editor-open]");
		await one.shows("[data-viewer] img[data-loaded]");
		const press = async (command: string, steps: number) => {
			await one.browser.click(`[data-command=${command}]`);
			await one.browser.wait(`${find("[data-apply]")}?.disabled === false`);
			await one.browser.click("[data-apply]");
			await one.shows(`[data-steps='${steps}']`);
		};
		await press("invert", 1);
		const [puts, posts] = [site.written.length, backend.posts.length];
		const two = await device("editor");
		await two.shows("[data-viewer] img[data-loaded]");
		await two.shows("[data-steps='1']");
		await new Promise((done) => setTimeout(done, 1500));
		await two.browser.reload();
		await two.shows("[data-viewer] img[data-loaded]");
		await new Promise((done) => setTimeout(done, 1500));
		assert.deepEqual(site.written.slice(puts), []);
		assert.equal(backend.posts.length, posts);
		await press("invert", 2);
		await two.browser.evaluate("location.href = 'about:blank'");
		await new Promise((done) => setTimeout(done, 500));
		await press("invert", 3);
		assert.equal(backend.editor.sessions.size, 1, "the session goes on");
	});

	describe("the live editor on two devices", () => {
		type Kept = { readonly steps: readonly unknown[]; readonly redo: readonly unknown[]; readonly session: string };
		const kept = () => (site.values.get("table.editor")!.value as { readonly value: Kept }).value;
		async function begun() {
			const it = await device("editor");
			await it.browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
			await it.browser.click("[data-editor-open]");
			await it.shows("[data-viewer] img[data-loaded]");
			return it;
		}
		async function press({ browser, shows }: Device, command: string, steps: number) {
			await browser.click(`[data-command=${command}]`);
			await browser.wait(`${find("[data-apply]")}?.disabled === false`);
			await browser.click("[data-apply]");
			await shows(`[data-steps='${steps}']`);
		}
		const picture = ({ browser }: Device) =>
			browser.evaluate<string>(
				`(async () => { const i = ${find("[data-viewer] img[data-loaded]")}; const c = document.createElement("canvas"); c.width = c.height = 8; c.getContext("2d").drawImage(i, 0, 0, 8, 8); return [...c.getContext("2d").getImageData(0, 0, 8, 8).data].join(); })()`,
			);

		it("shows the steps, the picture and what was taken back as they come from the other one", async () => {
			const one = await begun();
			await press(one, "invert", 1);
			const two = await device("editor", PHONE);
			await two.shows("[data-steps='1']");
			await two.shows("[data-viewer] img[data-loaded]");
			const before = await picture(two);
			await press(one, "invert", 2);
			await two.shows("[data-steps='2']");
			await one.browser.click("[data-undo-step]");
			await two.shows("[data-steps='1']");
			await one.browser.click("[data-undo-step]");
			await two.shows("[data-steps='0']");
			await two.browser.wait(`${find("[data-viewer] img[data-loaded]")} !== null`);
			assert.notEqual(await picture(two), before);
			assert.equal(backend.editor.sessions.size, 1);
		});

		it("lets one device edit at a time: the other looks on, and goes on here at a press", async () => {
			const one = await begun();
			await press(one, "invert", 1);
			const two = await device("editor", PHONE);
			await two.shows("[data-take-over]");
			await two.says("[data-note=elsewhere]", "woanders bearbeitet (Linux)");
			assert.equal(await two.count("[data-apply], [data-command], [data-undo-step], [data-editor-close]"), 0);
			await two.shot("elsewhere-phone");
			await two.browser.click("[data-take-over]");
			await two.shows("[data-command=invert]");
			await one.shows("[data-take-over]");
			assert.equal(await one.count("[data-command], [data-undo-step], [data-editor-close]"), 0);
			await one.shot("elsewhere-desktop");
			await press(two, "invert", 2);
			await one.shows("[data-steps='2']");
			// A reload leaves the seat where it is.
			await two.browser.reload();
			await two.shows("[data-command=invert]");
			await one.browser.click("[data-take-over]");
			await one.shows("[data-command=invert]");
			await press(one, "invert", 3);
			await two.shows("[data-steps='3']");
			await one.browser.click("[data-editor-close]");
			await two.shows("[data-editor=paused] [data-editor-open]");
			assert.equal(kept().steps.length, 3);
			assert.equal(backend.editor.saved.get("night-2")?.steps.length, 3);
			assert.equal(backend.editor.sessions.size, 0);
			await two.browser.click("[data-editor-open]");
			await one.shows("[data-take-over]");
			assert.deepEqual([...one.browser.errors, ...two.browser.errors], []);
		});

		it("loses no step when it is taken over while one is computed", async () => {
			const one = await begun();
			await press(one, "invert", 1);
			const two = await device("editor");
			await two.shows("[data-take-over]");
			const go = Promise.withResolvers<void>();
			let waits = false;
			backend.hold = (path) => {
				if (!path.endsWith("/reapply") || waits) return undefined;
				waits = true;
				return go.promise;
			};
			await one.browser.click("[data-command=invert]");
			await one.browser.wait(`${find("[data-apply]")}?.disabled === false`);
			await one.browser.click("[data-apply]");
			while (!waits) await new Promise((done) => setTimeout(done, 20));
			await two.browser.click("[data-take-over]");
			await two.shows("[data-command=invert]");
			go.resolve();
			await two.shows("[data-steps='2']");
			await one.shows("[data-steps='2']");
			await press(two, "invert", 3);
			await one.shows("[data-steps='3']");
			assert.equal(kept().steps.length, 3);
			assert.equal(backend.editor.saved.get("night-2")?.steps.length, 3);
		});

		it("writes nothing over newer steps that it has not heard of yet", async () => {
			const one = await begun();
			await press(one, "invert", 1);
			// No news reaches the pages: as when a phone slept.
			site.isSilent = true;
			const two = await device("editor");
			await two.browser.click("[data-take-over]");
			await two.shows("[data-command=invert]");
			await press(two, "invert", 2);
			await one.shows("[data-steps='1']");
			await one.browser.click("[data-editor-close]");
			await one.shows("[data-steps='2']");
			await one.shows("[data-take-over]");
			assert.equal(kept().steps.length, 2);
			assert.equal(backend.editor.sessions.size, 1, "the session of the other device goes on");
			await press(two, "invert", 3);
		});
	});

	it("shows before and after of a cut picture on every device, and the result while the steps wait", async () => {
		backend.drawsResults = true;
		const one = await device("editor");
		await one.browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
		await one.browser.click("[data-editor-open]");
		await one.shows("[data-viewer] img[data-loaded]");
		for (const [n, command] of ["crop", "invert"].entries()) {
			await one.browser.click(`[data-command=${command}]`);
			await one.browser.wait(`${find("[data-apply]")}?.disabled === false`);
			await one.browser.click("[data-apply]");
			await one.shows(`[data-steps='${n + 1}']`);
		}
		for (const [name, view] of [
			["desktop", DESKTOP],
			["phone", { ...PHONE, width: 360 }],
		] as const) {
			const two = await device("editor", view);
			await two.browser.wait(`${find("[data-compare=split]")}?.disabled === false`);
			// In sight without being scrolled to, and not covered.
			assert.ok(
				await two.browser.evaluate<boolean>(
					`(() => { const b = ${find("[data-compare=split]")}; const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [r.left + 4, r.right - 4].every((x) => b.contains(document.elementFromPoint(x, r.top + r.height / 2))); })()`,
				),
			);
			await two.browser.click("[data-compare=split]");
			await two.shows("[data-half] img");
			await two.shows("[data-split-line]");
			const [full, part] = await two.browser.evaluate<[number, number]>(
				`[${find("[data-half] img")}.getBoundingClientRect().width, ${find("[data-half]")}.getBoundingClientRect().width]`,
			);
			assert.ok(Math.abs(part / full - 0.9) < 0.005, `${part} of ${full}`);
			await two.shot(`before-after-${name}`);
		}
		backend.editor.forget();
		for (const [name, view] of [
			["desktop", DESKTOP],
			["phone", PHONE],
		] as const) {
			const later = await device("editor", view);
			await later.says("[data-result-shown]", "noch ohne deine 2 Schritte");
			await later.shows("[data-shown] img");
			await later.shot(`result-${name}`);
		}
	});

	it("takes in what another device changes in the lights and the draft, and loses neither's own", async () => {
		const [one, two] = [await device(), await device()];
		const fill = async ({ browser, shows }: Device, field: string, text: string) => {
			await shows(`[data-field="${field}"]`);
			await browser.evaluate(`(() => { const e = ${find(`[data-field="${field}"]`)}; e.focus(); e.select(); })()`);
			await browser.call("Input.insertText", { text });
			await browser.enter();
		};
		const has = ({ browser }: Device, field: string, text: string) =>
			browser.wait(`${find(`[data-field="${field}"]`)}?.value === ${JSON.stringify(text)}`);
		site.isSilent = true;
		await fill(one, "input", "/made-up/lights");
		await fill(one, "pcc.k_max", "2,5");
		await has(one, "pcc.k_max", "2.5");
		// The other one has heard of none of it.
		await fill(two, "object", "M 31");
		await fill(two, "registration.star_topk", "120");
		await has(two, "input", "/made-up/lights");
		await has(two, "pcc.k_max", "2.5");
		site.isSilent = false;
		await fill(two, "framesMin", "20");
		await fill(two, "registration.reject_cc_min_abs", "0.3");
		await has(one, "object", "M 31");
		await has(one, "registration.star_topk", "120");
		await has(one, "input", "/made-up/lights");
		await has(one, "pcc.k_max", "2.5");
	});

	it("puts the tiles in order for the window by itself, stores none of it, and leaves them once one was moved", async () => {
		const { browser, shows } = await device();
		const look = () =>
			browser.evaluate<{ out: number; wide: number; at: string }>(
				`(() => { const s = ${find("[data-stage]")}.getBoundingClientRect(); const all = [...document.querySelectorAll("[data-stage] [data-tile]")]; const out = all.filter((e) => { const r = e.getBoundingClientRect(); return r.left < s.left || r.right > s.right || r.top < s.top || r.bottom > s.bottom; }).length; return { out, wide: all[0].getBoundingClientRect().width, at: all.map((e) => e.style.left + " " + e.style.top).join() }; })()`,
			);
		await shows("[data-measured]");
		await new Promise((done) => setTimeout(done, 1500));
		const first = await look();
		await browser.size({ ...DESKTOP, width: 2560, height: 1080 });
		await new Promise((done) => setTimeout(done, 600));
		const wide = await look();
		assert.deepEqual([first.out, wide.out], [0, 0]);
		assert.ok(wide.wide > first.wide && wide.at !== first.at);
		assert.deepEqual(site.written, []);
		// By keys, from where the page put it: all the others stay.
		await browser.evaluate(`${find("[data-tile=runs] [data-grip]")}.focus()`);
		for (const type of ["keyDown", "keyUp"])
			await browser.call("Input.dispatchKeyEvent", { type, key: "ArrowDown", windowsVirtualKeyCode: 40 });
		await browser.wait("true");
		for (let n = 0; n < 50 && site.written.length === 0; n += 1) await new Promise((done) => setTimeout(done, 50));
		assert.deepEqual(site.written, ["PUT /api/app/state/v4/table.layout"]);
		const moved = (await look()).at;
		const differ = moved.split(",").filter((one, n) => one !== wide.at.split(",")[n]);
		assert.equal(differ.length, 1);
		await browser.size(DESKTOP);
		await browser.reload();
		await shows("[data-measured]");
		await new Promise((done) => setTimeout(done, 1500));
		const later = await look();
		assert.deepEqual([later.out, later.at], [0, moved]);
		assert.equal(site.written.length, 1);
	});

	it("keeps what is arranged for every device, over a reload too", async () => {
		const one = await device();
		const two = await device();
		await one.shows("[data-tile=ai]");
		const folded = "[data-tile=runs] [data-fold]";
		const before = await two.browser.evaluate<string>(`${find("[data-tile=runs]")}.style.cssText`);
		await one.browser.evaluate(`${find("[data-tile=runs]")}.scrollIntoView?.()`);
		await one.browser.evaluate("document.querySelector('[data-show-all]')?.click()");
		await one.browser.settled("[data-tile=runs] [data-head]");
		const head = await one.browser.box("[data-tile=runs] [data-head]");
		await one.browser.drag("[data-tile=runs] [data-head]", head.x + head.width / 2 + 60, head.y + 90);
		await two.browser.wait(`${find("[data-tile=runs]")}.style.cssText !== ${JSON.stringify(before)}`);
		const now = await two.browser.evaluate<string>(`${find("[data-tile=runs]")}.style.cssText`);
		await two.browser.reload();
		await two.browser.wait(`${find("[data-tile=runs]")}?.style.cssText === ${JSON.stringify(now)}`);
		assert.ok(site.values.has("table.layout"));
		assert.equal(await one.count(folded), await two.count(folded));
	});

	it("resumes a run once when two devices press at the same moment", async () => {
		const [one, two] = [await device("monitor"), await device("monitor")];
		await ask(one);
		await ask(two);
		await one.shot("confirm");
		await Promise.all([one, two].map(({ browser }) => browser.evaluate(`${find(GO)}.click()`)));
		const sent = () => backend.resumes.length;
		await Promise.race([one, two].map(({ shows }) => shows("[data-large=monitor] [data-stop]")));
		// Whoever wasn't first is told so, and its question stays.
		await Promise.any([one, two].map(({ shows }) => shows("[data-resume-confirm] [role=alert], [data-resume-said]")));
		assert.equal(sent(), 1);
		await one.browser.wait("true");
		assert.equal(site.carried.filter((path) => path.endsWith("/resume")).length, 1);
	});

	it("starts a run once when two devices press at the same moment", async () => {
		backend.folders["/made-up/lights"] = Array.from({ length: 40 }, (_, at) => ({
			...{ name: `light_${at}.fits`, type: "file" },
		}));
		site.values.set("table.lights", {
			version: 1,
			value: {
				v: 2,
				value: {
					input: "/made-up/lights",
					runsDir: "/made-up",
					runName: "",
					object: "",
					framesMin: 30,
					filters: [],
				},
			},
		});
		// By another name each: as a phone reaches the machine by its address in the network.
		const other = site.address.replace("127.0.0.1", "localhost");
		const [one, two] = [await device("start"), await device("start", DESKTOP, other)];
		for (const { browser } of [one, two])
			await browser.wait(`${find("[data-start=ready]")} !== null && ${find("[data-start-go]")}?.disabled === false`);
		await one.shot("start");
		for (const { browser } of [one, two]) {
			await browser.click("[data-start-go]");
			await browser.settled("[data-start-confirm]");
		}
		await Promise.all(
			[one, two].map(({ browser }) => browser.evaluate(`${find("[data-start-confirm] [data-confirm]")}.click()`)),
		);
		await Promise.any([one, two].map(({ shows }) => shows("[data-large=monitor] [data-stop]")));
		await new Promise((resolve) => setTimeout(resolve, 1000));
		assert.equal(site.carried.filter((path) => path === "/api/runs/start").length, 1);
	});

	it("sends an order without an answer again under its number, and it is carried out once", async () => {
		let lost = 0;
		site.onOrder = () => (lost++ === 0 ? "lose" : "answer");
		const { browser, shows } = await device("monitor");
		await ask({ browser, shows } as Device);
		await browser.evaluate(`(() => { const go = ${find(GO)}; go.click(); go.click(); })()`);
		await shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.resumes.length, 1);
		assert.equal(site.written.filter((one) => one.endsWith("/resume")).length > 2, true, "it was sent again");
		assert.equal(site.orders.size, 1);
	});

	it("finds what was sent by a page that was closed before the answer", async () => {
		const go = Promise.withResolvers<void>();
		site.hold = () => go.promise;
		const first = await device("monitor");
		await ask(first);
		await first.browser.evaluate(`${find(GO)}.click()`);
		while (site.orders.size === 0) await new Promise((resolve) => setTimeout(resolve, 20));
		await first.browser.close();
		pages.splice(0);
		go.resolve();
		const second = await device("monitor");
		await second.shows("[data-large=monitor] [data-stop]");
		assert.equal(backend.resumes.length, 1);
		while (holds().length > 0) await new Promise((resolve) => setTimeout(resolve, 50));
	});

	it("leaves an order whose end nobody knows to a person, who frees it", async () => {
		site.onOrder = () => "end";
		const { browser, shows, gone, says, shot } = await device("monitor");
		await ask({ browser, shows } as Device);
		backend.onResume = "lose";
		await browser.evaluate(`${find(GO)}.click()`);
		await shows("[data-open-orders]");
		await browser.click("[data-open-orders] summary");
		await says("[data-open-orders]", "runs/night-2/resume");
		await shot("open-order");
		assert.equal(holds().length, 1);
		await browser.click("[data-open-orders] button");
		await browser.settled("[data-release]");
		await browser.click("[data-release] [data-confirm]");
		await gone("[data-open-orders]");
		assert.equal([...site.orders.values()][0]?.state, "released");
	});

	it("only looks at a backend that can't tell orders apart, and moves tiles for itself", async () => {
		site.features = [];
		const { browser, says, shows, count, shot } = await device();
		await shows("[data-read-only]");
		await says("[data-tile=monitor]", "HYPERMETRIC_STRETCH");
		await shot("read-only");
		const place = () => browser.evaluate<string>(`${find("[data-tile=runs]")}.style.cssText`);
		const before = await place();
		await browser.evaluate("document.querySelector('[data-show-all]')?.click()");
		await browser.settled("[data-tile=runs] [data-head]");
		const head = await browser.box("[data-tile=runs] [data-head]");
		await browser.drag("[data-tile=runs] [data-head]", head.x + head.width / 2 + 60, head.y + 90);
		await browser.wait(`${find("[data-tile=runs]")}.style.cssText !== ${JSON.stringify(before)}`);
		const now = await place();
		await browser.reload();
		await browser.wait(`${find("[data-tile=runs]")}?.style.cssText === ${JSON.stringify(now)}`);
		await browser.open(`${site.address}#/monitor`);
		await shows("[data-large=monitor] [data-phase=PCC]");
		assert.equal(await count("[data-delete], [data-start]"), 0);
		assert.deepEqual(site.written, []);
	});

	it("lets runs be deleted from anywhere, and folders be allowed on the machine alone", async () => {
		site.ownMachine = false;
		const it = await device("monitor");
		const { browser, shows, says } = it;
		await askDelete(it);
		await browser.type("[data-delete-confirm] input", "night-2");
		await browser.click("[data-delete-confirm] [data-confirm]");
		await says("[data-tile-compile]", "night-1");
		assert.deepEqual(
			backend.runs.map(({ id }) => id),
			["night-1"],
		);
		// The backend says who sits there, not the address: this one is the machine's own.
		await browser.open(`${site.address}#/statistics`);
		await shows("[data-files-show]");
		assert.equal(await browser.evaluate(`${find("[data-open-folder]")} === null`), true);
		await browser.open(`${site.address}#/ai`);
		await shows("[data-large=ai]");
		await browser.open(`${site.address}#/lights`);
		await shows("[data-large=lights]");
		assert.equal(await browser.evaluate(`${find("[data-grant]")} === null`), true);
	});

	it("follows the backend again after its connection died without a word", { timeout: 60_000 }, async () => {
		const { browser, shows } = await device();
		await shows("[data-tile=ai]");
		site.beats = false;
		const place = JSON.stringify(await browser.evaluate<string>(`${find("[data-tile=runs]")}.style.cssText`));
		await new Promise((resolve) => setTimeout(resolve, 16_000));
		site.beats = true;
		const other = await device();
		await other.browser.evaluate("document.querySelector('[data-show-all]')?.click()");
		await other.browser.settled("[data-tile=runs] [data-head]");
		const head = await other.browser.box("[data-tile=runs] [data-head]");
		await other.browser.drag("[data-tile=runs] [data-head]", head.x + head.width / 2 + 60, head.y + 90);
		await browser.wait(`${find("[data-tile=runs]")}.style.cssText !== ${place}`);
	});

	it("tells at once what went on while the device slept", { timeout: 60_000 }, async () => {
		const { browser, shows, gone } = await device("", PHONE);
		await shows("[data-card=ai]");
		await browser.evaluate("document.querySelector('[data-home=board]').click()");
		await shows("[data-tile=runs] [data-run=night-2]");
		const turns = (state: string) =>
			browser.evaluate(
				`(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "${state}" }); document.dispatchEvent(new Event("visibilitychange")); })()`,
			);
		const asked = () => backend.asked.filter((one) => one.startsWith("/api/runs?") || one === "/api/runs").length;
		await turns("hidden");
		site.silence();
		await new Promise((resolve) => setTimeout(resolve, 6500));
		const lists = asked();
		backend.runs.splice(1, 1);
		site.set("choice", null);
		await turns("visible");
		const since = Date.now();
		await gone("[data-tile=runs] [data-run=night-1]");
		assert.ok(
			Date.now() - since < 3000,
			`not with the next round: ${Date.now() - since} ms, ${asked() - lists} lists`,
		);
		assert.deepEqual(browser.errors, []);
	});
});

describe("a question of the web interface", { skip: BROWSER_SKIP }, () => {
	for (const [name, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`closes by Escape, Back, Cancel and a press beside it, and gives the focus back (${name})`, async () => {
			const it = await device("monitor", viewport);
			const { browser, gone, shot } = it;
			const open = async () => {
				await askDelete(it);
				assert.equal(
					await browser.evaluate(`${find("[data-delete-confirm]")}.contains(document.activeElement)`),
					true,
				);
			};
			const closed = async () => {
				await gone("[data-delete-confirm]");
				await browser.wait(`document.activeElement === ${find("[data-delete]")}`);
				assert.match(await browser.evaluate<string>("location.hash"), /monitor/);
			};
			await open();
			await shot(`question-${name}`);
			await browser.escape();
			await closed();
			await open();
			await browser.evaluate("history.back()");
			await closed();
			await open();
			await browser.click("[data-delete-confirm] [data-cancel]");
			await closed();
			await open();
			const at = { x: 8, y: 8, button: "left", clickCount: 1 };
			await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...at });
			await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at });
			await closed();
			// Nothing of it is left on the way back.
			await browser.evaluate("history.back()");
			await browser.wait("!location.hash.includes('monitor') || location.href === 'about:blank'").catch(() => {});
			assert.deepEqual(
				backend.posts.filter(({ path }) => path.endsWith("/delete")),
				[],
			);
		});
	}

	it("stays while what it asked for is under way, whatever is pressed", async () => {
		const go = Promise.withResolvers<void>();
		site.hold = () => go.promise;
		const it = await device("monitor");
		const { browser, gone, count } = it;
		await askDelete(it);
		await browser.type("[data-delete-confirm] input", "night-2");
		await browser.evaluate(
			`(() => { const go = ${find("[data-delete-confirm] [data-confirm]")}; go.click(); go.click(); })()`,
		);
		while (site.orders.size === 0) await new Promise((resolve) => setTimeout(resolve, 20));
		await browser.escape();
		await browser.escape();
		await browser.evaluate("history.back()");
		await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
		assert.equal(await count("[data-delete-confirm]"), 1);
		go.resolve();
		await gone("[data-delete-confirm]");
		assert.equal(site.carried.length, 1);
	});
});
