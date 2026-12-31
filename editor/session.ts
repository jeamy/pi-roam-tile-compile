// The live editor of one table: its steps, and the backend's session that computes them. One command goes after the
// other. The steps are the table's: a session that ran out, a backend started anew or someone else's work on the same
// run loses none of them.
//
// The backend keeps one list of steps and one working copy per run, and whoever writes last wins. So before each command
// that writes, its list is read: when it isn't what this table wrote last, nothing is sent, and people choose.
import { createHash } from "node:crypto";
import { BackendFailure, isAway } from "../backend/failure.ts";
import { type RunFile, readFiles } from "../backend/http.ts";
import { editorPicks, resultAmong } from "../backend/picture.ts";
import type { Run } from "../contract.ts";
import { Calls, type Changed, exportFile, isGone, type Stand } from "./calls.ts";
import {
	type Aside,
	CLOSED,
	type Done,
	type EditedRun,
	type Editor,
	type KeptEditor,
	type Left,
	MEMORY_MOST,
	memoryFor,
	NO_EDITOR,
	type Order,
	type Seeing,
	type Step,
	sameSteps,
	stepsMost,
	type Trouble,
} from "./model.ts";
import { COMMANDS, commandStep, cropFits, isStep, presetId, startOf } from "./operations.ts";
import { isUnclear } from "./result.ts";
import type { EditState } from "./writing.ts";

/** What of the table's shown run the editor needs. */
export type Result = { readonly run: Run; readonly source: string };
/** How the run a table edits stands. `source`: the key of its result now, undefined where the table doesn't know it. */
export type Standing = {
	readonly computing: boolean;
	/** A resume of it was sent without an answer, and may still begin. */
	readonly sent: boolean;
	/** Any run is computed at the backend. */
	readonly runs: boolean;
	readonly source: string | undefined;
};

/** Pictures kept: the steps taken back and forth, and the looks. A picture of 14 megapixels has some MiB. */
const PICTURES = 8;
const LOOKS = 4;

/** The backend drops a session unused for this long, once it begins another one. */
const FORGOTTEN_MS = 1_800_000;
/** For how long the end of a session is tried once nobody is at the table. */
const LEAVE_MS = 60_000;

const done = (kind: Done["kind"] = "done", file = "", exists = false): Done => ({
	...{ kind, file, exists },
	...{ bytes: 0, beside: false, files: [] },
});

/** Holds the work on one run of one backend together, over all tables of this Pi. */
const lines = new Map<string, Promise<unknown>>();
function inLine<T>(key: string, work: () => Promise<T>): Promise<T> {
	const before = lines.get(key) ?? Promise.resolve();
	const now = before.catch(() => {}).then(work);
	const settled = now.catch(() => {});
	lines.set(key, settled);
	void settled.then(() => {
		if (lines.get(key) === settled) lines.delete(key);
	});
	return now;
}

/** Thrown inside a command: the backend's saved steps are others. */
class Foreign extends Error {
	readonly theirs: Step[];
	constructor(theirs: Step[]) {
		super("tile-compile: the backend's saved steps are others");
		this.theirs = theirs;
	}
}

/** Who has a run's folder: a run, one that was sent and may still begin, or a tool; `""` for nobody. */
export type Taken = "computing" | "sent" | "tool" | "";
/** Who may work in the run's folder: see `writing.ts`. */
export type Guard = {
	/** Takes the folder before something is written into it, or a session begun with the run's files; else who has it. */
	readonly claim: (run: EditedRun, signal: AbortSignal, files?: readonly RunFile[]) => Promise<Taken>;
	/** What the editor does there from now on. */
	readonly note: (run: EditedRun | null, state: EditState | undefined) => void;
};
const TAKEN = { computing: "computing", sent: "maybeComputing", tool: "toolWrites" } as const;
const UNGUARDED: Guard = { claim: async () => "", note: () => {} };

/** Thrown inside a command whose giver may no longer give it. */
class Denied extends Error {}

/** With these the backend may still have the picture: it stays open. */
const STAYING: ReadonlySet<Trouble> = new Set(["computing", "maybeComputing", "toolWrites"]);

/** Thrown before a session is begun that would mix two results: the reason is the trouble. */
class Unfit extends Error {
	readonly trouble: Trouble;
	constructor(trouble: Trouble) {
		super(`tile-compile: no session can be begun: ${trouble}`);
		this.trouble = trouble;
	}
}

