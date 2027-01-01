// The made-up backend's live editor: sessions with their steps, what it saves per run, presets and exports, answering as
// the real one does. What a command does to the made-up picture is made up too.
import type { FakeRun } from "./fake-backend.ts";
import { type Colour, FIELD, jpegOf, type Squares } from "./fake-picture.ts";

type Operation = { type: string; params: Record<string, unknown>; source?: string };
type Session = {
	/** The result it was made on, by the backend's own knowledge, and the version of the copy it saved last. */
	of: Squares | undefined;
	rev: number;
	kept: boolean;
	run: FakeRun;
	original: Squares;
	base: Squares;
	steps: Operation[];
	redo: Operation[];
};
type Saved = { steps: Operation[]; redo: Operation[] };
type Answer = { value: object; code?: number; jpeg?: Buffer };

const error = (code: string, status: number, message = code): Answer => ({
	value: { error: true, code, message },
	code: status,
});
const GONE = error("SESSION_NOT_FOUND", 404, "session not found");

const amount = ({ params }: Operation, ...keys: string[]) =>
	keys.map((key) => params[key]).find((value) => typeof value === "number") ?? 0;

function applied(picture: Squares, operation: Operation): Squares {
	const { type, params } = operation;
	if (type === "crop" || type === "crop_rotated") {
		const n = (key: string) => Number(params[key]);
		const [w, h] = [n("w"), n("h")];
		const [x0, y0] = type === "crop" ? [n("x"), n("y")] : [n("cx") - w / 2, n("cy") - h / 2];
		return {
			wide: Math.max(1, Math.round(w / 8)),
			high: Math.max(1, Math.round(h / 8)),
			at: (x, y) => picture.at(x + Math.round(x0 / 8), y + Math.round(y0 / 8)),
		};
	}
	const by = Number(amount(operation, "midtones", "amount", "strength", "black", "black_point"));
	const change = (colour: Colour): Colour => {
		const grey = (colour[0] + colour[1] + colour[2]) / 3;
		return colour.map((value) => {
			if (type === "contrast") return 0.5 + (value - 0.5) * (1 + by);
			if (type === "saturation") return grey + (value - grey) * (1 + by);
			if (type === "invert") return 1 - value;
			return value + by * 0.4;
		}) as unknown as Colour;
	};
	return { ...picture, at: (x, y) => change(picture.at(x, y)) };
}

export class FakeEditor {
	readonly sessions = new Map<string, Session>();
	/** Saved per run's id: the steps, and whether the working copy is there. */
	readonly saved = new Map<string, Saved>();
	readonly presets = new Map<string, { name: string; steps: Operation[] }>();
	/** The unedited picture of a run, by its id. */
	readonly results = new Map<string, Squares>();
	closed = 0;
	/** Whether it names the file it edits and tells what it could not write, as it does since tile_compile 790d0b05. */
	isNew = true;
	/** Whether it knows of what its copy is and who saved last, as since tile_compile 6377fa2c. */
	binds = process.env.FAKE_EDITOR !== "older";
	/** Of the copy saved of a run: the result it was made on, undefined when nobody knows, and its version. */
	readonly copies = new Map<string, { of: Squares | undefined; rev: number }>();
	/** What the next session of a run was told to go on with. */
	readonly chosen: string[] = [];
	/** The sizes of the earlier copies it kept, and the steps of another session it could not save. */
	old: number[] = [];
	unsaved: number | undefined;
	/** The runs whose unsaved sessions hold its memory. */
	holds: string[] = [];
	/** Why it can't open the result, with the files in question. */
	undecided: { code: "RESULT_AMBIGUOUS" | "RESULT_MISSING"; candidates: string[] } | undefined;
	/** Why nothing can be written into the run's folder, `""` while it can. A new one alone says so. */
	full = "";
	/** The working copy is damaged: made anew by the next session. */
	damaged = false;
	/** The most sessions there were at once. */
	most = 0;
	#made = 0;

	/** Every session gone, as after the backend was started anew. */
	forget(): void {
		this.sessions.clear();
	}

