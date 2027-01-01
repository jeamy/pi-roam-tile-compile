// The backend's calls of the live editor, each answer checked here. None of them reaches a model: a step goes to
// `reapply`, which takes an operation as it is, and the text it can also read words from is never sent.
//
// What they write: every change of the picture writes the run's working copy (`outputs/live_edit.fits`) and the
// backend's list of steps; the run's own results are only read. `preview-operation` writes nothing.

import { BackendFailure } from "../backend/failure.ts";
import { getBytes, json, type Limits, MIB } from "../backend/http.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "../backend/parse.ts";
import { fromBase64 } from "../bytes.ts";
import { PICTURE_EDGE } from "../shell/runtime.ts";
import { type Choice, type Chosen, type OldCopies, type Preset, REASONS, type Step } from "./model.ts";
import { stepOf } from "./operations.ts";

const PATH = "/api/pi/live-image-chat";
// A picture of the full size, as text: a third longer than its bytes.
// Steps are computed before the answer: many of them on a large picture take minutes. Just below the 300 s after which
// `fetch` itself no longer waits for an answer to begin.
const PICTURE: Limits = { ms: 290_000, bytes: 96 * MIB };
const SMALL: Limits = { ms: 30_000, bytes: 16 * MIB };

export type Stand = {
	readonly session: string;
	readonly jpeg: Uint8Array;
	readonly width: number;
	readonly height: number;
	/** The run's file it edits, `""` from a backend that doesn't say. */
	readonly file: string;
	/** Nothing in the run names that file: it has the name the pipeline gives its last picture. */
	readonly byName: boolean;
	/** Why the backend made the working copy anew from the steps: `unreadable`, `missing`, `interrupted`; `""` when not. */
	readonly rebuilt: string;
	/** The earlier working copies it kept in the run's outputs/. */
	readonly old: OldCopies;
	/** Steps in another session of the run that the backend could not save, null without one. */
	readonly unsaved: number | null;
	/** The backend knows of what its copy is (since tile_compile 6377fa2c): of the result, or an older one that is `kept`. */
	readonly bound: boolean;
	readonly kept: boolean;
};
/** What a session holds. */
export type Held = {
	readonly steps: Step[];
	readonly width: number;
	readonly height: number;
	readonly file: string;
	readonly bound: boolean;
	readonly jpeg?: Uint8Array;
};
export type Changed = {
	readonly jpeg: Uint8Array;
	/** Whether the backend saved the steps too, and why not. */
	readonly saved: boolean;
	readonly words: string;
	/** The run's result was written again since the session began. */
	readonly outdated: boolean;
};

/** What the backend warns of: a text, or a code with its words. */
const warningsOf = (
	answer: Fields,
): readonly { readonly code: string; readonly words: string; readonly reason: string }[] =>
	listOf(answer.warnings).map((one) => {
		const { code, message, reason } = fieldsAt(one);
		return { code: textOf(code, 80), words: textOf(message, 600), reason: textOf(reason, 40) };
	});

/** The backend keeps a session it can't save, and says so with these. */
export const UNWRITTEN: ReadonlySet<string> = new Set(["LIVE_EDIT_WRITE_FAILED", "LIVE_SESSION_PERSIST_FAILED"]);

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

/** Whether `error` says that the backend has no such session (any more): then nothing was done. */
export const isGone = (error: unknown): boolean =>
	error instanceof BackendFailure && error.answer?.code === "SESSION_NOT_FOUND";

/** Whether someone else has saved steps of the run since the session did: nothing was done, and it can save no more. */
export const isOutdated = (error: unknown): boolean =>
	error instanceof BackendFailure && error.answer?.code === "LIVE_SESSION_OUTDATED";

