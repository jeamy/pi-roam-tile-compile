// The steps that hold a picture, the tools and the AI's steps under a finger. Real touches, and what they come to.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	person,
	SHOTS,
	targetPath,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../../contract.ts";
import { actionCard, configCard } from "../fake-ai.ts";
import { FakeBackend, finishedRun } from "../fake-backend.ts";
import { installed } from "./installed.ts";

const PLUGIN = installed();
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

let backend: FakeBackend;
let page: OpenedPage | undefined;
beforeEach(async () => {
	backend = await FakeBackend.start(finishedRun("night-2", { day: 7 }), finishedRun("night-1"));
	process.env.TILE_COMPILE_ADDRESS = backend.address;
});
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	await backend.down();
	delete process.env.TILE_COMPILE_ADDRESS;
});

async function open(width: number, height: number, language = "en-GB", role: "admin" | "owner" = "admin") {
	const opened = await openPage(
		{
			plugins: [PLUGIN],
			viewport: { width, height, phone: true },
			as: async (server, ctx) => {
				if (role === "owner") return owner(server, ctx);
				const { pi } = await thingsStore(server.host, ctx);
				return person(server, { name: "Ann", in: [pi], role: "admin" }, ctx);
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
	return browser;
}
const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shows = (selector: string) => page!.browser.wait(`${find(selector)} !== null`);
const gone = (selector: string) => page!.browser.wait(`${find(selector)} === null`);
const says = (selector: string, text: string) =>
	page!.browser.wait(`(${find(selector)}?.textContent ?? "").includes(${JSON.stringify(text)})`);
async function shot(name: string) {
	await mkdir(SHOTS, { recursive: true });
	await page!.browser.screenshot(join(SHOTS, `steps-${name}.png`));
}
/** Where `selector`'s middle is, once it has stood still for ten frames. */
async function middle(selector: string): Promise<{ x: number; y: number }> {
	await shows(selector);
	return page!.browser.evaluate(
		`new Promise((done) => { ${find(selector)}.scrollIntoView({ block: "nearest", inline: "nearest" }); let last = ""; let same = 0; const look = () => { const r = ${find(selector)}?.getBoundingClientRect(); const now = r === undefined ? "" : [r.left, r.top, r.width].join(); same = now !== "" && now === last ? same + 1 : 0; last = now; if (same >= 10) done({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); else requestAnimationFrame(look); }; look(); })`,
	);
}
const touch = (type: string, at?: { readonly x: number; readonly y: number }) =>
	page!.browser.call("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [at] });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function tap(selector: string) {
	const at = await middle(selector);
	await touch("touchStart", at);
	await pause(50);
	await touch("touchEnd");
}
const clean = () => assert.deepEqual([page!.browser.errors, page!.server.errors], [[], []]);
/** One finger, or more, from some places to others. */
async function draw(from: readonly { x: number; y: number }[], to: readonly { x: number; y: number }[]) {
	const send = (type: string, touchPoints: readonly object[]) =>
		page!.browser.call("Input.dispatchTouchEvent", { type, touchPoints });
	const at = (part: number) =>
		from.map(({ x, y }, id) => ({ id, x: x + (to[id]!.x - x) * part, y: y + (to[id]!.y - y) * part }));
	for (let n = 1; n <= from.length; n += 1) await send("touchStart", at(0).slice(0, n));
	for (let n = 1; n <= 8; n += 1) await send("touchMove", at(n / 8));
	await pause(100);
	await send("touchEnd", []);
	await pause(250);
}
const box = (selector: string) => page!.browser.box(selector);
const number = (script: string) => page!.browser.evaluate<number>(script);
/** Every control in sight that is smaller than a finger. */
const small = () =>
	page!.browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-step-body] :is(button, select, textarea, summary)")].flatMap((e) => { const { width, height } = e.getBoundingClientRect(); return width === 0 || (width >= 43.5 && height >= 43.5) ? [] : [e.outerHTML.slice(0, 90) + " " + width + "x" + height]; })`,
	);
async function openEditor(width: number, height: number, language = "en-GB") {
	const browser = await open(width, height, language);
	await tap("[data-steps=result]");
	await tap("[data-step-tab=editor]");
	await browser.wait(`${find("[data-editor-open]")}?.disabled === false`);
	await tap("[data-editor-open]");
	await shows("[data-viewer] img[data-loaded]");
	return browser;
}

describe("the live editor under a finger", { skip: BROWSER_SKIP }, () => {
	it("has its picture pulled larger and zoomed by itself, and undo in sight", async () => {
		const browser = await openEditor(390, 844, "de-DE");
		const before = await box("[data-viewer]");
		const edge = await middle("[data-picture-edge]");
		await draw([edge], [{ x: edge.x, y: edge.y + 160 }]);
		const larger = await box("[data-viewer]");
		assert.ok(Math.abs(larger.height - before.height - 160) < 4, `${larger.height} after ${before.height}`);
		await tap("[data-picture-edge]");
		await pause(200);
		assert.ok((await box("[data-viewer]")).height < larger.height, "a press goes to the usual size");
		const at = await middle("[data-viewer]");
		const zoom = () => number(`parseInt(${find("[data-zoom]")}.textContent)`);
		const fitted = await zoom();
		await draw(
			[
				{ x: at.x - 30, y: at.y },
				{ x: at.x + 30, y: at.y },
			],
			[
				{ x: at.x - 90, y: at.y },
				{ x: at.x + 90, y: at.y },
			],
		);
		assert.ok((await zoom()) > fitted * 2, "two fingers zoom the picture");
		assert.equal(await number("visualViewport.scale"), 1, "and not the page");
		assert.ok(backend.editor.sized.length > 0, "the picture came as large as it is seen");
		await tap("[data-command=contrast]");
		await tap("[data-command-panel] [data-set=amount]");
		await browser.evaluate(
			`(() => { const e = ${find("[data-set=amount]")}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "0.4"); e.dispatchEvent(new Event("input", { bubbles: true })); })()`,
		);
		await browser.wait(`${find("[data-apply]")}.disabled === false`);
		await tap("[data-apply]");
		await shows('[data-steps="1"]');
		await browser.evaluate(`${find("[data-editor-rest]")}.scrollTop = 9999`);
		await shot("editor");
		assert.deepEqual(await small(), []);
		await tap("[data-undo-step]");
		await shows('[data-steps="0"]');
		clean();
	});

	it("is cut and bent by a finger beside the handles and points", async () => {
		const browser = await openEditor(390, 844);
		await tap("[data-command=crop]");
		await shows("[data-crop-handle='1,1']");
		const handle = await box("[data-crop-handle='1,1']");
		assert.ok(handle.width >= 43, `${handle.width}`);
		const from = { x: handle.x + handle.width / 2 + 14, y: handle.y + handle.height / 2 - 14 };
		const wide = () => number(`${find("[data-crop-frame]")}.getBoundingClientRect().width`);
		const before = await wide();
		await draw([from], [{ x: from.x - 70, y: from.y - 40 }]);
		const after = await wide();
		assert.ok(Math.abs(before - after - 70) < 6, `${after} after ${before}`);
		await shot("crop");
		await browser.evaluate(`${find("[data-editor-rest]")}.scrollTop = 9999`);
		await tap("[data-command=curves]");
		const curve = await box("[data-curve-editor]");
		// The middle point, taken a finger's breadth beside it.
		const point = { x: curve.x + curve.width / 2 + 15, y: curve.y + curve.height / 2 - 12 };
		await middle("[data-curve-editor]");
		const now = await box("[data-curve-editor]");
		const start = { x: now.x + now.width / 2 + 15, y: now.y + now.height / 2 - 12 };
		assert.ok(point.x > 0);
		await draw([start], [{ x: start.x, y: start.y - 40 }]);
		assert.equal(await number(`document.querySelectorAll("[data-curve-editor] circle").length`), 5, "no point more");
		await shot("curves");
		clean();
	});

	it("has the picture beside the rest on a phone that lies on its side", async () => {
		await openEditor(844, 390);
		const [picture, rest] = [await box("[data-viewer]"), await box("[data-editor-rest]")];
		assert.ok(picture.x + picture.width <= rest.x && picture.height > 200, JSON.stringify([picture, rest]));
		const edge = await middle("[data-picture-edge]");
		await draw([edge], [{ x: edge.x + 80, y: edge.y }]);
		assert.ok(Math.abs((await box("[data-viewer]")).width - picture.width - 80) < 4);
		await shot("editor-side");
		clean();
	});

	it("shows which steps are the AI's, and takes one of them back", async () => {
		const browser = await openEditor(390, 844, "de-DE");
		const say = { type: "contrast", params: { amount: 0.3 } };
		backend.ai.script = async ({ say: tell }) => {
			const [session] = [...backend.editor.sessions.keys()].slice(-1);
			tell({ typ: "werkzeug_aufruf", aufruf_id: "call-1", werkzeug: "tc_live_editor", kurz: "setzen" });
			await fetch(`${backend.address}/api/pi/live-image-chat/reapply`, {
				...{ method: "POST", headers: { "Content-Type": "application/json" } },
				body: JSON.stringify({ session_id: session, operations: [say] }),
			});
			tell({ typ: "werkzeug_ergebnis", aufruf_id: "call-1", ok: true, kurz: "" });
			tell({ typ: "text", text: "Der Kontrast ist höher." });
			tell({ typ: "fertig", grund: "ende" });
		};
		await tap("[data-ask-ai=edit]");
		await shows("[data-full] [data-ai-about]");
		await shows("[data-ai-edits=write]");
		await tap("[data-ai-question]");
		await browser.call("Input.insertText", { text: "Mehr Kontrast, bitte." });
		await browser.wait(`${find("[data-ai-send]")}?.disabled === false`);
		await shot("ask");
		await tap("[data-ai-send]");
		await says("[data-ai-chat]", "Der Kontrast ist höher.");
		await tap("[data-full-close]");
		await gone("[data-full]");
		await shows("[data-large=editor] [data-by-ai]");
		await middle("[data-remove-step]");
		await shot("ai-step");
		await tap("[data-remove-step]");
		await gone("[data-by-ai]");
		await shows('[data-steps="0"]');
		clean();
	});
});

describe("the AI's cards under a finger", { skip: BROWSER_SKIP }, () => {
	it("show their values, and lead to the usual look at what they ask for", async () => {
		const browser = await open(390, 844, "de-DE", "owner");
		backend.ai.script = async ({ say }) => {
			say({ typ: "text", text: "Zwei Vorschläge." });
			const call = (n: number, tool: string) => {
				say({ typ: "werkzeug_aufruf", aufruf_id: `call_${n}`, werkzeug: tool, kurz: "{}" });
				say({ typ: "werkzeug_ergebnis", aufruf_id: `call_${n}`, ok: true, code: "OK", kurz: "" });
			};
			call(1, "tc_config_vorschlag");
			say(
				configCard(1, [
					{
						pfad: "stacking.sigma_clip.sigma_low",
						wert: 2.5,
						grund: "Ein längerer Grund, der über die Zeile geht.",
					},
					{ pfad: "registration.star_topk", wert: 200 },
				]),
			);
			call(2, "tc_lauf_fortsetzen");
			say(actionCard(2, "tc_lauf_fortsetzen", { lauf: "night-2", ab_phase: "PCC" }, "Lauf fortsetzen ab PCC"));
			say({ typ: "fertig", grund: "ende" });
		};
		await tap("[data-steps=ai]");
		await tap("[data-ai-question]");
		await browser.call("Input.insertText", { text: "Was schlägst du vor?" });
		await browser.wait(`${find("[data-ai-send]")}?.disabled === false`);
		await tap("[data-ai-send]");
		await says("[data-ai-chat]", "Lauf fortsetzen ab PCC");
		await pause(500);
		await shot("cards");
		await browser.evaluate(`${find("[data-ai-chat]")}.scrollTop -= 420`);
		await shot("cards-above");
		assert.deepEqual(await small(), []);
		const chat = find("[data-ai-chat]");
		assert.equal(await browser.evaluate(`${chat}.scrollWidth <= ${chat}.clientWidth + 1`), true);
		await tap("[data-card-open]");
		await shows("[data-large=resume]");
		await shot("carried");
		clean();
	});
});

describe("a preview under a finger", { skip: BROWSER_SKIP }, () => {
	it("keeps its picture above the values", async () => {
		const browser = await open(390, 844, "de-DE");
		await tap("[data-steps=run]");
		await browser.evaluate(`history.replaceState(null, "", location.href)`);
		await tap("[data-large] [data-phase=HYPERMETRIC_STRETCH] [data-entry=yes]");
		// Off the step's lower edge, which lies over what is scrolled.
		await shows("[data-resume] [data-open-preview=hms]");
		await browser.evaluate(`${find("[data-resume] [data-open-preview=hms]")}.scrollIntoView({ block: "center" })`);
		await tap("[data-resume] [data-open-preview=hms]");
		await shows("[data-preview=hms][data-whole]");
		await browser.wait(`${find("[data-compute]")}?.disabled === false`);
		await tap("[data-compute]");
		await shows("[data-viewer] img[data-loaded]");
		await shot("preview");
		const [picture, rest] = [await box("[data-viewer]"), await box("[data-editor-rest]")];
		assert.ok(picture.y + picture.height <= rest.y && picture.height > 200);
		await browser.evaluate(`${find("[data-editor-rest]")}.scrollTop = 600`);
		assert.equal((await box("[data-viewer]")).y, picture.y);
		assert.deepEqual(await small(), []);
		clean();
	});
});

describe("the tools under a finger", { skip: BROWSER_SKIP }, () => {
	it("go part by part to what is sent, in short, and ask before they send it", async () => {
		const browser = await open(390, 844, "de-DE");
		await tap("[data-steps=result]");
		await tap("[data-step-tab=tools]");
		await shows("[data-tool-step=astap]");
		await shot("tools");
		for (const tool of ["astrometry", "pcc", "stack"]) {
			await tap(`[data-tools-part=${tool}]`);
			for (let n = 0; n < 5 && (await number(`document.querySelectorAll("[data-tool-next]").length`)) > 0; n += 1) {
				await tap("[data-tool-next]");
			}
			await shows("[data-tool-step=start]");
			await shows("[data-order]");
			assert.deepEqual(await small(), [], tool);
			assert.equal(
				await browser.evaluate(
					`${find("[data-step-body]")}.scrollWidth <= ${find("[data-step-body]")}.clientWidth + 1`,
				),
				true,
			);
			await shot(`tools-${tool}`);
		}
		clean();
	});
});