export class EditorSession {
	readonly #tell: (editor: Editor) => void;
	readonly #keep: (kept: KeptEditor) => Promise<unknown>;
	readonly #standing: (run: EditedRun, signal: AbortSignal) => Promise<Standing>;
	readonly #guard: Guard;
	#address = "";
	#calls: Calls | undefined;
	#life = new AbortController();
	#kept: KeptEditor = NO_EDITOR;
	#editor: Editor = CLOSED;
	/** The steps the backend saved last for this table; undefined while it couldn't save them. */
	#saved: Step[] | undefined;
	/** A session begun and not kept yet: when that fails it is ended again. */
	#fresh: { readonly session: string; readonly run: EditedRun } | undefined;
	readonly #pictures = new Map<string, Uint8Array>();
	readonly #looks = new Map<string, Uint8Array>();
	/** The run whose folder the command under way has taken. */
	#claimed: EditedRun | undefined;
	#line: Promise<unknown> = Promise.resolve();
	/** Asks for the right of who gave the order under way. */
	#allowed: () => Promise<void> = async () => {};
	#count = 0;

	/** `keep` stores what has to outlive this; nothing is begun again before it is done. */
	constructor(
		tell: (editor: Editor) => void,
		keep: (kept: KeptEditor) => Promise<unknown>,
		standing: (run: EditedRun, signal: AbortSignal) => Promise<Standing>,
		guard = UNGUARDED,
	) {
		this.#guard = guard;
		this.#tell = tell;
		this.#keep = keep;
		this.#standing = standing;
	}

	/** Begins with what the table kept. The backend is only asked whether it still has the session. */
	start(address: string | undefined, kept: KeptEditor): void {
		this.stop();
		this.#life = new AbortController();
		this.#address = address ?? "";
		this.#calls = address === undefined ? undefined : new Calls(address);
		this.#kept = kept;
		this.#pictures.clear();
		this.#looks.clear();
		this.#saved = undefined;
		const { run, source, steps, redo, asides } = kept;
		const phase = run === null ? "closed" : "paused";
		this.#set({ ...CLOSED, phase, run, source, steps, redo, asides, ...sizes(kept), unknownCopy: kept.unknown });
		// Ended meanwhile, nobody is there to be told.
		if (kept.session !== "") void this.#next("", () => this.#resume()).catch(() => {});
	}

	stop(): void {
		this.#life.abort();
	}

