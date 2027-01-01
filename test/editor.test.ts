// The live editor against a made-up backend: its commands within their bounds, one after the other, and that no step is
// lost: to a session that ran out, a backend started anew, another table, or v3 working on the same run.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Run } from "../contract.ts";
import { Calls } from "../editor/calls.ts";
import {
	type Editor,
	type KeptEditor,
	memoryFor,
	NO_EDITOR,
	type Order,
	type Step,
	stepsMost,
} from "../editor/model.ts";
import {
	COMMANDS,
	changesNothing,
	commandOf,
	commandStep,
	cornersOf,
	cropFits,
	cropStep,
	cropWithin,
	curveAt,
	isStep,
	isUntouched,
	presetId,
	START_CURVES,
	startOf,
	stepOf,
} from "../editor/operations.ts";
import { EditorSession, type Result, type Standing } from "../editor/session.ts";
import { FakeBackend, finishedRun, USUAL } from "./fake-backend.ts";

describe("a command", () => {
	it("begins within its bounds, each the backend's own", () => {
		for (const command of COMMANDS.filter(({ own }) => own === undefined)) {
			assert.ok(isStep(commandStep(command, startOf(command))), command.id);
		}
		assert.equal(new Set(COMMANDS.map(({ id }) => id)).size, COMMANDS.length);
	});

	it("is refused outside them, with a value it doesn't have, or without one it needs", () => {
		const no = [
			stepOf("contrast", { amount: 1.01 }),
			stepOf("contrast", {}),
			stepOf("contrast", { amount: 0.1, more: 1 }),
			stepOf("contrast", { amount: "0.1" }),
			stepOf("bilateral", { d: 7.5, sigma_color: 40, sigma_space: 40 }),
			stepOf("levels", { black: 0.5, white: 0.5, gamma: 1 }),
			stepOf("chroma_denoise", { strength: 0.5, protect: 0.5, mode: "other" }),
			stepOf("curves", { points: [[0, 0]] }),
			stepOf("curves", {
				points: [
					[0, 0],
					[2, 1],
				],
			}),
			stepOf("curves", {}),
			stepOf("reset", {}),
			{ type: "contrast", params: "no json" },
		];
		for (const step of no) assert.equal(isStep(step), false, JSON.stringify(step));
		assert.ok(
			isStep(
				stepOf("curves", {
					points_r: [
						[0, 0],
						[1, 0.9],
					],
				}),
			),
		);
	});

	it("is known again by its step, black point and levels apart", () => {
		assert.equal(commandOf(stepOf("levels", { black: 0.1, white: 1, gamma: 1 }))?.id, "blackPoint");
		assert.equal(commandOf(stepOf("levels", { black: 0.1, white: 0.9, gamma: 1 }))?.id, "levels");
		assert.equal(commandOf(stepOf("crop_rotated", {}))?.id, "crop");
		assert.equal(commandOf(stepOf("unheard_of", {})), undefined);
	});

	it("has nothing to apply where its values change nothing", () => {
		const of = (id: string) => COMMANDS.find((one) => one.id === id)!;
		assert.ok(changesNothing(of("brightness"), startOf(of("brightness"))));
		assert.ok(changesNothing(of("levels"), startOf(of("levels"))));
		assert.equal(changesNothing(of("contrast"), { amount: 0.1 }), false);
		assert.equal(changesNothing(of("invert"), {}), false);
	});
});

describe("a crop", () => {
	it("stays inside the picture, as whole pixels", () => {
		assert.deepEqual(
			cropStep({ cx: 0, cy: 0, w: 100, h: 50, angle: 0 }, 400, 300),
			stepOf("crop", { x: 0, y: 0, w: 100, h: 50 }),
		);
		assert.deepEqual(
			cropStep({ cx: 399, cy: 299, w: 900, h: 51.4, angle: 0 }, 400, 300),
			stepOf("crop", { x: 0, y: 249, w: 400, h: 51 }),
		);
		assert.deepEqual(
			cropStep({ cx: 200, cy: 150, w: 100, h: 50, angle: 370 }, 400, 300),
			stepOf("crop_rotated", { cx: 200, cy: 150, w: 100, h: 50, angle: 10 }),
		);
		assert.equal(cropWithin({ cx: 1, cy: 1, w: 1, h: 1, angle: -190 }, 9, 9).angle, 170);
	});

	it("has its corners inside the picture however it is turned, so that nothing is made up", () => {
		const large = cropStep({ cx: 200, cy: 150, w: 360, h: 270, angle: 20 }, 400, 300);
		const { w, h, angle } = JSON.parse(large.params) as { w: number; h: number; angle: number };
		assert.ok(cropFits(large, 400, 300) && w < 360 && Math.abs(w / h - 4 / 3) < 0.02 && angle === 20);
		assert.equal(cropFits(stepOf("crop_rotated", { cx: 200, cy: 150, w: 360, h: 270, angle: 20 }), 400, 300), false);
		for (let turn = -180; turn < 180; turn += 7.3) {
			for (const [cx, cy, w, h] of [
				...([
					[0, 0, 400, 300],
					[399, 10, 300, 20],
				] as const),
				...([
					[60, 150, 300, 100],
					[200, 299, 1, 300],
				] as const),
			]) {
				const crop = { cx, cy, w, h, angle: turn };
				assert.ok(cropFits(cropStep(crop, 400, 300), 400, 300), JSON.stringify(crop));
			}
		}
	});

	it("beyond the picture isn't sent, wherever it is from", async () => {
		const table = new Table();
		await table.open();
		const step = stepOf("crop_rotated", { cx: 320, cy: 200, w: 600, h: 380, angle: 20 });
		assert.equal((await table.apply(step)).kind, "trouble");
		assert.equal(calls("/reapply"), 0);
	});

	it("turns clockwise, as the backend cuts it out", () => {
		const [first] = cornersOf({ cx: 10, cy: 10, w: 4, h: 2, angle: 90 });
		assert.deepEqual(
			first!.map((at) => Math.round(at * 1000) / 1000),
			[11, 8],
		);
	});
});

it("takes any points someone set for a curve that changes something, on the diagonal too", () => {
	assert.ok(isUntouched(START_CURVES));
	const uneven = [0, 0.1, 0.9, 1].map((at) => [at, at] as const);
	assert.equal(isUntouched({ all: uneven }), false);
	assert.equal(isUntouched({ ...START_CURVES, r: uneven }), false);
});

