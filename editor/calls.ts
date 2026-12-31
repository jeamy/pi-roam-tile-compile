// The backend's calls of the live editor, each answer checked here. None of them reaches a model: a step goes to
// `reapply`, which takes an operation as it is, and the text it can also read words from is never sent.
//
// What they write: every change of the picture writes the run's working copy (`outputs/live_edit.fits`) and the
// backend's list of steps; the run's own results are only read. `preview-operation` writes nothing.
import { BackendFailure } from "../backend/failure.ts";
import { json, type Limits, MIB } from "../backend/http.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "../backend/parse.ts";
import type { Preset, Step } from "./model.ts";
import { stepOf } from "./operations.ts";

const PATH = "/api/pi/live-image-chat";
// A picture of the full size, as text: a third longer than its bytes.
const PICTURE: Limits = { ms: 180_000, bytes: 96 * MIB };
const SMALL: Limits = { ms: 30_000, bytes: 16 * MIB };

export type Stand = {
	readonly session: string;
	readonly jpeg: Uint8Array;
	readonly width: number;
	readonly height: number;
};
/** What a session holds. */
export type Held = {
	readonly steps: Step[];
	readonly width: number;
	readonly height: number;
	readonly jpeg?: Uint8Array;
};
export type Changed = {
	readonly jpeg: Uint8Array;
	/** Whether the backend saved the steps too. */
	readonly saved: boolean;
};

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

/** Whether `error` says that the backend has no such session (any more): then nothing was done. */
export const isGone = (error: unknown): boolean =>
	error instanceof BackendFailure && error.answer?.code === "SESSION_NOT_FOUND";

function jpegOf(answer: Fields, what: string): Uint8Array {
	const text = answer.image_base64;
	if (typeof text !== "string") throw bad(what);
	const bytes = Buffer.from(text, "base64");
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw bad(what);
	return bytes;
}

/** Operations as steps. One without a type or values is none: the backend skips it too. */
export const stepsOf = (operations: unknown): Step[] =>
	listOf(operations).flatMap((one): Step[] => {
		const { type, params } = fieldsAt(one);
		return typeof type === "string" && type !== "" ? [stepOf(type.slice(0, 40), isFields(params) ? params : {})] : [];
	});
const operationOf = ({ type, params }: Step): Fields => ({ type, params: JSON.parse(params) as unknown });

export class Calls {
	readonly #address: string;
	constructor(address: string) {
		this.#address = address;
	}

	async #ask(path: string, limits: Limits, signal: AbortSignal, post?: Fields): Promise<Fields> {
		const answer = await json(this.#address, `${PATH}${path}`, limits, signal, post);
		if (!isFields(answer)) throw bad(path.split("?")[0]!);
		return answer;
	}

	/** The steps the backend saved of `run`: it keeps them by the run's id alone. */
	async saved(run: string, signal: AbortSignal): Promise<{ readonly steps: Step[]; readonly redo: Step[] }> {
		const answer = await this.#ask(`/history?${new URLSearchParams({ run_id: run })}`, SMALL, signal);
		if (!Array.isArray(answer.operation_history)) throw bad("the saved steps");
		return { steps: stepsOf(answer.operation_history), redo: stepsOf(answer.redo_history) };
	}

	/** Begins a session: the backend reads the result, and the working copy where there is one. */
	async create(run: { readonly id: string; readonly dir: string }, signal: AbortSignal): Promise<Stand> {
		const answer = await this.#ask("/create", PICTURE, signal, { run_id: run.id, run_dir: run.dir });
		const session = textOf(answer.session_id, 200);
		const [width, height] = [numberOf(answer.image_width), numberOf(answer.image_height)];
		if (session === "" || width === null || height === null) throw bad("a new session");
		return { session, width, height, jpeg: jpegOf(answer, "a new session") };
	}

	/** What the session holds, with its picture when asked for. */
	async state(session: string, picture: boolean, signal: AbortSignal): Promise<Held> {
		const query = new URLSearchParams({ session_id: session, ...(picture ? { image: "1" } : {}) });
		const answer = await this.#ask(`/state?${query}`, picture ? PICTURE : SMALL, signal);
		const [width, height] = [numberOf(answer.image_width), numberOf(answer.image_height)];
		if (!Array.isArray(answer.operations) || width === null || height === null) throw bad("a session");
		const held = { steps: stepsOf(answer.operations), width, height };
		return picture ? { ...held, jpeg: jpegOf(answer, "a session's picture") } : held;
	}