/** What the backend asks when it can't tell that what is saved of a run is of its result; undefined for any other error. */
export function choiceOf(error: unknown): { readonly choice: Choice; readonly steps: Step[] } | undefined {
	if (!(error instanceof BackendFailure) || error.answer?.code !== "LIVE_EDIT_CHOICE_REQUIRED") return undefined;
	const details = error.answer.details ?? {};
	const failed = fieldsAt(details.failed_step);
	const steps = stepsOf(details.operations);
	const reason = REASONS.find((one) => one === details.reason) ?? "unknown_origin";
	const choice = {
		...{ reason, steps: steps.length, whole: details.steps_complete !== false },
		...{ canRebuild: details.can_rebuild === true, canKeep: details.can_keep === true },
		...{ failedStep: numberOf(failed.step) ?? 0, failedWords: textOf(failed.error, 600) },
		token: textOf(details.choice_token, 200),
	};
	return choice.token === "" ? undefined : { choice, steps };
}

function jpegOf(answer: Fields, what: string): Uint8Array {
	const text = answer.image_base64;
	if (typeof text !== "string") throw bad(what);
	const bytes = fromBase64(text);
	if (bytes === undefined || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw bad(what);
	return bytes;
}

/** Operations as steps. One without a type or values is none: the backend skips it too. */
export const stepsOf = (operations: unknown): Step[] =>
	listOf(operations).flatMap((one): Step[] => {
		const { type, params } = fieldsAt(one);
		return typeof type === "string" && type !== "" ? [stepOf(type.slice(0, 40), isFields(params) ? params : {})] : [];
	});
const operationOf = ({ type, params }: Step): Fields => ({ type, params: JSON.parse(params) as unknown });

function copiesOf(list: unknown): OldCopies {
	const files = listOf(list).map((one) => {
		const { file, bytes, in_use } = fieldsAt(one);
		return { file: textOf(file, 300), bytes: numberOf(bytes) ?? 0, inUse: in_use === true };
	});
	return { count: files.length, bytes: files.reduce((sum, { bytes }) => sum + bytes, 0), files };
}

export class Calls {
	readonly #address: string;
	/** The size pictures come in, 0 for the whole: then they are in the answers, else each is fetched by itself. */
	readonly edge: number;
	constructor(address: string, edge = PICTURE_EDGE) {
		this.#address = address;
		this.edge = edge;
	}

	/** Said along with what answers with a picture. A backend from before the sizes doesn't read it. */
	get #without(): Fields {
		return this.edge === 0 ? {} : { image: false };
	}

	/** The picture `answer` came with, or the session's as it is now. */
	async #picture(answer: Fields, session: string, what: string, signal: AbortSignal): Promise<Uint8Array> {
		if (this.edge === 0 || typeof answer.image_base64 === "string") return jpegOf(answer, what);
		const jpeg = await this.sized(session, this.edge, signal);
		if (jpeg === undefined) throw bad(what);
		return jpeg;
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

	/** Deletes an earlier working copy of `run`; answers those that are left. */
	async deleteCopy(run: { readonly id: string; readonly dir: string }, file: string, signal: AbortSignal) {
		const post = { run_id: run.id, run_dir: run.dir, file };
		return copiesOf((await this.#ask("/old-copies/delete", SMALL, signal, post)).old_copies);
	}

	/** Begins a session: the backend reads the result, and the working copy where there is one. */
	async create(
		run: { readonly id: string; readonly dir: string },
		signal: AbortSignal,
		chosen?: Chosen,
	): Promise<Stand> {
		const answer = await this.#ask("/create", PICTURE, signal, {
			...{ run_id: run.id, run_dir: run.dir },
			...(chosen === undefined ? {} : { choice: chosen.way, choice_token: chosen.token }),
			...this.#without,
		});
		const session = textOf(answer.session_id, 200);
		const [width, height] = [numberOf(answer.image_width), numberOf(answer.image_height)];
		if (session === "" || width === null || height === null) throw bad("a new session");
		const unsaved = listOf(answer.warnings)
			.map((one) => fieldsAt(one))
			.find(({ code }) => code === "LIVE_SESSION_UNSAVED");
		const rebuilt = warningsOf(answer).find(({ code }) => code === "LIVE_EDIT_REBUILT");
		return {
			...{ session, width, height, jpeg: await this.#picture(answer, session, "a new session", signal) },
			old: copiesOf(answer.old_copies),
			unsaved: unsaved === undefined ? null : (numberOf(unsaved.steps) ?? 0),
			...{ file: textOf(answer.result_file, 1000), byName: answer.result_source === "name" },
			rebuilt: rebuilt === undefined ? "" : rebuilt.reason || "unreadable",
			...{ bound: typeof answer.kept_copy === "boolean", kept: answer.kept_copy === true },
		};
	}

	/** What the session holds, with its picture when asked for. */
	async state(session: string, picture: boolean, signal: AbortSignal): Promise<Held> {
		const query = new URLSearchParams({ session_id: session, ...(picture && this.edge === 0 ? { image: "1" } : {}) });
		const answer = await this.#ask(`/state?${query}`, picture ? PICTURE : SMALL, signal);
		const [width, height] = [numberOf(answer.image_width), numberOf(answer.image_height)];
		if (!Array.isArray(answer.operations) || width === null || height === null) throw bad("a session");
		const held = {
			...{ steps: stepsOf(answer.operations), width, height, file: textOf(answer.result_file, 1000) },
			bound: typeof answer.kept_copy === "boolean",
		};
		if (!picture) return held;
		if (this.edge !== 0) {
			const jpeg = await this.sized(session, this.edge, signal);
			if (jpeg !== undefined) return { ...held, jpeg };
			// From before the sizes: asked once more, for all of it.
			const whole = new URLSearchParams({ session_id: session, image: "1" });
			return { ...held, jpeg: jpegOf(await this.#ask(`/state?${whole}`, PICTURE, signal), "a session's picture") };
		}
		return { ...held, jpeg: jpegOf(answer, "a session's picture") };
	}

	async #change(path: string, post: { readonly session_id: string } & Fields, signal: AbortSignal): Promise<Changed> {
		const answer = await this.#ask(path, PICTURE, signal, { ...post, ...this.#without });
		const saved = answer.persisted !== false;
		const warnings = warningsOf(answer);
		const why = warnings.find(({ code }) => UNWRITTEN.has(code)) ?? warnings.at(-1);
		const outdated = warnings.some(({ code }) => code === "LIVE_EDIT_SOURCE_CHANGED");
		const jpeg = await this.#picture(answer, post.session_id, path, signal);
		return { jpeg, saved, words: saved ? "" : (why?.words ?? ""), outdated };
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

	/** The session's picture with a longest edge of `edge`, 0 for all of it; undefined from a backend that makes none of its own sizes. */
	async sized(session: string, edge: number, signal: AbortSignal): Promise<Uint8Array | undefined> {
		const query = new URLSearchParams({ session_id: session, ...(edge === 0 ? {} : { edge: String(edge) }) });
		try {
			const bytes = await getBytes(this.#address, `${PATH}/image?${query}`, PICTURE, signal);
			return bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes : undefined;
		} catch (error) {
			if (error instanceof BackendFailure && error.answer?.status === 404 && !isGone(error)) return undefined;
			throw error;
		}
	}

	/** The picture as `step` would make it. */
	async preview(session: string, step: Step, signal: AbortSignal, edge = 0): Promise<Uint8Array> {
		// A backend from before the sizes doesn't read it, and answers with the whole picture.
		const size = edge === 0 ? {} : { edge };
		const post = { session_id: session, operation: operationOf(step), ...size };
		return jpegOf(await this.#ask("/preview-operation", PICTURE, signal, post), "a preview");
	}

	/**
	 * Values for `step` the backend derives from the picture. It notes the question with the session, so its saved steps are
	 * written anew, unchanged.
	 */
	async suggest(session: string, step: Step, mode: string, signal: AbortSignal): Promise<Step | undefined> {
		const post = { session_id: session, operation: operationOf(step), suggest: mode, ...this.#without };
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
		// Steps of its own that it could never save, while someone else saved theirs, are at the table.
		await this.#ask("/close", SMALL, signal, { session_id: session, discard: true });
	}
}

/** The file an export of `session` writes, below the run's folder: always the same one. */
export const exportFile = (session: string, format: "png" | "fits"): string =>
	`outputs/live_image_export_${session.slice(0, 8)}.${format}`;