it("draws a curve through its points, straight where they are", () => {
	const line = [
		[0, 0],
		[0.5, 0.5],
		[1, 1],
	] as const;
	for (const x of [0, 0.25, 0.5, 0.75, 1]) assert.ok(Math.abs(curveAt(line, x) - x) < 0.07, String(x));
	const bent = [
		[0, 0],
		[0.5, 0.8],
		[1, 1],
	] as const;
	assert.equal(curveAt(bent, 0.5), 0.8);
	assert.ok(curveAt(bent, 0.9) <= 1);
});

it("names a preset's file as the backend does", () => {
	assert.equal(presetId("..My night: Ha/OIII"), "My_night_HaOIII");
	assert.equal(presetId("ä/ö"), "");
	assert.equal(presetId("x".repeat(100)).length, 80);
});

const BRIGHT = stepOf("brightness", { midtones: 0.1, shadows: 0, highlights: 0 });
const CONTRAST = stepOf("contrast", { amount: 0.2 });
const SHARP = stepOf("sharpen", { amount: 0.3, radius: 2 });
const operation = ({ type, params }: Step) => ({ type, params: JSON.parse(params) as Record<string, unknown> });

/** One table's editor, what it told last, and what it kept. */
class Table {
	editor!: Editor;
	kept: KeptEditor;
	told: Editor[] = [];
	session: EditorSession;
	/** How the run stands; undefined: over, its result the one the steps were made on. */
	standing: Partial<Standing> | undefined;
	constructor(kept: KeptEditor = NO_EDITOR, address = backend.address, onKeep = () => {}) {
		this.kept = kept;
		this.session = new EditorSession(
			(editor) => {
				this.editor = editor;
				this.told.push(editor);
			},
			async (kept) => {
				this.kept = structuredClone(kept);
				onKeep();
				return undefined;
			},
			async () => ({ computing: false, sent: false, runs: false, source: this.kept.source, ...this.standing }),
		);
		this.session.start(address, kept);
		tables.push(this);
	}
	get steps() {
		return this.editor.steps.map(({ type }) => type);
	}
	open(source = "result-1", run = "night-1", sure = true) {
		return this.session.order({ kind: "open", sure }, resultOf(run, source));
	}
	apply(step: Step) {
		return this.session.order({ kind: "apply", seen: this.editor.picture, step }, undefined);
	}
	/** The last steps kept aside, without their id. */
	get aside() {
		const last = this.editor.asides.at(-1);
		return last === undefined ? null : { run: last.run, steps: last.steps };
	}
	reuse() {
		const id = this.editor.asides.at(-1)!.id;
		return this.session.order({ kind: "reuse", seen: this.editor.picture, id }, undefined);
	}
	take(kind: "takeTheirs" | "takeMine") {
		return this.session.order({ kind, shown: this.editor.theirs!, sure: true }, undefined);
	}
	press(kind: "undo" | "redo" | "reset" | "restart", source = "result-1") {
		const seen = this.editor.picture;
		const order: Order = kind === "restart" ? { kind, seen, sure: true } : { kind, seen };
		return this.session.order(order, resultOf("night-1", source));
	}
}

/** The backend neither knows of what its copy is nor who saved last (`editor-older.test.ts`). */
const older = process.env.FAKE_EDITOR === "older";
const DONE = { kind: "done", exists: true, bytes: 0, beside: false, files: [], choice: null };
const resultOf = (id: string, source: string): Result => {
	const run: Run = { id, dir: `/made-up/${id}`, name: id, status: "completed", modified: "" };
	return { run, source };
};
const calls = (end: string) => backend.posts.filter(({ path }) => path.endsWith(end)).length;

let backend: FakeBackend;
const tables: Table[] = [];
beforeEach(async () => {
	backend = await FakeBackend.start(finishedRun("night-1"), finishedRun("night-2", { day: 7 }));
});
afterEach(async () => {
	for (const { session } of tables.splice(0)) session.stop();
	await backend.down();
});