	/** Ends the session and goes to the backend at `address`: the steps are of a run of the one before. */
	move(address: string | undefined): Promise<void> {
		return this.#next("close", async () => {
			await this.#release();
			const none = { ...NO_EDITOR, left: this.#kept.left };
			this.start(address, none);
			await this.#keep(none);
		});
	}

	/** Nobody is at the table any more: the session is ended, the steps stay with the table. */
	async leave(): Promise<void> {
		await this.#line;
		const { session, run } = this.#kept;
		const signal = AbortSignal.timeout(LEAVE_MS);
		if (session !== "" && run !== null) {
			await inLine(`${this.#address} ${run.id}`, () => this.#end(session, run.id, signal)).catch(() => {});
		}
		// Also where no answer came and there is no session to end: nobody could take the note back after this.
		this.#guard.note(null, undefined);
		this.stop();
	}

	/** The picture with `key`, undefined when it isn't kept any more. */
	picture(key: string): Uint8Array | undefined {
		return this.#pictures.get(key) ?? this.#looks.get(key);
	}

	/**
	 * Carries out `order` after what is under way. `allowed` refuses who may no longer give it: it is asked once its turn
	 * comes, and again before what is saved is written over.
	 */
	order(order: Order, result: Result | undefined, allowed = async () => {}): Promise<Done> {
		const run = order.kind === "open" ? result?.run.id : undefined;
		return this.#next(order.kind, () => this.#as(allowed, () => this.#carry(order, result)), run);
	}

	async #as<T>(allowed: () => Promise<void>, act: () => Promise<T>): Promise<T> {
		await allowed();
		this.#allowed = async () => {
			await allowed().catch((cause: unknown) => {
				throw new Denied("tile-compile: no longer allowed", { cause });
			});
		};
		try {
			return await act();
		} catch (error) {
			throw error instanceof Denied ? error.cause : error;
		} finally {
			this.#allowed = async () => {};
		}
	}

	/** What `step` would make of the picture `seen`: the key of a picture, or why there is none. */
	look(seen: string, step: Step, allowed = async () => {}): Promise<{ readonly key: string; readonly words: string }> {
		return this.#next(undefined, async () => {
			await allowed();
			const nothing = { key: "", words: "" };
			if (!isStep(step) || !this.#sees(seen)) return nothing;
			try {
				const jpeg = await this.#alive((session) => this.#calls!.preview(session, step, this.#signal));
				this.#count += 1;
				const key = `look-${this.#count}-${keyOf(this.#kept, [step])}`;
				keepIn(this.#looks, LOOKS, key, jpeg);
				return { key, words: "" };
			} catch (error) {
				if (error instanceof BackendFailure && error.problem === "refused")
					return { key: "", words: wordsOf(error) };
				this.#troubled(error, false);
				return nothing;
			}
		});
	}

	/** The backend's values for the command `id`, made from the picture `seen`. */
	suggest(seen: string, id: string, allowed = async () => {}): Promise<Step | null> {
		const command = COMMANDS.find((one) => one.id === id);
		return this.#next("suggest", async () => {
			await allowed();
			const mode = command?.suggest;
			if (command === undefined || mode === undefined || !this.#sees(seen)) return null;
			try {
				const step = await this.#writing((session) =>
					this.#calls!.suggest(session, commandStep(command, startOf(command)), mode, this.#signal),
				);
				return step !== undefined && isStep(step) ? step : null;
			} catch (error) {
				this.#troubled(error, false);
				return null;
			}
		});
	}

	get #signal(): AbortSignal {
		return this.#life.signal;
	}

	/** One after the other; `busy` names what everyone sees under way, undefined for what is one person's alone. */
	#next<T>(busy: string | undefined, work: () => Promise<T>, other?: string): Promise<T> {
		const { signal } = this.#life;
		const now = this.#line.then(async () => {
			signal.throwIfAborted();
			const run = other ?? this.#kept.run?.id;
			if (busy !== undefined) this.#set({ busy: busy || "resume", trouble: "none", words: "" });
			try {
				const whole = async () => {
					try {
						return await work();
					} finally {
						await this.#dropFresh();
						this.#settle();
					}
				};
				return await (run === undefined ? whole() : inLine(`${this.#address} ${run}`, whole));
			} finally {
				if (busy !== undefined && !signal.aborted) this.#set({ busy: "" });
			}
		});
		this.#line = now.catch(() => {});
		return now;
	}

	/** Notes what is left in a run's folder once a command is done. */
	#settle(): void {
		const claimed = this.#claimed;
		this.#claimed = undefined;
		const { run, session } = this.#kept;
		const isUnclear = claimed !== undefined && this.#editor.trouble === "unclear";
		if (claimed !== undefined && (session === "" || run?.dir !== claimed.dir))
			this.#guard.note(claimed, isUnclear ? "open" : undefined);
		else this.#guard.note(run, run === null || session === "" ? undefined : isUnclear ? "open" : "idle");
	}

	/** Takes the run's folder until the command is done. */
	async #claim(run: EditedRun, files?: readonly RunFile[]): Promise<void> {
		const taken = await this.#guard.claim(run, this.#signal, files);
		if (taken !== "") throw new Unfit(TAKEN[taken]);
		this.#claimed = run;
	}

	#set(part: Partial<Editor>): void {
		if (this.#signal.aborted) return;
		this.#editor = { ...this.#editor, ...part };
		this.#tell(this.#editor);
	}

	/** Takes in the steps, kept with the table before anyone is told. */
	async #hold(part: Partial<KeptEditor>, more: Partial<Editor> = {}): Promise<void> {
		this.#signal.throwIfAborted();
		this.#kept = { ...this.#kept, ...part };
		await this.#keep(this.#kept);
		if (this.#fresh?.session === this.#kept.session) this.#fresh = undefined;
		const { run, source, steps, redo, asides } = this.#kept;
		const pictureOf = (of: readonly Step[]) => {
			const key = keyOf(this.#kept, of);
			return this.#pictures.has(key) ? key : "";
		};
		this.#set({
			...{ run, source, steps, redo, asides },
			...sizes(this.#kept),
			unknownCopy: this.#kept.unknown,
			picture: pictureOf(steps),
			before: steps.length === 0 ? "" : pictureOf(steps.slice(0, -1)),
			original: pictureOf([]),
			...more,
		});
	}

	#sees(seen: string): boolean {
		return this.#editor.phase === "open" && seen === keyOf(this.#kept, this.#kept.steps);
	}

	/** Says what went wrong. `unclear`: something was sent that may have been carried out. */
	#troubled(error: unknown, unclear: boolean): Done {
		this.#signal.throwIfAborted();
		if (error instanceof Denied) throw error;
		if (error instanceof Foreign) {
			this.#set({ phase: "conflict", theirs: error.theirs });
			return done("trouble");
		}
		if (error instanceof Unfit) {
			const paused = this.#editor.phase === "open" && !STAYING.has(error.trouble);
			this.#set({ trouble: error.trouble, words: "", ...(paused ? { phase: "paused" } : {}) });
			return done("trouble");
		}
		let trouble: Trouble = "refused";
		let words = "";
		if (isGone(error)) trouble = "gone";
		else if (isAway(error)) trouble = unclear ? "unclear" : "away";
		else if (error instanceof BackendFailure) {
			words = wordsOf(error);
			if (error.answer?.status === 409) trouble = "otherFolder";
			else if (error.answer?.code === "RENDER_FAILED") trouble = "unreadable";
			else if (error.answer === undefined && unclear) trouble = "unclear";
		} else throw error;
		const lost = trouble !== "refused" && trouble !== "otherFolder";
		this.#set({ trouble, words, ...(lost && this.#editor.phase === "open" ? { phase: "paused" } : {}) });
		return done("trouble");
	}

	/** Refuses to go on when the backend's saved steps aren't those this table knows of. */
	#unchanged(): Promise<void> {
		return this.#stillSaved(this.#kept.run!, this.#saved ?? this.#kept.steps);
	}

	/** Refuses to go on when the backend saved other steps than `known`: asked right before they are written over. */
	async #stillSaved(run: EditedRun, known: readonly Step[]): Promise<void> {
		const saved = await this.#calls!.saved(run.id, this.#signal);
		if (!sameSteps(saved.steps, known)) throw new Foreign(saved.steps);
		await this.#allowed();
	}

	/**
	 * Runs `call` with the session. One the backend no longer has did nothing: another is begun, and when it has the
	 * table's steps, `call` is run once more.
	 */
	async #alive<T>(call: (session: string) => Promise<T>): Promise<T> {
		try {
			return await call(this.#kept.session);
		} catch (error) {
			if (!isGone(error)) throw error;
		}
		// A new session would take back steps down to the result as it is now, and go on from the copy made of the old one.
		const { source, runs, computing, sent } = await this.#standing(this.#kept.run!, this.#signal);
		if (sent) throw new Unfit("maybeComputing");
		if (computing) throw new Unfit("computing");
		if (source === undefined) throw new Unfit("notShown");
		if (source !== this.#kept.source) throw new Unfit(isUnclear(source) ? "unclearResult" : "replaced");
		// It takes memory beside a run: that is asked for before.
		if (runs) throw new Unfit("gone");
		await this.#unchanged();
		const stand = await this.#begin();
		if (!sameSteps(stand.steps, this.#kept.steps)) throw new Foreign(stand.steps);
		await this.#hold({ session: stand.session });
		// Beginning took its time.
		await this.#unchanged();
		return call(stand.session);
	}

	/** As `#alive`, for what writes the run's saved steps. */
	async #writing<T>(call: (session: string) => Promise<T>): Promise<T> {
		await this.#unchanged();
		return this.#alive(call);
	}

	/**
	 * A new session for the kept run, and what it holds: the backend takes up the steps it saved. The one before is ended
	 * by then.
	 */
	async #begin(run = this.#kept.run!): Promise<Stand & { readonly steps: Step[] }> {
		// The result may be half written.
		const { computing, sent } = await this.#standing(run, this.#signal);
		if (sent) throw new Unfit("maybeComputing");
		if (computing) throw new Unfit("computing");
		const began = Date.now();
		const stand = await this.#calls!.create(run, this.#signal);
		this.#fresh = { session: stand.session, run };
		const { steps } = await this.#calls!.state(stand.session, false, this.#signal);
		// The backend looks for forgotten sessions as it begins one.
		const left = this.#kept.left.filter(
			({ address, at }) => address !== this.#address || began - Date.parse(at) <= FORGOTTEN_MS,
		);
		this.#kept = { ...this.#kept, left };
		return { ...stand, steps };
	}

	/**
	 * Whether the backend is rid of `session` of `run`. Its end writes its steps as the run's: it isn't asked for while the
	 * backend has others.
	 */
	async #end(session: string, run: string, signal = this.#signal): Promise<boolean> {
		const calls = this.#calls!;
		try {
			const { steps } = await calls.state(session, false, signal);
			if (!sameSteps((await calls.saved(run, signal)).steps, steps)) return false;
			await calls.close(session, signal);
			return true;
		} catch (error) {
			if (isGone(error)) return true;
			if (error instanceof BackendFailure) return false;
			throw error;
		}
	}

	#leftOf(session: string, { id, name }: EditedRun, steps: readonly Step[], redo = 0): Left {
		const bytes = memoryFor(this.#kept.pixels, steps.length + redo);
		const at = new Date().toISOString();
		return { address: this.#address, session, run: id, name, steps: [...steps], bytes, at };
	}

	/** Ends the kept session, and the ones left that can be by now: the backend has one of this table at most. */
	async #release(): Promise<void> {
		const { session, run, steps, redo } = this.#kept;
		const left: Left[] = [];
		for (const one of this.#kept.left) {
			// Not asked for by its name: that would count as a use of it, and the backend keep it longer.
			const saved =
				one.address === this.#address
					? await this.#calls!.saved(one.run, this.#signal).catch(() => undefined)
					: undefined;
			const isFree = saved !== undefined && sameSteps(saved.steps, one.steps);
			if (!isFree || !(await this.#end(one.session, one.run))) left.push(one);
		}
		if (session !== "" && run !== null && !(await this.#end(session, run.id)))
			left.push(this.#leftOf(session, run, steps, redo.length));
		if (session === "" && left.length === this.#kept.left.length) return;
		await this.#hold({ session: "", left }, this.#editor.phase === "open" ? { phase: "paused" } : {});
	}

	/** Ends a session that was begun for something that then failed. */
	async #dropFresh(): Promise<void> {
		const fresh = this.#fresh;
		if (fresh === undefined) return;
		this.#fresh = undefined;
		const signal = AbortSignal.timeout(LEAVE_MS);
		if (await this.#end(fresh.session, fresh.run.id, signal).catch(() => false)) return;
		if (this.#signal.aborted) return;
		await this.#hold({ left: [...this.#kept.left, this.#leftOf(fresh.session, fresh.run, [])] });
	}

	/**
	 * What people have to know before a session of `run` with `count` steps is begun, undefined when there is nothing: a
	 * run is computed beside it, it takes much memory, or the backend may take another file than the one shown.
	 */
	async #question(run: EditedRun, count: number, files: readonly RunFile[]): Promise<Done | undefined> {
		const [{ computing, runs, sent }, saved] = await Promise.all([
			this.#standing(run, this.#signal),
			this.#calls!.saved(run.id, this.#signal),
		]);
		if (sent) throw new Unfit("maybeComputing");
		if (computing) throw new Unfit("computing");
		const steps = Math.max(count, saved.steps.length + saved.redo.length);
		const left = this.#kept.left.reduce((sum, { bytes }) => sum + bytes, 0);
		const bytes = memoryFor(pixelsOf(files), steps);
		const picks = editorPicks(files);
		const isSure = picks.length === 1 && picks[0] === resultAmong(files)?.path;
		if (!runs && bytes + left <= MEMORY_MOST && isSure) return undefined;
		return { ...done("ask"), bytes, beside: runs, files: isSure ? [] : picks };
	}

	#draw(steps: readonly Step[], jpeg: Uint8Array, kept = this.#kept): void {
		// The unedited picture stays: it is what the edited one is compared with.
		keepIn(this.#pictures, PICTURES, keyOf(kept, steps), jpeg, keyOf(kept, []));
	}

	/** Goes on with the session of before if the backend still has it with the table's steps; nothing is begun. */
	async #resume(): Promise<boolean> {
		try {
			const held = await this.#calls!.state(this.#kept.session, true, this.#signal);
			if (!sameSteps(held.steps, this.#kept.steps)) return false;
			this.#draw(held.steps, held.jpeg!);
			await this.#hold({}, { phase: "open", width: held.width, height: held.height });
			await this.#readPresets();
			return true;
		} catch (error) {
			if (this.#signal.aborted || error instanceof BackendFailure) return false;
			throw error;
		}
	}

	async #readPresets(): Promise<void> {
		const presets = await this.#calls!.presets(this.#signal).catch(() => undefined);
		if (presets !== undefined) this.#set({ presets });
	}

	async #carry(order: Order, result: Result | undefined): Promise<Done> {
		if (this.#calls === undefined) return this.#fail("away");
		if (order.kind === "open") return this.#open(result, order.sure);
		if (order.kind === "dropAside") {
			await this.#hold({ asides: this.#kept.asides.filter(({ id }) => id !== order.id) });
			return done();
		}
		if (order.kind === "readPresets") {
			await this.#readPresets();
			return done();
		}
		if (this.#kept.run === null) return done("moved");
		if (order.kind === "close") return this.#close();
		// Its picture may be gone from the backend: the steps go onto the new result all the same.
		if (order.kind === "restart" && this.#editor.phase === "paused") return this.#onSeen(order, result);
		if ("seen" in order) return this.#sees(order.seen) ? this.#onSeen(order, result) : done("moved");
		const { phase, theirs } = this.#editor;
		// Chosen over a list that isn't the one shown by now.
		if (!("shown" in order) || phase !== "conflict" || theirs === null || !sameSteps(theirs, order.shown))
			return done("moved");
		if (order.kind === "takeTheirs") return this.#open(this.#own(), order.sure, order.shown);
		const { source } = await this.#standing(this.#kept.run, this.#signal);
		return this.#anew(source ?? this.#kept.source, order.sure, order.shown);
	}

	/** Carries out what was meant for the picture as it is. */
	async #onSeen(order: Seeing, result: Result | undefined): Promise<Done> {
		const run = this.#kept.run!;
		switch (order.kind) {
			case "apply":
				return isStep(order.step) && cropFits(order.step, this.#editor.width, this.#editor.height)
					? this.#add([order.step])
					: this.#fail("refused");
			case "reuse": {
				const { asides } = this.#kept;
				const aside = asides.find(({ id }) => id === order.id);
				if (aside === undefined) return done("moved");
				return this.#add(aside.steps, { asides: asides.filter((one) => one !== aside) });
			}
			case "undo":
			case "redo":
				return this.#step(order.kind);
			case "reset":
				return this.#reset();
			case "restart":
				// The run was computed anew: its steps go onto the new result.
				if (result === undefined || result.run.id !== run.id || result.run.dir !== run.dir) {
					return this.#fail("noResult");
				}
				return this.#anew(result.source, order.sure, this.#saved ?? this.#kept.steps);
			case "applyPreset":
				return this.#preset(order.id);
			case "savePreset":
				return this.#savePreset(order.name, order.replace);
			case "export":
				return this.#export(order.format, order.sure, order.replace);
		}
	}

	#fail(trouble: Trouble, words = ""): Done {
		this.#set({ trouble, words });
		return done("trouble");
	}

	#own(): Result {
		const { run, source } = this.#kept;
		return { run: { ...run!, status: "", modified: "" }, source };
	}

	/**
	 * Edits `result`. Steps of before are kept aside unless the backend has just those for it. `shown`: the backend's
	 * steps as people saw them when they chose them.
	 */
	async #open(result: Result | undefined, sure: boolean, shown?: readonly Step[]): Promise<Done> {
		if (result === undefined) return this.#fail("noResult");
		const { id, dir, name } = result.run;
		const run = { id, dir, name };
		const before = this.#kept;
		if (this.#editor.phase === "paused" && before.run?.id === id && before.run.dir === dir) {
			if (before.session !== "" && (await this.#resume())) return done();
			// What the steps were made on is gone; they can go onto the new result (`restart`).
			if (before.steps.length > 0 && before.source !== result.source)
				return this.#fail(isUnclear(result.source) ? "unclearResult" : "replaced");
		}
		try {
			const files = await readFiles(this.#address, run, this.#signal);
			const question = sure ? undefined : await this.#question(run, 0, files);
			if (question !== undefined) return question;
			if (shown !== undefined) await this.#stillSaved(run, shown);
			await this.#claim(run, files);
			await this.#release();
			const stand = await this.#begin(run);
			if (shown !== undefined && !sameSteps(stand.steps, shown)) throw new Foreign(stand.steps);
			const saved = await this.#calls!.saved(id, this.#signal);
			this.#saved = saved.steps;
			const same = before.run?.id === id && before.run.dir === dir;
			const asides =
				same && sameSteps(before.steps, stand.steps)
					? before.asides
					: setAside(before.asides, before.run, before.steps);
			// Whose steps they are, and of which result, only this table knows of its own.
			const own = same && before.source === result.source && sameSteps(before.steps, stand.steps);
			const unknown = own ? before.unknown : stand.steps.length > 0 || hasCopy(files);
			// Steps the backend had for the same run were made on the result of then.
			const source = same && stand.steps.length > 0 && before.source !== "" ? before.source : result.source;
			const pixels = Math.max(pixelsOf(files), stand.width * stand.height);
			const redo = saved.redo;
			const kept = { run, source, session: stand.session, steps: stand.steps, redo, asides, pixels, unknown };
			this.#draw(stand.steps, stand.jpeg, { ...this.#kept, ...kept });
			await this.#hold(kept, {
				...{ phase: "open", theirs: null, width: stand.width, height: stand.height },
			});
			await this.#readPresets();
			return done();
		} catch (error) {
			return this.#troubled(error, false);
		}
	}

	/** Takes in a change the backend made: its session says what it holds now. */
	async #changed({ jpeg, saved }: Changed, part: Partial<KeptEditor> = {}): Promise<Done> {
		const { session } = this.#kept;
		const held = await this.#calls!.state(session, false, this.#signal);
		const pixels = Math.max(this.#kept.pixels, held.width * held.height);
		const next = { ...this.#kept, ...part, steps: held.steps, pixels };
		if (saved) this.#saved = held.steps;
		else this.#saved ??= this.#kept.steps;
		this.#draw(held.steps, jpeg, next);
		await this.#hold(next, {
			...{ phase: "open", theirs: null, width: held.width, height: held.height },
			...(saved ? {} : { trouble: "notSaved" as const }),
		});
		return done();
	}

	/** Sends a change; without an answer the session is asked what became of it. */
	async #send(change: (session: string) => Promise<Changed>, part?: Partial<KeptEditor>): Promise<Done> {
		try {
			await this.#claim(this.#kept.run!);
			await this.#unchanged();
		} catch (error) {
			return this.#troubled(error, false);
		}
		let changed: Changed;
		try {
			changed = await this.#alive(change);
		} catch (error) {
			if (error instanceof Denied || error instanceof Foreign || error instanceof Unfit)
				return this.#troubled(error, false);
			if (!isAway(error) && !(error instanceof BackendFailure && error.problem !== "refused")) {
				return this.#troubled(error, false);
			}
			try {
				const held = await this.#calls!.state(this.#kept.session, true, this.#signal);
				// It never arrived: the picture is as it was.
				if (sameSteps(held.steps, this.#kept.steps)) return this.#fail("away");
				changed = { jpeg: held.jpeg!, saved: true };
			} catch {
				// Steps it may have made are found when the editor is opened again; the table's own stay.
				return this.#troubled(error, true);
			}
		}
		try {
			return await this.#changed(changed, part);
		} catch (error) {
			return this.#troubled(error, true);
		}
	}

	#add(steps: readonly Step[], part: Partial<KeptEditor> = {}): Promise<Done> {
		const most = stepsMost(this.#kept.pixels);
		if (this.#kept.steps.length + steps.length > most) return Promise.resolve(this.#fail("tooMany", String(most)));
		return this.#send((session) => this.#calls!.apply(session, steps, this.#signal), { redo: [], ...part });
	}

	#step(kind: "undo" | "redo"): Promise<Done> {
		const { steps, redo } = this.#kept;
		if ((kind === "undo" ? steps : redo).length === 0) return Promise.resolve(done("moved"));
		const left = kind === "undo" ? [...redo, steps.at(-1)!] : redo.slice(0, -1);
		return this.#send((session) => this.#calls![kind](session, this.#signal), { redo: left });
	}

	/** Back to the result. The steps are kept aside, as the backend forgets them. */
	#reset(): Promise<Done> {
		const { run, steps, asides } = this.#kept;
		return this.#send((session) => this.#calls!.reset(session, this.#signal), {
			redo: [],
			unknown: false,
			asides: setAside(asides, run, steps),
		});
	}

	/**
	 * Begins from the result as it is now and applies the table's steps to it. `shown`: the backend's saved steps as people
	 * know them. They are replaced, and kept aside where they aren't the table's; other ones by now are shown instead.
	 */
	async #anew(source: string, sure: boolean, shown: readonly Step[]): Promise<Done> {
		const { run, steps } = this.#kept;
		try {
			const files = await readFiles(this.#address, run!, this.#signal);
			const question = sure ? undefined : await this.#question(run!, steps.length, files);
			if (question !== undefined) return question;
			await this.#claim(run!, files);
			await this.#stillSaved(run!, shown);
			const known = this.#saved !== undefined && sameSteps(this.#saved, shown);
			const others = known || sameSteps(steps, shown) ? [] : shown;
			const asides = setAside(this.#kept.asides, run, others, true);
			// The table's own too until they are applied: whatever happens on the way, they are there.
			await this.#hold({ asides: setAside(asides, run, steps) });
			const saved = await this.#endOver(shown);
			const stand = await this.#begin();
			// Once more, as beginning takes its time: the reset below drops what is saved.
			await this.#stillSaved(run!, saved);
			const clean = await this.#calls!.reset(stand.session, this.#signal);
			this.#saved = [];
			const pixels = Math.max(pixelsOf(files), stand.width * stand.height);
			this.#draw([], clean.jpeg, { ...this.#kept, source });
			await this.#hold(
				{ source, session: stand.session, steps: [], redo: [], pixels, unknown: false },
				{ phase: "open", theirs: null },
			);
			if (steps.length === 0) return await this.#changed(clean);
			return await this.#changed(await this.#calls!.apply(stand.session, steps, this.#signal), { asides });
		} catch (error) {
			return this.#troubled(error, true);
		}
	}

	/**
	 * Ends the kept session though its steps then replace `shown`, which people chose to and which are aside. Answers what
	 * the backend has saved after it.
	 */
	async #endOver(shown: readonly Step[]): Promise<readonly Step[]> {
		const { session } = this.#kept;
		if (session === "") return shown;
		let saved = shown;
		try {
			const { steps } = await this.#calls!.state(session, false, this.#signal);
			await this.#stillSaved(this.#kept.run!, shown);
			await this.#calls!.close(session, this.#signal);
			saved = steps;
		} catch (error) {
			if (!isGone(error)) throw error;
		}
		this.#saved = [...saved];
		// The working copy is still of the steps replaced here: should nothing be begun after this, that is said.
		const unknown = this.#kept.unknown || !sameSteps(shown, saved);
		await this.#hold({ session: "", unknown }, this.#editor.phase === "open" ? { phase: "paused" } : {});
		return saved;
	}

	async #preset(id: string): Promise<Done> {
		// It may have been replaced by a longer one since the list was read.
		await this.#readPresets();
		const count = this.#editor.presets.find((one) => one.id === id)?.steps;
		if (count === undefined) return done("moved");
		const most = stepsMost(this.#kept.pixels);
		if (this.#kept.steps.length + count > most) return this.#fail("tooMany", String(most));
		return this.#send((session) => this.#calls!.applyPreset(session, id, this.#signal), { redo: [] });
	}

	async #savePreset(name: string, replace: boolean): Promise<Done> {
		const id = presetId(name);
		if (id === "" || this.#kept.steps.length === 0) return this.#fail("refused");
		const file = `${id}.json`;
		await this.#readPresets();
		const exists = this.#editor.presets.some((one) => one.id === id);
		// As the person saw it: neither replaced unseen, nor a preset that is gone made anew under the old name.
		if (exists !== replace) return done("taken", file, exists);
		try {
			await this.#alive((session) =>
				replace
					? this.#calls!.replacePreset(session, id, this.#signal)
					: this.#calls!.savePreset(session, name, this.#signal),
			);
		} catch (error) {
			if (error instanceof BackendFailure && error.answer?.code === "CONFLICT") return done("taken", file, true);
			return this.#troubled(error, true);
		}
		await this.#readPresets();
		return done("done", file, true);
	}

	async #export(format: "png" | "fits", sure: boolean, replace: boolean): Promise<Done> {
		try {
			// A new session has another name: it is there before the name is shown.
			await this.#alive((session) => this.#calls!.state(session, false, this.#signal));
			const file = exportFile(this.#kept.session, format);
			const files = await readFiles(this.#address, this.#kept.run!, this.#signal);
			const exists = files.some(({ path }) => path === file);
			if (!sure) return done("ask", file, exists);
			if (exists !== replace) return done("taken", file, exists);
			await this.#claim(this.#kept.run!);
			await this.#allowed();
			return done("done", await this.#calls!.export(this.#kept.session, format, this.#signal), true);
		} catch (error) {
			return this.#troubled(error, sure);
		}
	}

	/** Frees the backend's memory. The table keeps the steps, and so does the backend for the run. */
	async #close(): Promise<Done> {
		await this.#release();
		this.#pictures.clear();
		this.#looks.clear();
		const steps = this.#kept.steps.length > 0;
		const { asides, left } = this.#kept;
		await this.#hold(steps ? {} : { ...NO_EDITOR, asides, left }, {
			...{ phase: steps ? "paused" : "closed", theirs: null, width: 0, height: 0 },
		});
		return done();
	}
}

/** What everyone sees of the memory held. */
const sizes = ({ pixels, left }: KeptEditor): Pick<Editor, "pixels" | "most" | "left"> => ({
	pixels,
	most: stepsMost(pixels),
	left: left.map(({ name, bytes, at }) => ({ name, bytes, at })),
});

/** The size of the result among `files`: three colours of 4 bytes a pixel. */
const pixelsOf = (files: readonly RunFile[]): number => Math.floor((resultAmong(files)?.size ?? 0) / 12);

/** Lists of steps kept aside, the oldest dropped beyond them. */
const ASIDES = 20;
/** `asides` with `steps` of `run` last, once however often they are put there. */
function setAside(
	asides: readonly Aside[],
	run: EditedRun | null,
	steps: readonly Step[],
	foreign = false,
): KeptEditor["asides"] {
	if (run === null || steps.length === 0) return [...asides];
	const from = JSON.stringify([run.id, run.dir, steps.map(({ type, params }) => [type, params])]);
	const id = createHash("sha256").update(from).digest("hex").slice(0, 24);
	const others = asides.filter((one) => one.id !== id);
	return [...others, { id, run: run.name, steps: [...steps], foreign }].slice(-ASIDES);
}

const wordsOf = ({ answer }: BackendFailure): string => answer?.words ?? "";
const hasCopy = (files: readonly RunFile[]) => files.some(({ path }) => path === "outputs/live_edit.fits");

/** A picture's key: what it was made from, so that going back and forth finds it again. */
function keyOf({ run, source }: KeptEditor, steps: readonly Step[]): string {
	const from = JSON.stringify([run?.id, run?.dir, source, steps.map(({ type, params }) => [type, params])]);
	return createHash("sha256").update(from).digest("hex").slice(0, 24);
}

/** Puts `bytes` last into `pictures`, the oldest beyond `most` out; `pinned` stays. */
function keepIn(pictures: Map<string, Uint8Array>, most: number, key: string, bytes: Uint8Array, pinned = ""): void {
	pictures.delete(key);
	pictures.set(key, bytes);
	for (const old of [...pictures.keys()]) {
		if (pictures.size <= most) return;
		if (old !== pinned) pictures.delete(old);
	}
}