	/** The unedited picture of `run`, as the backend shows a result. */
	result(run: string) {
		const picture = this.results.get(run) ?? FIELD;
		return { width: picture.wide * 8, height: picture.high * 8, jpeg: jpegOf(picture) };
	}

	/** What someone else does to the run in v3: another session writes its steps over the saved ones. */
	elsewhere(run: string, ...steps: Operation[]): void {
		this.saved.set(run, { steps, redo: [] });
		this.#wrote(run, this.results.get(run) ?? FIELD);
	}
	/** Notes that the copy of `run` is of `of` now; who has an earlier one can save no more. */
	#wrote(run: string, of: Squares | undefined): number {
		const rev = (this.copies.get(run)?.rev ?? 0) + 1;
		this.copies.set(run, { of, rev });
		return rev;
	}
	#isOutdated(session: Session): boolean {
		return this.binds && (this.copies.get(session.run.id)?.rev ?? 0) !== session.rev;
	}

	#drawn(session: Session): Squares {
		return session.steps.reduce(applied, session.base);
	}
	#shown(session: Session) {
		const picture = this.#drawn(session);
		return {
			image_base64: jpegOf(picture).toString("base64"),
			image_mime: "image/jpeg",
			can_undo: session.steps.length > 0,
			can_redo: session.redo.length > 0,
			image_width: picture.wide * 8,
			image_height: picture.high * 8,
		};
	}
	#save(session: Session): void {
		const { run, steps, redo } = session;
		this.saved.set(run.id, { steps: [...steps], redo: [...redo] });
		run.files["outputs/live_edit.fits"] = "fits";
		session.rev = this.#wrote(run.id, session.of);
	}

	/** The answer to a call below `/api/pi/live-image-chat`, undefined for one there isn't. */
	answer(
		path: string,
		body: Record<string, unknown>,
		query: URLSearchParams,
		runs: readonly FakeRun[],
	): Answer | undefined {
		if (path === "/history") {
			const { steps, redo } = this.saved.get(query.get("run_id") ?? "") ?? { steps: [], redo: [] };
			return { value: { operation_history: steps, redo_history: redo, chat_history: [], edit_history: [] } };
		}
		if (path === "/presets") {
			const items = [...this.presets].map(([id, { name, steps }]) => ({ id, name, operation_count: steps.length }));
			return { value: { items } };
		}
		if (path === "/create") return this.#create(body, runs);
		if (path === "/old-copies/delete") {
			this.old.splice(Number(/\.(\d+)\.old$/.exec(String(body.file))?.[1]), 1);
			return { value: { ok: true, old_copies: this.#copies() } };
		}
		const session = this.sessions.get(String(body.session_id ?? query.get("session_id")));
		if (session === undefined) return GONE;
		const changed = (more: object = {}): Answer => {
			const shown: Record<string, unknown> = { ...this.#shown(session), ...more };
			if (this.sizes && body.image === false) delete shown.image_base64;
			// Neither the copy nor the list: they belong together.
			if (this.full !== "") return { value: { ...shown, persisted: false, warnings: [this.#unwritten] } };
			this.#save(session);
			const isOld = this.binds && session.of !== (this.results.get(session.run.id) ?? FIELD);
			const warnings = isOld ? [{ code: "LIVE_EDIT_SOURCE_CHANGED", message: "made up" }] : [];
			return { value: { ...shown, persisted: true, warnings } };
		};
		const writes = ["", "/reapply", "/undo", "/redo", "/reset", "/presets/apply"].includes(path);
		if (writes && this.#isOutdated(session))
			return error("LIVE_SESSION_OUTDATED", 409, "made up: someone else was first");
		switch (path) {
			case "/image": {
				if (!this.sizes) return error("NOT_FOUND", 404);
				if (!query.has("edge")) return { value: {}, jpeg: jpegOf(this.#drawn(session)) };
				this.sized.push(Number(query.get("edge")));
				const { wide, high, at } = this.#drawn(session);
				const half = { wide: wide >> 1, high: high >> 1, at: (x: number, y: number) => at(2 * x, 2 * y) };
				return { value: {}, jpeg: jpegOf(half) };
			}
			case "/state": {
				const { image_base64, ...rest } = this.#shown(session);
				const image = query.get("image") === "1" ? { image_base64 } : {};
				return {
					value: {
						...rest,
						...image,
						operations: session.steps,
						operation_count: session.steps.length,
						...this.#named(false),
						...this.#keeps(session),
					},
				};
			}
			case "": {
				// Only values are proposed here: anything else would be applied.
				const operation = body.operation as Operation;
				this.#save(session);
				return {
					value: {
						...this.#shown(session),
						requires_confirmation: true,
						operations: [{ ...operation, params: { black: 0.0375, white: 1, gamma: 1 } }],
					},
				};
			}
			case "/reapply": {
				const operations = body.operations as Operation[];
				if (operations.some(({ type }) => type === "sharpen" && this.refuses))
					return error("REAPPLY_FAILED", 400, "an invented refusal");
				session.steps.push(...operations.map((one) => ({ ...one, source: "preset" })));
				session.redo = [];
				return changed({ ok: true });
			}
			case "/undo": {
				if (session.steps.length > 0) session.redo.push(session.steps.pop()!);
				return changed();
			}
			case "/redo": {
				if (session.redo.length > 0) session.steps.push(session.redo.pop()!);
				return changed();
			}
			case "/reset": {
				session.of = this.results.get(session.run.id) ?? FIELD;
				session.base = this.binds ? session.of : session.original;
				session.kept = false;
				[session.steps, session.redo] = [[], []];
				if (this.full !== "") {
					const { image_base64 } = this.#shown(session);
					return {
						value: { image_base64, image_mime: "image/jpeg", persisted: false, warnings: [this.#unwritten] },
					};
				}
				this.#save(session);
				this.saved.delete(session.run.id);
				const { image_base64 } = this.#shown(session);
				return { value: { image_base64, image_mime: "image/jpeg", can_undo: false, can_redo: false } };
			}
			case "/preview-operation": {
				const operation = body.operation as Operation;
				if (operation.type === "sharpen" && this.refuses)
					return error("PREVIEW_FAILED", 400, "an invented refusal");
				const picture = applied(this.#drawn(session), operation);
				return { value: { ok: true, image_base64: jpegOf(picture).toString("base64") } };
			}
			case "/presets/save-as": {
				const name = String(body.name);
				const id = name.replace(/\s/g, "_").replace(/[^\w.-]/g, "");
				if (this.presets.has(id)) return error("CONFLICT", 409, "Preset already exists");
				this.presets.set(id, { name, steps: [...session.steps] });
				return { value: { ok: true } };
			}
			case "/presets/save": {
				const preset = this.presets.get(String(body.preset_id));
				if (preset === undefined) return error("PRESET_NOT_FOUND", 404);
				preset.steps = [...session.steps];
				return { value: { ok: true } };
			}
			case "/presets/apply": {
				const preset = this.presets.get(String(body.preset_id));
				if (preset === undefined) return error("PRESET_NOT_FOUND", 404);
				session.steps.push(...preset.steps);
				session.redo = [];
				return changed();
			}
			case "/export": {
				const file = `outputs/live_image_export_${String(body.session_id).slice(0, 8)}.${body.format}`;
				session.run.files[file] = "made up";
				return { value: { ok: true, path: `${session.run.dir}/${file}`, format: body.format } };
			}
			case "/close": {
				if (this.#isOutdated(session)) {
					this.sessions.delete(String(body.session_id));
					this.closed += 1;
					return { value: { ok: true, outdated: true } };
				}
				if (this.full !== "") return error(this.#unwritten.code, 500, this.full);
				// Without a step nothing is written by a backend that knows what its copy is of.
				if (!this.binds || session.steps.length > 0 || session.redo.length > 0) this.#save(session);
				this.sessions.delete(String(body.session_id));
				this.closed += 1;
				return { value: { ok: true } };
			}
		}
		return undefined;
	}

	get #unwritten() {
		return { code: "LIVE_EDIT_WRITE_FAILED", message: this.full };
	}
	#copies() {
		return this.old.map((bytes, at) => ({ file: `outputs/live_edit.fits.${at}.old`, bytes, in_use: false }));
	}
	#keeps({ kept }: Session): object {
		return this.binds ? { kept_copy: kept } : {};
	}
	#named(how: boolean): object {
		if (!this.isNew) return {};
		return { result_file: "outputs/stacked_rgb_hms.fits", ...(how ? { result_source: "events" } : {}) };
	}

	/** Why the saved picture can't be told to have the saved steps in it, until people chose. */
	doubt: "copy_and_steps_differ" | "other_folder" | undefined;

	/** Whether it makes a picture in a wanted size, as since tile_compile 32826a6e, and those it made. */
	sizes = true;
	readonly sized: number[] = [];

	/** Whether the command `sharpen` is refused. */
	refuses = false;

	#create(body: Record<string, unknown>, runs: readonly FakeRun[]): Answer {
		const run = runs.find(({ id, dir }) => id === body.run_id && dir === body.run_dir);
		if (run === undefined) return error("NOT_FOUND", 404);
		if (this.holds.length > 0) {
			const details = { unsaved: this.holds.map((run_id) => ({ run_id, session_id: "x", steps: 1 })) };
			return { value: { error: true, code: "LIVE_EDIT_MEMORY", message: "made up", details }, code: 503 };
		}
		if (this.undecided !== undefined) {
			const { code, candidates } = this.undecided;
			const value = { error: true, code, message: "made-up doubt", details: { candidates } };
			return { value, code: code === "RESULT_MISSING" ? 404 : 409 };
		}
		const warnings = this.damaged ? [{ code: "LIVE_EDIT_REBUILT", message: "made up" }] : [];
		this.damaged = false;
		if (this.unsaved !== undefined)
			warnings.push(
				Object.assign(
					{ code: "LIVE_SESSION_UNSAVED", message: "made up" },
					{ steps: this.unsaved, session_id: "x" },
				),
			);
		const old_copies = this.#copies();
		const original = this.results.get(run.id) ?? FIELD;
		let { steps, redo } = this.saved.get(run.id) ?? { steps: [], redo: [] };
		const copy = this.copies.get(run.id);
		const hasCopy = run.files["outputs/live_edit.fits"] !== undefined;
		let base = original;
		let kept = false;
		if (this.binds && hasCopy && (copy?.of !== original || this.doubt !== undefined)) {
			const token = `choice-${copy?.rev ?? 0}-${steps.length}`;
			if (body.choice === undefined || body.choice_token !== token) {
				const reason = this.doubt ?? (copy?.of === undefined ? "unknown_origin" : "source_changed");
				const details = {
					...{
						reason,
						operations: steps,
						steps_complete: true,
						can_rebuild: steps.length > 0 && reason !== "other_folder",
						can_keep: true,
					},
					...{ failed_step: null, choice_token: token },
				};
				const value = { error: true, code: "LIVE_EDIT_CHOICE_REQUIRED", message: "made-up question", details };
				return { value, code: 409 };
			}
			this.chosen.push(String(body.choice));
			this.doubt = undefined;
			kept = body.choice === "keep";
			if (kept) base = steps.reduce(applied, copy?.of ?? original);
			if (body.choice !== "rebuild") steps = [];
			redo = [];
			this.saved.set(run.id, { steps: [...steps], redo: [] });
			this.#wrote(run.id, original);
		}
		this.#made += 1;
		const id = `${String(this.#made).padStart(8, "a")}-made-up`;
		const rev = this.copies.get(run.id)?.rev ?? 0;
		const session = { run, original, of: original, kept, rev, base, steps: [...steps], redo: [...redo] };
		this.sessions.set(id, session);
		this.most = Math.max(this.most, this.sessions.size);
		return {
			value: {
				...{ session_id: id, run_id: run.id, resumed: steps.length > 0, warnings, old_copies },
				...this.#shown(session),
				...this.#named(true),
				...this.#keeps(session),
			},
		};
	}
}