describe("the editor", () => {
	it("applies, takes back, does again and goes back to the result, the unedited picture always at hand", async () => {
		const table = new Table();
		assert.equal((await table.open()).kind, "done");
		assert.equal(table.editor.phase, "open");
		const original = table.editor.picture;
		assert.deepEqual([table.editor.width, table.editor.height, table.editor.before], [640, 400, ""]);
		await table.apply(BRIGHT);
		const bright = table.editor.picture;
		await table.apply(CONTRAST);
		assert.deepEqual(table.steps, ["brightness", "contrast"]);
		assert.deepEqual([table.editor.before, table.editor.original], [bright, original]);
		await table.press("undo");
		assert.equal(table.editor.picture, bright);
		assert.deepEqual([table.steps, table.editor.redo], [["brightness"], [CONTRAST]]);
		await table.press("redo");
		assert.deepEqual([table.steps, table.editor.redo], [["brightness", "contrast"], []]);
		assert.ok((await table.session.picture(table.editor.picture))!.length > 500);
		await table.press("reset");
		assert.deepEqual([table.steps, table.editor.picture], [[], original]);
		assert.deepEqual(table.aside, { run: "night-1", steps: [BRIGHT, CONTRAST] });
		await table.reuse();
		assert.deepEqual([table.steps, table.aside], [["brightness", "contrast"], null]);
		assert.deepEqual(
			backend.editor.saved.get("night-1")!.steps.map(({ type }) => type),
			["brightness", "contrast"],
		);
	});

	it("takes up an open picture without storing anything, and learns its size from before the crop", async () => {
		backend.drawsResults = true;
		const table = new Table();
		await table.open("outputs/result.fits 1");
		assert.deepEqual([table.editor.fullWidth, table.editor.fullHeight], [640, 400]);
		await table.apply({ type: "crop", params: '{"h":200,"w":320,"x":80,"y":40}' });
		assert.deepEqual([table.editor.width, table.editor.fullWidth], [320, 640]);
		let stored = 0;
		const other = new Table(structuredClone(table.kept), backend.address, () => {
			stored += 1;
		});
		for (let n = 0; n < 100 && other.editor.fullWidth === 0; n += 1)
			await new Promise((done) => setTimeout(done, 20));
		assert.deepEqual(
			[other.editor.phase, other.editor.width, other.editor.fullWidth, other.editor.fullHeight],
			["open", 320, 640, 400],
		);
		assert.equal(stored, 0);
		await other.apply(BRIGHT);
		assert.equal(stored, 1);
	});

	it("never sends words for the backend to read, nor asks for a run's status", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		await table.session.suggest(table.editor.picture, "levels");
		assert.ok(backend.posts.every(({ body }) => !("message" in body) && !("locale" in body)));
		assert.ok(backend.asked.every((request) => !/\/status(\?|$)/.test(request) && !request.includes("/api/ki")));
		assert.ok(
			backend.asked.every((request) => !/^POST \/api\/runs/.test(request)),
			"no run is touched",
		);
	});

	it("has the picture made in the size of a page where the backend can, and serves the whole one else", async () => {
		const table = new Table();
		await table.open();
		const { picture, original } = table.editor;
		const whole = (await table.session.picture(picture))!;
		const small = (await table.session.picture(`${picture}@480`))!;
		assert.ok(small.length !== whole.length && small[0] === 0xff);
		assert.deepEqual(backend.editor.sized, [480]);
		await table.session.picture(`${picture}@480`);
		assert.deepEqual(backend.editor.sized, [480], "once");
		await table.apply(BRIGHT);
		// The backend has the picture of now alone; what was made before is kept.
		assert.equal((await table.session.picture(`${original}@480`))!.length, small.length);
		assert.equal((await table.session.picture(`${original}@960`))!.length, whole.length);
		assert.equal(await table.session.picture("unknown@480"), undefined);
		const older = new Table();
		backend.editor.sizes = false;
		await older.open("result-1", "night-2");
		const own = older.editor.picture;
		const all = (await older.session.picture(own))!.length;
		assert.equal((await older.session.picture(`${own}@480`))!.length, all);
	});

	it("has answers come without a picture where it is fetched small, and with one from an older backend", async () => {
		for (const sizes of [true, false]) {
			backend.editor.sizes = sizes;
			const calls = new Calls(backend.address, 960);
			const signal = AbortSignal.timeout(10_000);
			const { id, dir } = backend.runs[0]!;
			const made = await calls.create({ id, dir }, signal);
			const changed = await calls.apply(made.session, [BRIGHT], signal);
			const { jpeg } = await calls.state(made.session, true, signal);
			assert.deepEqual([changed.jpeg[0], jpeg![0]], [0xff, 0xff]);
			assert.equal(backend.posts.findLast(({ path }) => path.endsWith("/reapply"))?.body.image, false);
			assert.deepEqual(backend.editor.sized.splice(0), sizes ? [960, 960] : []);
			await calls.close(made.session, signal);
		}
	});

	it("shows what a step would do without a step", async () => {
		const table = new Table();
		await table.open();
		const { key } = await table.session.look(table.editor.picture, BRIGHT);
		assert.ok((await table.session.picture(key))!.length > 500);
		assert.equal((await table.session.look("another picture", BRIGHT)).key, "");
		assert.equal((await table.session.look(table.editor.picture, stepOf("contrast", { amount: 7 }))).key, "");
		assert.deepEqual([table.steps, calls("/reapply"), backend.editor.saved.size], [[], 0, 0]);
		backend.editor.refuses = true;
		assert.equal((await table.session.look(table.editor.picture, SHARP)).words, "an invented refusal");
		assert.equal(table.editor.phase, "open");
	});

	it("begins with the backend's values for a command that has them", async () => {
		const table = new Table();
		await table.open();
		const step = await table.session.suggest(table.editor.picture, "blackPoint");
		assert.deepEqual(step, stepOf("levels", { black: 0.0375, white: 1, gamma: 1 }));
		assert.equal(await table.session.suggest(table.editor.picture, "contrast"), null);
		assert.deepEqual(table.steps, []);
	});

	it("carries out one command after the other, and none meant for another picture", async () => {
		const table = new Table();
		await table.open();
		const seen = table.editor.picture;
		const kinds = await Promise.all([
			table.session.order({ kind: "apply", seen, step: BRIGHT }, undefined),
			table.session.order({ kind: "apply", seen, step: CONTRAST }, undefined),
			table.session.order({ kind: "undo", seen }, undefined),
		]);
		assert.deepEqual(
			kinds.map(({ kind }) => kind),
			["done", "moved", "moved"],
		);
		assert.deepEqual(table.steps, ["brightness"]);
	});

	it("asks for the right again when a command's turn comes, and right before it is sent", async () => {
		const table = new Table();
		await table.open();
		let asked = 0;
		const until = (left: number) => async () => {
			asked += 1;
			if (asked > left) throw new Error("no longer allowed");
		};
		for (const left of [0, 1]) {
			asked = 0;
			const order = { kind: "apply", seen: table.editor.picture, step: BRIGHT } as const;
			await assert.rejects(table.session.order(order, undefined, until(left)), /no longer allowed/);
			assert.deepEqual([asked, calls("/reapply"), table.editor.busy], [left + 1, 0, ""]);
		}
		await assert.rejects(table.session.look(table.editor.picture, BRIGHT, until(-1)), /no longer allowed/);
		assert.equal(calls("/preview-operation"), 0);
		assert.equal((await table.apply(BRIGHT)).kind, "done");
	});

	it("says what the backend refuses, and leaves the steps as they were", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.refuses = true;
		assert.equal((await table.apply(SHARP)).kind, "trouble");
		assert.deepEqual([table.editor.trouble, table.editor.words], ["refused", "an invented refusal"]);
		assert.deepEqual([table.editor.phase, table.steps], ["open", ["brightness"]]);
		await table.apply(CONTRAST);
		assert.equal(table.editor.trouble, "none");
	});

	it("takes no more steps than the backend has room for", async () => {
		backend.editor.elsewhere("night-1", ...new Array(stepsMost(640 * 400) + 5).fill(operation(CONTRAST)));
		const table = new Table();
		await table.open();
		assert.equal(table.steps.length, stepsMost(640 * 400) + 5, "those someone else made are all there");
		assert.equal((await table.apply(BRIGHT)).kind, "trouble");
		assert.equal(calls("/reapply"), 0);
	});
});

