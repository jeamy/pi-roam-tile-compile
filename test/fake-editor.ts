// The made-up backend's live editor: sessions with their steps, what it saves per run, presets and exports, answering as
// the real one does. What a command does to the made-up picture is made up too.
import type { FakeRun } from "./fake-backend.ts";
import { type Colour, FIELD, jpegOf, type Squares } from "./fake-picture.ts";

type Operation = { type: string; params: Record<string, unknown>; source?: string };
type Session = { run: FakeRun; original: Squares; base: Squares; steps: Operation[]; redo: Operation[] };
type Saved = { steps: Operation[]; redo: Operation[] };
type Answer = { value: object; code?: number };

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
	/** The most sessions there were at once. */
	most = 0;
	#made = 0;

	/** Every session gone, as after the backend was started anew. */
	forget(): void {
		this.sessions.clear();
	}

	/** What someone else does to the run in v3: another session writes its steps over the saved ones. */
	elsewhere(run: string, ...steps: Operation[]): void {
		this.saved.set(run, { steps, redo: [] });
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
		const session = this.sessions.get(String(body.session_id ?? query.get("session_id")));
		if (session === undefined) return GONE;
		const changed = (more: object = {}): Answer => {
			this.#save(session);
			return { value: { ...this.#shown(session), ...more, persisted: true } };
		};
		switch (path) {
			case "/state": {
				const { image_base64, ...rest } = this.#shown(session);
				const image = query.get("image") === "1" ? { image_base64 } : {};
				return { value: { ...rest, ...image, operations: session.steps, operation_count: session.steps.length } };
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
				session.base = session.original;
				[session.steps, session.redo] = [[], []];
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
				this.#save(session);
				this.sessions.delete(String(body.session_id));
				this.closed += 1;
				return { value: { ok: true } };
			}
		}
		return undefined;
	}

	/** Whether the command `sharpen` is refused. */
	refuses = false;

	#create(body: Record<string, unknown>, runs: readonly FakeRun[]): Answer {
		const run = runs.find(({ id, dir }) => id === body.run_id && dir === body.run_dir);
		if (run === undefined) return error("NOT_FOUND", 404);
		const original = this.results.get(run.id) ?? FIELD;
		const { steps, redo } = this.saved.get(run.id) ?? { steps: [], redo: [] };
		this.#made += 1;
		const id = `${String(this.#made).padStart(8, "a")}-made-up`;
		const session = { run, original, base: original, steps: [...steps], redo: [...redo] };
		this.sessions.set(id, session);
		this.most = Math.max(this.most, this.sessions.size);
		return { value: { session_id: id, run_id: run.id, resumed: steps.length > 0, ...this.#shown(session) } };
	}
}