	async #change(path: string, post: Fields, signal: AbortSignal): Promise<Changed> {
		const answer = await this.#ask(path, PICTURE, signal, post);
		return { jpeg: jpegOf(answer, path), saved: answer.persisted !== false };
	}

	/** Applies steps in one go: all of them or none. */
	apply(session: string, steps: readonly Step[], signal: AbortSignal): Promise<Changed> {
		return this.#change(
			"/reapply",
			{ session_id: session, operations: steps.map(operationOf), origin: "dialog" },
			signal,
		);
	}
	undo(session: string, signal: AbortSignal): Promise<Changed> {
		return this.#change("/undo", { session_id: session }, signal);
	}
	redo(session: string, signal: AbortSignal): Promise<Changed> {
		return this.#change("/redo", { session_id: session }, signal);
	}
	/** Back to the result: the backend forgets the steps and writes the working copy anew. */
	reset(session: string, signal: AbortSignal): Promise<Changed> {
		return this.#change("/reset", { session_id: session }, signal);
	}
	applyPreset(session: string, id: string, signal: AbortSignal): Promise<Changed> {
		return this.#change("/presets/apply", { session_id: session, preset_id: id }, signal);
	}

	/** The picture as `step` would make it. */
	async preview(session: string, step: Step, signal: AbortSignal): Promise<Uint8Array> {
		const post = { session_id: session, operation: operationOf(step) };
		return jpegOf(await this.#ask("/preview-operation", PICTURE, signal, post), "a preview");
	}

	/**
	 * Values for `step` the backend derives from the picture. It notes the question with the session, so its saved steps are
	 * written anew, unchanged.
	 */
	async suggest(session: string, step: Step, mode: string, signal: AbortSignal): Promise<Step | undefined> {
		const post = { session_id: session, operation: operationOf(step), suggest: mode };
		const answer = await this.#ask("", PICTURE, signal, post);
		// Anything but a proposal would have been applied.
		if (answer.requires_confirmation !== true) throw bad("suggested values");
		return stepsOf(answer.operations)[0];
	}

	async presets(signal: AbortSignal): Promise<Preset[]> {
		const answer = await this.#ask("/presets", SMALL, signal);
		if (!Array.isArray(answer.items)) throw bad("the presets");
		return answer.items.flatMap((item): Preset[] => {
			const one = fieldsAt(item);
			const id = textOf(one.id, 80);
			if (id === "") return [];
			const steps = Math.max(0, Math.trunc(numberOf(one.operation_count) ?? 0));
			return [{ id, name: textOf(one.name, 200) || id, steps, updatedAt: textOf(one.updated_at, 40) }];
		});
	}
	/** Saves the session's steps under a new name; refused with `CONFLICT` when it is taken. */
	async savePreset(session: string, name: string, signal: AbortSignal): Promise<void> {
		await this.#ask("/presets/save-as", SMALL, signal, { session_id: session, name });
	}
	/** Puts the session's steps in the place of a preset's. */
	async replacePreset(session: string, id: string, signal: AbortSignal): Promise<void> {
		await this.#ask("/presets/save", SMALL, signal, { session_id: session, preset_id: id });
	}

	/** Writes the picture into the run's `outputs`; a file of the name is replaced. Answers its path. */
	async export(session: string, format: "png" | "fits", signal: AbortSignal): Promise<string> {
		const answer = await this.#ask("/export", { ...PICTURE, bytes: MIB }, signal, { session_id: session, format });
		const path = textOf(answer.path, 4096);
		if (path === "") throw bad("an export");
		return path;
	}

	/** Ends the session: the backend frees its pictures. It saves the steps first. */
	async close(session: string, signal: AbortSignal): Promise<void> {
		await this.#ask("/close", SMALL, signal, { session_id: session });
	}
}

/** The file an export of `session` writes, below the run's folder: always the same one. */
export const exportFile = (session: string, format: "png" | "fits"): string =>
	`outputs/live_image_export_${session.slice(0, 8)}.${format}`;