describe("no step is lost", () => {
	it("when the session ran out: another is begun, and the command carried out once", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.forget();
		assert.equal((await table.apply(CONTRAST)).kind, "done");
		assert.deepEqual(table.steps, ["brightness", "contrast"]);
		assert.equal(backend.editor.sessions.size, 1);
	});

	it("when the Pi was started anew: the session is gone on with, or the steps wait for one", async () => {
		const first = new Table();
		await first.open();
		await first.apply(BRIGHT);
		first.session.stop();
		const again = new Table(first.kept);
		await settled(() => again.editor.phase === "open" && again.editor.busy === "");
		assert.deepEqual(again.steps, ["brightness"]);
		assert.notEqual(again.editor.picture, "");
		assert.equal(calls("/create"), 1, "nothing is begun unasked");
		again.session.stop();
		backend.editor.forget();
		const later = new Table(again.kept);
		await settled(() => later.editor.busy === "" && later.told.length > 2);
		assert.deepEqual([later.editor.phase, later.steps, calls("/create")], ["paused", ["brightness"], 1]);
		await later.open();
		assert.deepEqual([later.editor.phase, later.steps, later.aside], ["open", ["brightness"], null]);
	});

	it("when the backend is away as a command is given", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		await backend.down();
		assert.equal((await table.apply(CONTRAST)).kind, "trouble");
		assert.deepEqual([table.editor.phase, table.editor.trouble, table.steps], ["paused", "away", ["brightness"]]);
		await backend.up();
		await table.open();
		assert.deepEqual([table.editor.phase, table.steps, calls("/create")], ["open", ["brightness"], 1]);
	});

	it("when an answer is lost: the session tells whether the command was carried out", async () => {
		const table = new Table();
		await table.open();
		backend.instead.set("/reapply", (request, response) => {
			backend.instead.clear();
			const chunks: Buffer[] = [];
			request.on("data", (chunk: Buffer) => chunks.push(chunk));
			request.on("end", () => {
				const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
				backend.editor.answer("/reapply", body, new URLSearchParams(), backend.runs);
				response.destroy();
			});
		});
		assert.equal((await table.apply(BRIGHT)).kind, "done");
		assert.deepEqual(table.steps, ["brightness"]);
		backend.instead.set("/reapply", (_request, response) => {
			backend.instead.clear();
			return response.destroy();
		});
		assert.equal((await table.apply(CONTRAST)).kind, "trouble");
		assert.deepEqual([table.steps, table.editor.trouble, table.editor.phase], [["brightness"], "away", "open"]);
	});

	it("when another run is opened: its steps are kept aside, and the backend has them for the run", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		await table.open("result-2", "night-2");
		assert.deepEqual([table.editor.run?.id, table.steps], ["night-2", []]);
		assert.deepEqual(table.aside, { run: "night-1", steps: [BRIGHT] });
		await table.reuse();
		assert.deepEqual(table.steps, ["brightness"]);
		await table.open();
		assert.deepEqual([table.editor.run?.id, table.steps], ["night-1", ["brightness"]]);
	});
});

it("says of steps others made that they may be of an earlier result, until it is begun from the result", async () => {
	backend.editor.elsewhere("night-1", operation(SHARP));
	backend.runs[0]!.files["outputs/live_edit.fits"] = "fits";
	const table = new Table();
	await table.open();
	assert.deepEqual([table.steps, table.editor.unknownCopy], [["sharpen"], older]);
	await table.apply(BRIGHT);
	await table.session.order({ kind: "close" }, undefined);
	await table.open();
	assert.equal(table.editor.unknownCopy, older, "nor does it by being opened again");
	await table.press("reset");
	assert.deepEqual([table.editor.unknownCopy, table.aside?.steps], [false, [SHARP, BRIGHT]]);
	await table.reuse();
	await table.session.order({ kind: "close" }, undefined);
	await table.open();
	assert.deepEqual([table.editor.unknownCopy, table.steps], [false, ["sharpen", "brightness"]]);
});

/** A run without the stretch, whose channels a backend may take for its picture. */
function channelsOnly(): void {
	const run = backend.runs[0]!;
	delete run.files["outputs/stacked_rgb_hms.fits"];
	for (const channel of ["R", "G", "B"]) run.files[`outputs/pcc_${channel}.fit`] = "fits";
}

it("doesn't ask which file it is where the backend names the one it takes, and shows that", async () => {
	channelsOnly();
	const table = new Table();
	assert.equal((await table.open("result-1", "night-1", false)).kind, "done");
	assert.deepEqual([table.editor.file, table.editor.byName], ["outputs/stacked_rgb_hms.fits", false]);
	table.session.stop();
	const again = new Table(table.kept);
	await settled(() => again.editor.phase === "open" && again.editor.busy === "");
	assert.equal(again.editor.file, "outputs/stacked_rgb_hms.fits", "also when it is gone on with");
});

it("asks after all where a backend begins without naming it, that session ended again, and from then on before", async () => {
	backend.editor.isNew = false;
	channelsOnly();
	const table = new Table();
	const asked = await table.open("result-1", "night-1", false);
	assert.deepEqual([asked.kind, asked.files.length, table.editor.phase], ["ask", 4, "closed"]);
	assert.deepEqual([backend.editor.sessions.size, calls("/create")], [0, 1]);
	assert.equal((await table.open("result-1", "night-1", false)).kind, "ask");
	assert.equal(calls("/create"), 1, "it is known by now");
	assert.equal((await table.open()).kind, "done");
	assert.equal(table.editor.file, "");
});

it("says that the result is in doubt or missing, with the files, not that it is another folder's", async () => {
	const candidates = ["outputs/stacked_rgb_bge.fits", "outputs/stacked_rgb_hms.fits"];
	for (const [code, trouble] of [
		["RESULT_AMBIGUOUS", "ambiguous"],
		["RESULT_MISSING", "missing"],
	] as const) {
		backend.editor.undecided = { code, candidates };
		const table = new Table();
		await table.open();
		assert.deepEqual(
			[table.editor.phase, table.editor.trouble, table.editor.words],
			["closed", trouble, candidates.join(", ")],
		);
	}
	backend.editor.undecided = undefined;
	backend.editor.damaged = true;
	const table = new Table();
	await table.open();
	assert.deepEqual([table.editor.phase, table.editor.trouble], ["open", "rebuilt"]);
});

describe("a backend that can't write", () => {
	it("says why, and the last step isn't taken for someone else's, also after a restart of the Pi", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.full = "no space left";
		await table.apply(CONTRAST);
		assert.deepEqual(
			[table.editor.phase, table.editor.trouble, table.editor.words],
			["open", "notSaved", "no space left"],
		);
		table.session.stop();
		const again = new Table(table.kept);
		await settled(() => again.editor.phase === "open" && again.editor.busy === "");
		await again.apply(SHARP);
		assert.deepEqual([again.editor.phase, again.steps], ["open", ["brightness", "contrast", "sharpen"]]);
		backend.editor.full = "";
		await again.press("undo");
		assert.deepEqual([again.editor.trouble, again.kept.saved], ["none", null]);
		assert.equal(backend.editor.saved.get("night-1")!.steps.length, 2);
	});

	it("keeps the session open when editing is to end, for that reason, and ends it once it can", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.full = "no space left";
		await table.apply(CONTRAST);
		const close = () => table.session.order({ kind: "close" }, undefined);
		assert.equal((await close()).kind, "trouble");
		assert.deepEqual(
			[table.editor.phase, table.editor.trouble, table.editor.words],
			["open", "unwritten", "no space left"],
		);
		assert.deepEqual([table.editor.left, table.steps], [[], ["brightness", "contrast"]]);
		// For another run it has to go, and is left with its own reason.
		await table.open("result-2", "night-2");
		assert.deepEqual(
			table.editor.left.map(({ why, words }) => [why, words]),
			[["unwritten", "no space left"]],
		);
		backend.editor.full = "";
		await table.open();
		assert.deepEqual([table.editor.left, backend.editor.sessions.size], [[], 1], "ended with the next one");
		assert.deepEqual(table.steps, ["brightness", "contrast"], "its last step with it");
	});
});

it("is no open editor to who comes as it ends, and takes no command that would begin a session for nobody", async () => {
	const table = new Table();
	await table.open();
	await table.apply(BRIGHT);
	let release = () => {};
	const arrived = new Promise<void>((there) => {
		backend.hold = (path) => {
			if (!path.endsWith("/close")) return undefined;
			there();
			return new Promise((done) => {
				release = done;
			});
		};
	});
	const left = table.session.leave();
	await arrived;
	assert.deepEqual([table.editor.phase, table.steps], ["paused", ["brightness"]]);
	assert.equal((await table.open()).kind, "moved");
	release();
	await left;
	assert.deepEqual([backend.editor.sessions.size, calls("/create")], [0, 1]);
});

it("asks before a backend that doesn't name it may take another file than the one shown", async () => {
	backend.editor.isNew = false;
	const run = backend.runs[0]!;
	const table = new Table();
	assert.equal((await table.open("result-1", "night-1", false)).kind, "done");
	await table.session.order({ kind: "close" }, undefined);
	delete run.files["outputs/stacked_rgb_hms.fits"];
	for (const channel of ["R", "G", "B"]) run.files[`outputs/pcc_${channel}.fit`] = "fits";
	const posts = backend.posts.length;
	const asked = await table.open("result-1", "night-1", false);
	assert.deepEqual(asked.files, [
		...["outputs/pcc_B.fit", "outputs/pcc_G.fit", "outputs/pcc_R.fit"],
		"outputs/stacked_rgb_pcc.fits",
	]);
	assert.deepEqual([asked.kind, backend.posts.length], ["ask", posts]);
	assert.equal((await table.open()).kind, "done");
});

it("names the working copy when the backend can't read the picture", async () => {
	const answer = JSON.stringify({ error: true, code: "RENDER_FAILED", message: "Failed to read FITS data" });
	backend.instead.set("/create", (_request, response) =>
		response.writeHead(500, { "Content-Type": "application/json" }).end(answer),
	);
	const table = new Table();
	await table.open();
	assert.deepEqual(
		[table.editor.phase, table.editor.trouble, table.editor.words],
		["closed", "unreadable", "Failed to read FITS data"],
	);
});

describe("the backend's memory", () => {
	it("holds one session at most, whatever is opened, begun anew or fails", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		await table.open("result-2", "night-2");
		await table.open();
		await table.press("restart", "result-1b");
		backend.editor.elsewhere("night-1", operation(SHARP));
		await table.press("undo");
		await table.take("takeMine");
		assert.deepEqual([table.editor.phase, table.steps], ["open", ["brightness"]]);
		backend.instead.set("/reset", (_request, response) => {
			backend.instead.clear();
			return response.writeHead(500).end();
		});
		await table.press("restart", "result-1c");
		assert.deepEqual([backend.editor.most, table.editor.left], [1, []]);
		await table.session.order({ kind: "close" }, undefined);
		assert.equal(backend.editor.sessions.size, 0);
		assert.deepEqual(table.steps, ["brightness"]);
	});

	it("is freed when the address changes, and when nobody is at the table any more", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		await table.session.move("http://127.0.0.1:9");
		assert.deepEqual([backend.editor.sessions.size, table.editor.phase, table.steps], [0, "closed", []]);
		const other = new Table();
		await other.open();
		await other.session.leave();
		assert.equal(backend.editor.sessions.size, 0);
		assert.equal(other.kept.steps.length, 1);
	});

	it("isn't freed at the price of someone else's steps: that is said, and done once it can be", async () => {
		const table = new Table();
		backend.sizes.set("outputs/stacked_rgb_hms.fits", 120_000_000);
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.elsewhere("night-1", operation(SHARP));
		await table.session.order({ kind: "close" }, undefined);
		const { left } = table.editor;
		if (!older) {
			// It ends the session and leaves what was saved since.
			assert.deepEqual([left, backend.editor.sessions.size, table.steps], [[], 0, ["brightness"]]);
			assert.deepEqual(backend.editor.saved.get("night-1")!.steps, [operation(SHARP)]);
			return;
		}
		assert.deepEqual(
			left.map(({ name, bytes }) => [name, bytes]),
			[["night-1", 360_000_000]],
		);
		assert.deepEqual([backend.editor.sessions.size, table.steps], [1, ["brightness"]]);
		assert.deepEqual(
			backend.editor.saved.get("night-1")!.steps.map(({ type }) => type),
			["sharpen"],
		);
		// Kept over a restart of the Pi, and ended once the steps are the same again.
		const again = new Table(table.kept);
		backend.editor.elsewhere("night-1", operation(BRIGHT));
		await again.open("result-2", "night-2");
		assert.deepEqual([again.editor.left, backend.editor.sessions.size], [[], 1]);
	});

	it("is asked about beside a run, and where it is much; before that nothing is begun", async () => {
		const table = new Table();
		table.standing = { runs: true };
		backend.sizes.set("outputs/stacked_rgb_hms.fits", 174_000_000);
		const asked = await table.open("result-1", "night-1", false);
		assert.deepEqual([asked.kind, asked.beside, asked.bytes], ["ask", true, 348_000_000]);
		assert.deepEqual([backend.posts, table.editor.phase], [[], "closed"]);
		assert.equal((await table.open()).kind, "done");
		await table.apply(BRIGHT);
		backend.editor.forget();
		await table.apply(CONTRAST);
		assert.deepEqual([table.editor.trouble, table.editor.phase, calls("/create")], ["gone", "paused", 1]);
		table.standing = undefined;
		backend.editor.elsewhere("night-2", ...new Array(40).fill(operation(CONTRAST)));
		const much = await table.open("result-2", "night-2", false);
		assert.deepEqual([much.kind, much.beside, much.bytes], ["ask", false, 42 * 174_000_000]);
	});

	it("isn't taken further by a preset that got longer since it was listed", async () => {
		backend.sizes.set("outputs/stacked_rgb_hms.fits", 60e6 * 12);
		backend.editor.presets.set("night", { name: "night", steps: [operation(BRIGHT)] });
		const table = new Table();
		await table.open();
		backend.editor.presets.set("night", { name: "night", steps: new Array(4).fill(operation(BRIGHT)) });
		await table.session.order({ kind: "applyPreset", seen: table.editor.picture, id: "night" }, undefined);
		assert.deepEqual([table.editor.trouble, calls("/apply"), table.steps], ["tooMany", 0, []]);
	});

	it("sets how many steps a picture may have", async () => {
		assert.deepEqual([1e6, 14.5e6, 60e6, 1e9].map(stepsMost), [60, 20, 3, 1]);
		assert.ok(memoryFor(14.5e6, stepsMost(14.5e6)) <= 4e9);
		backend.sizes.set("outputs/stacked_rgb_hms.fits", 14.5e6 * 12);
		const table = new Table();
		await table.open();
		for (let n = 0; n < 20; n += 1) await table.apply(CONTRAST);
		const refused = await table.apply(CONTRAST);
		assert.deepEqual([refused.kind, table.editor.trouble, table.steps.length], ["trouble", "tooMany", 20]);
	});
});

describe("someone else at the same run", () => {
	it("is noticed before anything is written over: v3's steps, or the table's own", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.elsewhere("night-1", operation(SHARP));
		const posts = backend.posts.length;
		assert.equal((await table.apply(CONTRAST)).kind, "trouble");
		assert.deepEqual([table.editor.phase, table.editor.theirs, table.steps], ["conflict", [SHARP], ["brightness"]]);
		assert.equal(backend.posts.length, posts, "nothing was sent");
		await table.take("takeTheirs");
		assert.deepEqual([table.editor.phase, table.steps], ["open", ["sharpen"]]);
		assert.deepEqual(table.aside, { run: "night-1", steps: [BRIGHT] });
	});

	it("gives way when people choose the table's steps, which stay aside until they are applied", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.elsewhere("night-1", operation(SHARP));
		await table.press("undo");
		assert.equal(table.editor.phase, "conflict");
		backend.instead.set("/reapply", (_request, response) => {
			backend.instead.clear();
			return response.writeHead(500).end();
		});
		await table.take("takeMine");
		assert.deepEqual([table.steps, table.aside], [[], { run: "night-1", steps: [BRIGHT] }]);
		await table.reuse();
		assert.deepEqual([table.steps, table.aside], [["brightness"], { run: "night-1", steps: [SHARP] }], "theirs stay");
		assert.deepEqual(
			backend.editor.saved.get("night-1")!.steps.map(({ type }) => type),
			["brightness"],
		);
	});

	it("is asked about again when they changed since they were shown, and what is replaced stays at the table", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.elsewhere("night-1", operation(SHARP));
		await table.apply(CONTRAST);
		for (const kind of ["takeMine", "takeTheirs"] as const) {
			const now = kind === "takeMine" ? [SHARP, CONTRAST] : [CONTRAST, SHARP, SHARP];
			backend.editor.elsewhere("night-1", ...now.map(operation));
			const posts = backend.posts.length;
			assert.equal((await table.take(kind)).kind, "trouble");
			assert.deepEqual([table.editor.phase, table.editor.theirs, backend.posts.length], ["conflict", now, posts]);
		}
		const theirs = table.editor.theirs!;
		// Chosen by who still saw the first ones.
		const old = await table.session.order({ kind: "takeMine", shown: [SHARP], sure: true }, undefined);
		assert.equal(old.kind, "moved");
		await table.take("takeMine");
		assert.deepEqual([table.editor.phase, table.steps], ["open", ["brightness"]]);
		assert.deepEqual(
			table.editor.asides.map(({ steps, foreign }) => [steps, foreign]),
			[[theirs, true]],
		);
		await table.reuse();
		assert.deepEqual([table.steps, table.editor.asides], [["brightness", "contrast", "sharpen", "sharpen"], []]);
	});

	it("leaves a copy that isn't the table's when beginning fails after it was chosen over: that is said", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.elsewhere("night-1", operation(SHARP));
		await table.apply(CONTRAST);
		backend.instead.set("/create", (_request, response) => {
			backend.instead.clear();
			return response.writeHead(500).end();
		});
		assert.equal((await table.take("takeMine")).kind, "trouble");
		await table.open();
		assert.deepEqual(
			[table.editor.phase, table.steps, table.editor.unknownCopy],
			["open", ...(older ? [["brightness"], true] : [["sharpen"], false])],
		);
		if (!older) assert.deepEqual(table.aside?.steps, [BRIGHT], "its own stay at the table");
	});

	it("is noticed also when it comes while a session is begun", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.elsewhere("night-1", operation(SHARP));
		await table.apply(CONTRAST);
		backend.instead.set("/create", () => {
			// Read by the session, then written over by someone else before the reset.
			setTimeout(() => backend.editor.elsewhere("night-1", operation(SHARP), operation(SHARP)), 0);
			return USUAL;
		});
		const resets = calls("/reset");
		assert.equal((await table.take("takeMine")).kind, "trouble");
		assert.deepEqual(
			[table.editor.phase, table.editor.theirs, calls("/reset")],
			["conflict", [SHARP, SHARP], resets],
		);
		assert.equal(backend.editor.saved.get("night-1")!.steps.length, 2);
	});

	it("is another table of this Pi too, one of the two asking its people", async () => {
		const [first, second] = [new Table(), new Table()];
		await first.open();
		await second.open();
		const [a, b] = await Promise.all([first.apply(BRIGHT), second.apply(CONTRAST)]);
		assert.deepEqual([a.kind, b.kind], ["done", "trouble"]);
		assert.deepEqual([second.editor.phase, second.editor.theirs], ["conflict", [BRIGHT]]);
		assert.equal((await first.apply(CONTRAST)).kind, "done");
	});

	it("isn't written over by closing", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.elsewhere("night-1", operation(SHARP));
		await table.session.order({ kind: "close" }, undefined);
		assert.deepEqual(
			[backend.editor.closed, table.editor.phase, table.steps],
			[older ? 0 : 1, "paused", ["brightness"]],
		);
		assert.deepEqual(
			backend.editor.saved.get("night-1")!.steps.map(({ type }) => type),
			["sharpen"],
		);
	});
});

describe("a result computed anew", () => {
	it("gets the steps when people ask for it", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		const before = table.editor.picture;
		await table.press("restart", "result-1b");
		assert.deepEqual([table.editor.source, table.steps, table.aside], ["result-1b", ["brightness"], null]);
		assert.notEqual(table.editor.picture, before);
		assert.deepEqual(backend.posts.map(({ path }) => path.split("/").at(-1)).slice(-3), [
			"create",
			"reset",
			"reapply",
		]);
	});

	it("isn't mixed with the earlier one once the backend forgot the picture: the steps wait for the new one", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		await table.apply(CONTRAST);
		table.standing = { computing: false, source: "result-1b" };
		// The session has the earlier picture whole: going on with it mixes nothing.
		assert.equal((await table.press("undo", "result-1b")).kind, "done");
		backend.editor.forget();
		const created = calls("/create");
		for (const kind of ["undo", "redo", "reset"] as const) await table.press(kind, "result-1b");
		assert.deepEqual([table.editor.phase, table.steps, calls("/create")], ["paused", ["brightness"], created]);
		await table.open("result-1b");
		assert.deepEqual([table.editor.phase, table.editor.trouble, calls("/create")], ["paused", "replaced", created]);
		await table.press("restart", "result-1b");
		assert.deepEqual([table.editor.phase, table.editor.source, table.steps], ["open", "result-1b", ["brightness"]]);
		assert.equal(table.aside, null);
	});

	it("gets no steps over those someone else made on it", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		backend.editor.elsewhere("night-1", operation(SHARP));
		const posts = backend.posts.length;
		await table.press("restart", "result-1b");
		assert.deepEqual([table.editor.phase, table.editor.theirs, backend.posts.length], ["conflict", [SHARP], posts]);
		table.standing = { computing: false, source: "result-1b" };
		await table.take("takeMine");
		assert.deepEqual([table.editor.phase, table.editor.source, table.steps], ["open", "result-1b", ["brightness"]]);
	});

	it("isn't begun with while the run is computed, or while nobody knows how it stands", async () => {
		const table = new Table();
		table.standing = { computing: true, source: "result-1" };
		await table.open();
		assert.deepEqual([table.editor.phase, table.editor.trouble, backend.posts], ["closed", "computing", []]);
		table.standing = undefined;
		await table.open();
		await table.apply(BRIGHT);
		table.standing = { computing: true, source: "result-1" };
		assert.equal((await table.apply(CONTRAST)).kind, "done", "the picture in memory is whole");
		backend.editor.forget();
		await table.press("undo");
		assert.deepEqual([table.editor.trouble, table.steps], ["computing", ["brightness", "contrast"]]);
		table.standing = { computing: false, source: undefined };
		await table.press("undo");
		assert.deepEqual([table.editor.phase, table.editor.trouble], ["paused", "notShown"]);
		assert.equal(calls("/create"), 1);
	});

	it("isn't taken for the picture when a copy without steps is there that nobody knows", async () => {
		backend.runs[0]!.files["outputs/live_edit.fits"] = "fits";
		if (!older) {
			const table = new Table();
			const asked = await table.open();
			assert.deepEqual(
				[asked.kind, asked.choice?.reason, asked.choice?.canRebuild],
				["ask", "unknown_origin", false],
			);
			assert.deepEqual([table.editor.phase, backend.editor.sessions.size], ["closed", 0], "nothing is begun");
			return;
		}
		const table = new Table();
		await table.open();
		assert.equal(table.editor.unknownCopy, true);
		await table.apply(BRIGHT);
		assert.equal(table.editor.unknownCopy, true, "a step doesn't tell of what it is");
		await table.press("reset");
		assert.equal(table.editor.unknownCopy, false);
		await table.session.order({ kind: "close" }, undefined);
		await table.open();
		assert.equal(table.editor.unknownCopy, true, "a closed editor keeps nothing of an unedited run");
	});
});

describe("what is written on a press alone", () => {
	it("is an export under the name shown, which replaces a file only when that was seen", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		const order = (sure: boolean, replace: boolean) =>
			table.session.order({ kind: "export", seen: table.editor.picture, format: "png", sure, replace }, undefined);
		const { kind, file, exists } = await order(false, false);
		assert.deepEqual([kind, exists, calls("/export")], ["ask", false, 0]);
		assert.match(file, /^outputs\/live_image_export_.{8}\.png$/);
		assert.deepEqual(await order(true, false), { ...DONE, file: `/made-up/night-1/${file}` });
		assert.equal((await order(false, false)).exists, true);
		assert.equal((await order(true, false)).kind, "taken");
		assert.equal(calls("/export"), 1);
		assert.equal((await order(true, true)).kind, "done");
	});

	it("is a preset, a taken name replaced only when that was seen", async () => {
		const table = new Table();
		await table.open();
		const save = (name: string, replace: boolean) =>
			table.session.order({ kind: "savePreset", seen: table.editor.picture, name, replace }, undefined);
		assert.equal((await save("Nebula", false)).kind, "trouble", "there are no steps to save");
		await table.apply(BRIGHT);
		assert.deepEqual(await save("My nebula", false), { ...DONE, file: "My_nebula.json" });
		assert.deepEqual(table.editor.presets, [{ id: "My_nebula", name: "My nebula", steps: 1, updatedAt: "" }]);
		await table.apply(CONTRAST);
		assert.deepEqual(await save("My nebula", false), { ...DONE, kind: "taken", file: "My_nebula.json" });
		assert.equal((await save("My nebula", true)).kind, "done");
		assert.equal(backend.editor.presets.get("My_nebula")!.steps.length, 2);
		assert.equal((await save("Other", true)).kind, "taken", "gone meanwhile: not made anew unseen");
		await table.press("reset");
		await table.session.order({ kind: "applyPreset", seen: table.editor.picture, id: "My_nebula" }, undefined);
		assert.deepEqual(table.steps, ["brightness", "contrast"]);
	});

	it("frees the backend's memory, the steps staying with the table", async () => {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		await table.session.order({ kind: "close" }, undefined);
		assert.deepEqual([backend.editor.sessions.size, table.editor.phase, table.steps], [0, "paused", ["brightness"]]);
		assert.equal(table.editor.picture, "");
		await table.open();
		assert.deepEqual([table.editor.phase, table.steps], ["open", ["brightness"]]);
	});
});

async function settled(is: () => boolean): Promise<void> {
	while (!is()) await new Promise((resolve) => setTimeout(resolve, 5));
}

it("goes on with what an earlier version stored", async () => {
	const { laterEditor } = await import("../editor/own.ts");
	const table = new Table();
	await table.open();
	await table.apply(BRIGHT);
	table.session.stop();
	const { saved: _saved, ...old } = table.kept;
	const one = {
		address: "http://127.0.0.1:1",
		session: "s",
		run: "r",
		name: "r",
		steps: [],
		bytes: 1,
		at: "2026-01-01",
	};
	const kept = laterEditor({ ...old, left: [one] });
	assert.deepEqual(kept, { ...table.kept, left: [{ ...one, saved: [], why: "others", words: "" }] });
	const again = new Table(kept);
	await settled(() => again.editor.phase === "open" && again.editor.busy === "");
	assert.deepEqual(again.steps, ["brightness"]);
});

describe("an earlier picture that isn't of the result", { skip: older }, () => {
	const ANOTHER = { wide: 40, high: 30, at: () => [0.5, 0.5, 0.5] as const };
	/** A run edited with two steps, then computed again. */
	async function computedAgain(): Promise<Table> {
		const table = new Table();
		await table.open();
		await table.apply(BRIGHT);
		await table.apply(CONTRAST);
		await table.session.order({ kind: "close" }, undefined);
		backend.editor.results.set("night-1", ANOTHER);
		return table;
	}
	const choose = (table: Table, way: "rebuild" | "keep" | "fresh", token: string) =>
		table.session.order({ kind: "open", sure: true, chosen: { way, token } }, resultOf("night-1", "result-1b"));

	it("is asked about, and gone on with as people choose", async () => {
		await computedAgain();
		// Another table, which doesn't know the steps.
		const table = new Table();
		const { kind, choice } = await table.open("result-1b");
		assert.deepEqual([kind, choice?.reason, choice?.steps, choice?.canKeep], ["ask", "source_changed", 2, true]);
		assert.deepEqual([table.editor.phase, table.editor.trouble, backend.editor.chosen], ["closed", "none", []]);
		const old = await choose(table, "rebuild", "made-up");
		assert.deepEqual([old.kind, old.choice, backend.editor.chosen], ["ask", choice, []], "not for something else");
		assert.equal((await choose(table, "rebuild", choice!.token)).kind, "done");
		assert.deepEqual([table.steps, table.editor.unknownCopy], [["brightness", "contrast"], false]);
		assert.deepEqual(backend.editor.chosen, ["rebuild"]);
	});

	it("gone on with, has its steps in it: they aren't offered once more", async () => {
		await computedAgain();
		const table = new Table();
		const { choice } = await table.open("result-1b");
		await choose(table, "keep", choice!.token);
		assert.deepEqual([table.editor.phase, table.steps, table.aside], ["open", [], null]);
		assert.equal(table.editor.unknownCopy, true, "that it isn't the result is said");
		await table.apply(SHARP);
		await table.press("reset", "result-1b");
		assert.equal(table.editor.unknownCopy, false);
	});

	for (const doubt of ["copy_and_steps_differ", "other_folder"] as const) {
		it(`gone on with, leaves steps at the table that aren't in it: ${doubt}`, async () => {
			const first = new Table();
			await first.open();
			await first.apply(BRIGHT);
			await first.apply(CONTRAST);
			await first.session.order({ kind: "close" }, undefined);
			const keep = async (table: Table) => {
				backend.editor.doubt = doubt;
				const { choice } = await table.open("result-1b");
				assert.equal(choice?.reason, doubt);
				await choose(table, "keep", choice!.token);
				assert.deepEqual([table.editor.phase, table.steps], ["open", []]);
				return table.kept.asides.map(({ steps, foreign }) => [steps, foreign]);
			};
			assert.deepEqual(await keep(new Table()), [[[BRIGHT, CONTRAST], true]], "steps the table doesn't know");
		});
	}

	it("left behind, leaves its steps at the table", async () => {
		await computedAgain();
		const table = new Table();
		const { choice } = await table.open("result-1b");
		await choose(table, "fresh", choice!.token);
		assert.deepEqual([table.steps, table.aside?.steps], [[], [BRIGHT, CONTRAST]]);
	});

	it("isn't asked about when the table's steps are put onto the new result: that is what was asked for", async () => {
		const table = await computedAgain();
		await table.press("restart", "result-1b");
		assert.deepEqual([table.editor.phase, table.steps, table.aside], ["open", ["brightness", "contrast"], null]);
		assert.deepEqual(backend.editor.chosen, ["fresh"]);
	});

	it("is told while it is open", async () => {
		const table = new Table();
		await table.open();
		backend.editor.results.set("night-1", ANOTHER);
		await table.apply(BRIGHT);
		assert.deepEqual(
			[table.editor.phase, table.editor.trouble, table.steps],
			["open", "resultChanged", ["brightness"]],
		);
	});
});

it("takes a session behind the saved steps for gone, though its list reads the same", { skip: older }, async () => {
	const table = new Table();
	await table.open();
	await table.apply(BRIGHT);
	// Another editor did something and took it back.
	backend.editor.elsewhere("night-1", operation(BRIGHT));
	assert.equal((await table.apply(CONTRAST)).kind, "done");
	assert.deepEqual([table.steps, backend.editor.sessions.size, calls("/create")], [["brightness", "contrast"], 1, 2]);
});

it("says what the backend kept, what it could not save, and what holds its memory", async () => {
	Object.assign(backend.editor, { old: [174e6, 100e6], unsaved: 3 });
	const table = new Table();
	await table.open();
	const { files, ...old } = table.editor.old;
	assert.deepEqual([old, table.editor.phase], [{ count: 2, bytes: 274e6 }, "open"]);
	assert.deepEqual([table.editor.trouble, table.editor.words], ["unsavedElsewhere", "3"]);
	// One of them is deleted, and the list is told anew.
	assert.equal((await table.session.order({ kind: "deleteCopy", file: files![1]!.file }, undefined)).kind, "done");
	assert.deepEqual([table.editor.old.count, table.editor.old.bytes], [1, 174e6]);
	backend.editor.holds = ["night-7", "night-8"];
	const other = new Table();
	await other.open("result-2", "night-2");
	assert.deepEqual(
		[other.editor.phase, other.editor.trouble, other.editor.words],
		["closed", "noMemory", "night-7, night-8"],
	);
});

it("doesn't call a backend that still computes away", async (t) => {
	const late = AbortSignal.timeout.bind(AbortSignal);
	// What waits for a picture gives up at once here.
	t.mock.method(AbortSignal, "timeout", (ms: number) => late(ms === 290_000 ? 50 : ms));
	backend.instead.set("/create", (_request, response) => {
		setTimeout(() => response.destroy(), 300);
	});
	const table = new Table();
	await table.open();
	assert.deepEqual([table.editor.phase, table.editor.trouble], ["closed", "slow"]);
});
