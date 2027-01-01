// The live editor of one table: its steps, and the backend's session that computes them. One command goes after the
// other. The steps are the table's: a session that ran out, a backend started anew or someone else's work on the same
// run loses none of them.
//
// The backend keeps one list of steps and one working copy per run, and whoever writes last wins. So before each command
// that writes, its list is read: when it isn't what this table wrote last, nothing is sent, and people choose.

import { BackendFailure, isAway, problemOf } from "../backend/failure.ts";
import { type RunFile, readFiles, readPictureSize } from "../backend/http.ts";
import { fieldsAt, listOf, textOf } from "../backend/parse.ts";
import { editorPicks, resultAmong } from "../backend/picture.ts";
import type { Run } from "../contract.ts";
import { backendOf } from "../send-once.ts";
import { createHash } from "../shell/runtime.ts";
import type { Seat } from "../shell/seat.ts";
import { Calls, type Changed, choiceOf, exportFile, isGone, isOutdated, type Stand, UNWRITTEN } from "./calls.ts";
import {
	type Aside,
	type Chosen,
	CLOSED,
	type Done,
	type EditedRun,
	type Editor,
	type KeptEditor,
	keptText,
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
import { isCrop } from "./place.ts";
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
const SIZED = 16;

/** The backend drops a session unused for this long, once it begins another one. */
const FORGOTTEN_MS = 1_800_000;
/** For how long the end of a session is tried once nobody is at the table. */
const LEAVE_MS = 60_000;

const done = (kind: Done["kind"] = "done", file = "", exists = false): Done => ({
	...{ kind, file, exists },
	...{ bytes: 0, beside: false, files: [], choice: null },
});

type Begun = Stand & { readonly steps: Step[] };

/** Whether a backend names the file it edits, by its address: as its last answer had it. */
const namesFiles = new Map<string, boolean>();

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

/** The other pages that show the same steps, each with an editor of its own; one works at a time (`shell/seat.ts`). */
export type Others = Pick<Seat, "isMine" | "take" | "renew"> & {
	/** What the table has stored by now, by whomever. */
	readonly stored: () => KeptEditor;
};
/** Between two looks at a session whose steps aren't those stored: whoever works on it stores them a moment later. */
const SETTLE_MS = 300;
const SETTLES = 5;

/** Why a session stays with the backend. */
type Stays = Pick<Left, "why" | "words">;

/** Thrown inside a command whose giver may no longer give it. */
class Denied extends Error {}

/** Thrown inside a command when another page went on with another session meanwhile. */
class Moved extends Error {}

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

/**
 * Stores `kept` in the place of `before`. Answers undefined once it is, else what somebody else stored meanwhile, which then
 * stays.
 */
export type Keep = (kept: KeptEditor, before: KeptEditor) => Promise<KeptEditor | undefined>;

export class EditorSession {
	readonly #tell: (editor: Editor) => void;
	readonly #keep: Keep;
	readonly #others: Others | undefined;
	readonly #standing: (run: EditedRun, signal: AbortSignal) => Promise<Standing>;
	readonly #guard: Guard;
	#address = "";
	#calls: Calls | undefined;
	#life = new AbortController();
	#kept: KeptEditor = NO_EDITOR;
	/** What the table has of it. */
	#stored: KeptEditor = NO_EDITOR;
	#editor: Editor = CLOSED;
	/** The steps the backend saved last for this table; undefined while it couldn't save them. */
	#saved: Step[] | undefined;
	/** A session begun and not kept yet: when that fails it is ended again. */
	#fresh: { readonly session: string; readonly run: EditedRun } | undefined;
	readonly #pictures = new Map<string, Uint8Array>();
	readonly #looks = new Map<string, Uint8Array>();
	/** Pictures in a page's own size, by their key and that. */
	readonly #sized = new Map<string, Uint8Array>();
	/** The backend that makes none. */
	#unsized: string | undefined;
	/** How large the unedited picture is, and of which result. */
	#full = { of: "", width: 0, height: 0 };
	/** The run whose folder the command under way has taken. */
	#claimed: EditedRun | undefined;
	/** Nobody is at the table any more, and the object ends. */
	#leaving = false;
	#line: Promise<unknown> = Promise.resolve();
	/** Asks for the right of who gave the order under way. */
	#allowed: () => Promise<void> = async () => {};
	#count = 0;
	/** A question to the AI is under way: what changes in the session without the table is its doing. */
	#aiActs = false;

	/** `keep` stores what has to outlive this; nothing is begun again before it is done. */
	constructor(
		tell: (editor: Editor) => void,
		keep: Keep,
		standing: (run: EditedRun, signal: AbortSignal) => Promise<Standing>,
		guard = UNGUARDED,
		others?: Others,
	) {
		this.#others = others;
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
		this.#stored = kept;
		this.#pictures.clear();
		this.#looks.clear();
		this.#sized.clear();
		this.#saved = kept.saved === null ? undefined : [...kept.saved];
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
			await this.#keep(none, this.#stored);
			this.#stored = none;
		});
	}

	/** Nobody is at the table any more: the session is ended, the steps stay with the table. */
	async leave(): Promise<void> {
		this.#leaving = true;
		await this.#line;
		const { run } = this.#kept;
		// One that another page works in is that page's to end.
		const session = this.#isElsewhere ? "" : this.#kept.session;
		// Said before it is so: whoever comes as the session ends must not take it for an open one.
		if (session !== "") this.#set({ phase: this.#editor.phase === "open" ? "paused" : this.#editor.phase });
		const signal = AbortSignal.timeout(LEAVE_MS);
		if (session !== "" && run !== null) {
			await inLine(`${this.#address} ${run.id}`, () => this.#end(session, run.id, this.#known, signal)).catch(
				() => {},
			);
		}
		// Also where no answer came and there is no session to end: nobody could take the note back after this.
		this.#guard.note(null, undefined);
		this.stop();
	}

	/** The picture `name`, a key or with a size (`sizedKey`), undefined when it isn't kept any more. */
	async picture(name: string): Promise<Uint8Array | undefined> {
		const [key = "", size = "0"] = name.split("@");
		const whole = this.#pictures.get(key) ?? this.#looks.get(key);
		const edge = Number(size);
		if (whole === undefined || this.#unsized === this.#address) return whole;
		// What is held is the whole picture, or as large as it was fetched.
		const held = this.#calls?.edge ?? 0;
		if (!(edge >= 0) || edge === held) return whole;
		const kept = this.#sized.get(name);
		if (kept !== undefined) return kept;
		// The backend makes the picture of now alone, and knows steps of the AI before the table does.
		const isNow = () => !this.#aiActs && this.#sees(key);
		if (!isNow()) return whole;
		try {
			const made = await this.#calls!.sized(this.#kept.session, edge, this.#signal);
			if (made === undefined) this.#unsized = this.#address;
			if (made === undefined || !isNow()) return whole;
			keepIn(this.#sized, SIZED, name, made);
			return made;
		} catch {
			return whole;
		}
	}

	/**
	 * Carries out `order` after what is under way. `allowed` refuses who may no longer give it: it is asked once its turn
	 * comes, and again before what is saved is written over.
	 */
	order(order: Order, result: Result | undefined, allowed = async () => {}): Promise<Done> {
		// The object ends: the next one takes up the steps, and a session begun here would be nobody's.
		if (this.#leaving) return Promise.resolve(done("moved"));
		const run = order.kind === "open" ? result?.run.id : undefined;
		return this.#next(
			order.kind,
			() =>
				this.#as(allowed, () =>
					this.#carry(order, result).catch((error: unknown) => {
						if (error instanceof Moved) return done("moved");
						throw error;
					}),
				),
			run,
		);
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
	look(
		seen: string,
		step: Step,
		allowed = async () => {},
		edge = 0,
	): Promise<{ readonly key: string; readonly words: string }> {
		if (this.#leaving) return Promise.resolve({ key: "", words: "" });
		return this.#next(undefined, async () => {
			await allowed();
			const nothing = { key: "", words: "" };
			if (!isStep(step) || !this.#sees(seen) || this.#isElsewhere) return nothing;
			try {
				const jpeg = await this.#alive((session) => this.#calls!.preview(session, step, this.#signal, edge));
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
		if (this.#leaving) return Promise.resolve(null);
		return this.#next("suggest", async () => {
			await allowed();
			const mode = command?.suggest;
			if (command === undefined || mode === undefined || !this.#sees(seen) || this.#isElsewhere) return null;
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

	/** Says whether the AI may be at work in the session. Its steps are taken in by `heard`. */
	aiActs(acts: boolean): void {
		this.#aiActs = acts;
	}

	/** The backend's session while the editor is open, else `""`. */
	get session(): string {
		return this.#editor.phase === "open" && !this.#isElsewhere ? this.#kept.session : "";
	}

	/** Takes in what the AI did in the session by the backend's own tool. */
	async heard(): Promise<void> {
		if (this.#leaving) return;
		await this.#next(undefined, () => this.#takeAi());
	}

	/**
	 * Carries out `step`, which the AI asked for in `session`, or names `command` to people where it left the values to
	 * them. Only this table's open picture is reached, and only by adding to it.
	 */
	async aiWants(session: string, want: AiWant, allowed = async () => {}): Promise<void> {
		if (this.#leaving) return;
		await this.#next("ai", () =>
			this.#as(allowed, async () => {
				await this.#takeAi();
				if (this.session !== session || session === "") return;
				if ("command" in want) {
					if (COMMANDS.some(({ id }) => id === want.command)) this.#set({ named: want.command });
					return;
				}
				const { type, params } = want.step;
				const { width, height } = this.#editor;
				if (!isStep(want.step) || !cropFits(want.step, width, height)) this.#fail("refused");
				else await this.#add([{ type, params, ai: true }]);
			}),
		);
	}

	/** Takes in steps the backend's session has and the table doesn't, each marked as the AI's. */
	async #takeAi(): Promise<void> {
		const { session, steps, redo, run } = this.#kept;
		if (this.session === "") return;
		try {
			const calls = this.#calls!;
			if (sameSteps((await calls.state(session, false, this.#signal)).steps, steps)) return;
			const held = await calls.state(session, true, this.#signal);
			const saved = await calls.saved(run!.id, this.#signal);
			const isSaved = sameSteps(saved.steps, held.steps);
			if (isSaved) this.#saved = held.steps;
			let same = 0;
			while (same < steps.length && sameSteps(held.steps.slice(same, same + 1), steps.slice(same, same + 1)))
				same += 1;
			const gone = steps.slice(same);
			if (gone.some(({ ai }) => ai !== true)) {
				// People's steps are theirs to take back.
				await this.#claim(run!);
				await this.#rewrite(held.steps.length - same, gone);
				this.#set({ trouble: "aiUndid", words: "" });
				return;
			}
			const added = held.steps.slice(same).map((step) => ({ ...step, ai: true }));
			const jpeg = held.jpeg!;
			const after = added.length > 0 ? [] : [...redo, ...gone.toReversed()];
			await this.#changed({ jpeg, saved: isSaved, words: "", outdated: false }, { redo: after }, [
				...steps.slice(0, same),
				...added,
			]);
		} catch (error) {
			this.#troubled(error, false);
		}
	}

	/** Takes back the session's last `back` steps and applies `then`; without luck with them, `instead`. */
	async #rewrite(back: number, then: readonly Step[], instead?: readonly Step[]): Promise<Done> {
		const calls = this.#calls!;
		const { session, steps } = this.#kept;
		let changed: Changed | undefined;
		for (let n = 0; n < back; n += 1) changed = await calls.undo(session, this.#signal);
		const expected = [...steps.slice(0, steps.length - (instead ?? then).length), ...then];
		try {
			if (then.length > 0) changed = await calls.apply(session, then, this.#signal);
		} catch (error) {
			if (instead === undefined || !(error instanceof BackendFailure) || error.problem !== "refused") throw error;
			await this.#changed(await calls.apply(session, instead, this.#signal), { redo: [] }, steps);
			return this.#fail("refused", wordsOf(error));
		}
		return changed === undefined ? done("moved") : this.#changed(changed, { redo: [] }, expected);
	}

	/** Takes back the AI's step at `at`, and that alone. */
	async #remove(at: number): Promise<Done> {
		const { steps } = this.#kept;
		if (steps[at]?.ai !== true) return done("moved");
		if (at === steps.length - 1) return this.#step("undo");
		try {
			await this.#claim(this.#kept.run!);
			await this.#writing((session) => this.#calls!.state(session, false, this.#signal));
			return await this.#rewrite(steps.length - at, steps.slice(at + 1), steps.slice(at));
		} catch (error) {
			return this.#troubled(error, true);
		}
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
			if (busy !== undefined) this.#set({ busy: busy || "resume", trouble: "none", words: "", named: "" });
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
		const next = { ...this.#kept, ...part };
		const saved = this.#saved === undefined || sameSteps(this.#saved, next.steps) ? null : this.#saved;
		this.#kept = { ...next, saved: next.run === null ? null : saved };
		// Looking changes nothing, and writes nothing: another page may be at work on the same steps.
		const isMixed = keptText(this.#kept) !== keptText(this.#stored) && (await this.#store());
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
			...this.#fullSize({ ...this.#editor, ...more, steps }),
		});
		// The picture at hand is of this page's steps alone.
		if (isMixed) await this.#show(this.#kept);
		void this.#readFullSize();
	}

	/** Stores the steps. What others stored meanwhile is kept, and answered with true where the steps are others for it. */
	async #store(): Promise<boolean> {
		const own = this.#kept.steps;
		for (;;) {
			const other = await this.#keep(this.#kept, this.#stored);
			if (other === undefined) break;
			const next = await this.#withOthers(other);
			this.#stored = other;
			this.#kept = next;
			this.#saved = next.saved === null ? undefined : [...next.saved];
		}
		this.#stored = this.#kept;
		return !sameSteps(own, this.#kept.steps);
	}

	/** This page's own change put onto what somebody else stored meanwhile. */
	async #withOthers(other: KeptEditor): Promise<KeptEditor> {
		const [own, before] = [this.#kept, this.#stored];
		const both = {
			asides: changedAs(other.asides, before.asides, own.asides, ({ id }) => id),
			left: changedAs(other.left, before.left, own.left, ({ session }) => session),
		};
		if (other.session === own.session && own.session !== "") {
			// Both worked in one session: what it holds is what came of it.
			const { steps } = await this.#calls!.state(own.session, false, this.#signal);
			const whole = sameSteps(steps, other.steps) ? other : sameSteps(steps, own.steps) ? own : undefined;
			if (whole !== undefined) return { ...whole, ...both };
			return { ...own, ...both, steps: marked(steps, own.steps), redo: [], saved: null };
		}
		// Ended here, and nobody began another.
		if (own.session === "" && other.session === before.session) return { ...other, ...both, session: "" };
		// Somebody went on without this page: theirs stands, and a session begun here is ended again (`#dropFresh`).
		await this.#show(other);
		throw new Moved("tile-compile: another page went on with the picture");
	}

	/** Shows `kept` as the table has it: with the session's picture when the backend has it with these steps. */
	async #show(kept: KeptEditor): Promise<void> {
		for (let n = 0, now = kept; ; n += 1) {
			this.#kept = now;
			this.#stored = now;
			this.#saved = now.saved === null ? undefined : [...now.saved];
			if (now.session === "") break;
			if (await this.#resume()) return;
			this.#signal.throwIfAborted();
			// Whoever works on it may be a step ahead of what is stored.
			await new Promise((done) => setTimeout(done, SETTLE_MS));
			now = this.#others?.stored() ?? now;
			if (n >= SETTLES || keptText(now) === keptText(this.#kept)) break;
		}
		const { run, source, steps, redo, asides } = this.#kept;
		this.#set({
			...{ phase: run === null ? "closed" : "paused", theirs: null, picture: "", before: "", original: "" },
			...{ run, source, steps, redo, asides, width: 0, height: 0, file: "" },
			...sizes(this.#kept),
			unknownCopy: this.#kept.unknown,
		});
	}

	/** Takes in what another page stored. */
	follow(): void {
		if (this.#others === undefined || this.#leaving || this.#isCurrent()) return;
		void this.#next(undefined, () => this.#catchUp()).catch(() => {});
	}
	#isCurrent = (): boolean => keptText(this.#others!.stored()) === keptText(this.#kept);
	async #catchUp(): Promise<void> {
		if (!this.#isCurrent()) await this.#show(this.#others!.stored());
	}

	/** Whether another page works on the picture: this one only shows it. */
	get #isElsewhere(): boolean {
		return this.#others !== undefined && this.#editor.phase === "open" && !this.#others.isMine();
	}

	/** Sees that an order is given on what the table has now, and by the page that works on it. Undefined when it may be. */
	async #seated(kind: Order["kind"]): Promise<Done | undefined> {
		if (this.#others === undefined || kind === "readPresets") return undefined;
		try {
			await this.#others.renew();
			await this.#catchUp();
			if (this.#isElsewhere && kind !== "takeOver") return done("moved");
			if (!this.#others.isMine()) await this.#others.take();
			return undefined;
		} catch {
			this.#signal.throwIfAborted();
			return this.#fail("away");
		}
	}

	/** The size of the unedited picture, as far as the steps tell it: the picture's own while none is a crop. */
	#fullSize({ width, height, steps }: Pick<Editor, "width" | "height" | "steps">) {
		const { run, source } = this.#kept;
		const of = `${run?.dir} ${source}`;
		if (width > 0 && !steps.some(isCrop)) this.#full = { of, width, height };
		const full = this.#full.of === of ? this.#full : { width: 0, height: 0 };
		return { fullWidth: full.width, fullHeight: full.height };
	}

	/** Asks the backend for it where the picture was already cut when this table came to it. */
	async #readFullSize(): Promise<void> {
		const { run, source, phase, fullWidth, file } = this.#editor;
		if (run === null || phase !== "open" || fullWidth > 0) return;
		const path = file || source.split(" ")[0]!;
		const size = await readPictureSize(this.#address, run, path, this.#signal).catch(() => undefined);
		const now = this.#editor;
		if (size === undefined || now.source !== source || now.run?.dir !== run.dir) return;
		this.#full = { of: `${run.dir} ${source}`, ...size };
		this.#set({ fullWidth: size.width, fullHeight: size.height });
	}

	#sees(seen: string): boolean {
		return this.#editor.phase === "open" && seen === keyOf(this.#kept, this.#kept.steps);
	}

	/** Says what went wrong. `unclear`: something was sent that may have been carried out. */
	#troubled(error: unknown, unclear: boolean): Done {
		this.#signal.throwIfAborted();
		if (error instanceof Denied) throw error;
		if (error instanceof Moved) return done("moved");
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
		else if (isAway(error)) trouble = unclear ? "unclear" : problemOf(error) === "timeout" ? "slow" : "away";
		else if (error instanceof BackendFailure) {
			words = wordsOf(error);
			const { code = "" } = error.answer ?? {};
			if (code === "RUN_ID_ALIAS_CONFLICT") trouble = "otherFolder";
			else if (code === "RESULT_AMBIGUOUS" || code === "RESULT_MISSING") {
				trouble = code === "RESULT_MISSING" ? "missing" : "ambiguous";
				words = listOf(error.answer?.details?.candidates)
					.map((one) => textOf(one, 1000))
					.filter(Boolean)
					.join(", ");
			} else if (code === "LIVE_EDIT_MEMORY") {
				trouble = "noMemory";
				words = listOf(error.answer?.details?.unsaved)
					.map((one) => textOf(fieldsAt(one).run_id, 200))
					.filter(Boolean)
					.join(", ");
			} else if (code === "LIVE_EDIT_CHOICE_REQUIRED") trouble = "choose";
			else if (code === "RENDER_FAILED" || code === "LIVE_EDIT_UNREADABLE") trouble = "unreadable";
			else if (UNWRITTEN.has(code)) trouble = "unwritten";
			else if (error.answer === undefined && unclear) trouble = "unclear";
		} else throw error;
		const lost = !["refused", "otherFolder", "unwritten"].includes(trouble);
		this.#set({ trouble, words, ...(lost && this.#editor.phase === "open" ? { phase: "paused" } : {}) });
		return done("trouble");
	}

	/** What the backend has saved as far as this table knows. */
	get #known(): readonly Step[] {
		return this.#saved ?? this.#kept.steps;
	}

	/** Refuses to go on when the backend's saved steps aren't those this table knows of. */
	#unchanged(): Promise<void> {
		return this.#stillSaved(this.#kept.run!, this.#known);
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
			if (isOutdated(error)) {
				// It holds memory and can save nothing more; what it was asked for it did not do.
				await this.#calls!.close(this.#kept.session, this.#signal).catch(() => {});
				const { steps } = await this.#calls!.saved(this.#kept.run!.id, this.#signal);
				if (!sameSteps(steps, this.#known)) throw new Foreign(steps);
			} else if (!isGone(error)) throw error;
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
	async #begin(run = this.#kept.run!, chosen?: Chosen): Promise<Begun> {
		// The result may be half written.
		const { computing, sent } = await this.#standing(run, this.#signal);
		if (sent) throw new Unfit("maybeComputing");
		if (computing) throw new Unfit("computing");
		const began = Date.now();
		const stand = await this.#calls!.create(run, this.#signal, chosen);
		this.#fresh = { session: stand.session, run };
		namesFiles.set(backendOf(this.#address), stand.file !== "");
		const { steps } = await this.#calls!.state(stand.session, false, this.#signal);
		// The backend looks for forgotten sessions as it begins one.
		const left = this.#kept.left.filter(
			({ address, at }) => address !== this.#address || began - Date.parse(at) <= FORGOTTEN_MS,
		);
		this.#kept = { ...this.#kept, left };
		return { ...stand, steps };
	}

	/**
	 * Ends `session` of `run`: undefined once the backend is rid of it, else why it isn't. Its end writes its steps as the
	 * run's: it isn't asked for while the backend has others than those, or than `known`, which this table saved last.
	 */
	async #end(session: string, run: string, known: readonly Step[], signal = this.#signal): Promise<Stays | undefined> {
		const calls = this.#calls!;
		try {
			const { steps, bound } = await calls.state(session, false, signal);
			// One that knows who saved last writes nothing over it.
			const saved = bound ? { steps } : await calls.saved(run, signal);
			if (!sameSteps(saved.steps, steps) && !sameSteps(saved.steps, known)) return { why: "others", words: "" };
			await calls.close(session, signal);
			return undefined;
		} catch (error) {
			if (isGone(error)) return undefined;
			if (!(error instanceof BackendFailure)) throw error;
			return UNWRITTEN.has(error.answer?.code ?? "")
				? { why: "unwritten", words: wordsOf(error) }
				: { why: "unanswered", words: wordsOf(error) };
		}
	}

	#leftOf(stays: Stays, session: string, { id, name }: EditedRun, steps: readonly Step[], redo = 0): Left {
		const bytes = memoryFor(this.#kept.pixels, steps.length + redo);
		const at = new Date().toISOString();
		return {
			...{ address: this.#address, session, run: id, name, steps: [...steps], bytes, at },
			...{ saved: [...(steps === this.#kept.steps ? this.#known : steps)], ...stays },
		};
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
			const mayEnd = saved !== undefined && [one.steps, one.saved].some((known) => sameSteps(saved.steps, known));
			const stays = mayEnd ? await this.#end(one.session, one.run, one.saved) : { why: one.why, words: one.words };
			if (stays !== undefined) left.push({ ...one, ...stays });
		}
		if (session !== "" && run !== null) {
			const stays = await this.#end(session, run.id, this.#known);
			if (stays !== undefined) left.push(this.#leftOf(stays, session, run, steps, redo.length));
		}
		if (session === "" && left.length === this.#kept.left.length) return;
		await this.#hold({ session: "", left }, this.#editor.phase === "open" ? { phase: "paused" } : {});
	}

	/** Ends a session that was begun for something that then failed. */
	async #dropFresh(): Promise<void> {
		const fresh = this.#fresh;
		if (fresh === undefined) return;
		this.#fresh = undefined;
		const signal = AbortSignal.timeout(LEAVE_MS);
		const stays = await this.#end(fresh.session, fresh.run.id, [], signal).catch(() => undefined);
		if (stays === undefined || this.#signal.aborted) return;
		await this.#hold({ left: [...this.#kept.left, this.#leftOf(stays, fresh.session, fresh.run, [])] });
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
		// A backend that names the file it takes, and refuses where that isn't sure, isn't asked about.
		const names = namesFiles.get(backendOf(this.#address));
		const isSure = names === true || (picks.length === 1 && picks[0] === resultAmong(files)?.path);
		// Whether it does shows as a session is begun. That writes nothing while there are no steps: then it is tried, and
		// ended again if the file has to be asked for after all (`#unnamed`).
		if (!isSure && names === undefined && steps === 0 && !hasCopy(files) && !runs && bytes + left <= MEMORY_MOST)
			return undefined;
		if (!runs && bytes + left <= MEMORY_MOST && isSure) return undefined;
		return { ...done("ask"), bytes, beside: runs, files: isSure ? [] : picks };
	}

	/** The question that is left when a backend began a session without saying of which file. */
	#unnamed({ file }: Stand, files: readonly RunFile[]): Done | undefined {
		const picks = editorPicks(files);
		if (file !== "" || (picks.length === 1 && picks[0] === resultAmong(files)?.path)) return undefined;
		return { ...done("ask"), bytes: memoryFor(pixelsOf(files), 0), files: picks };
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
			await this.#hold({}, { phase: "open", width: held.width, height: held.height, file: held.file });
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
		const no = await this.#seated(order.kind);
		if (no !== undefined) return no;
		if (order.kind === "takeOver") return done(this.#editor.phase === "open" ? "done" : "moved");
		if (order.kind === "open") return this.#open(result, order.sure, undefined, order.chosen);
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
		if (order.kind === "deleteCopy") return this.#deleteCopy(order.file);
		// Its picture may be gone from the backend: the steps go onto the new result all the same.
		if (order.kind === "restart" && this.#editor.phase === "paused") return this.#onSeen(order, result);
		// What the AI did meanwhile is taken in first: then the picture is another one than the giver saw.
		if (this.#aiActs) await this.#takeAi();
		if ("seen" in order) return this.#sees(order.seen) ? this.#onSeen(order, result) : done("moved");
		const { phase, theirs } = this.#editor;
		// Chosen over a list that isn't the one shown by now.
		if (!("shown" in order) || phase !== "conflict" || theirs === null || !sameSteps(theirs, order.shown))
			return done("moved");
		if (order.kind === "takeTheirs") return this.#open(this.#own(), order.sure, order.shown, order.chosen);
		const { source } = await this.#standing(this.#kept.run, this.#signal);
		return this.#anew(source ?? this.#kept.source, order.sure, order.shown);
	}

	/** Carries out what was meant for the picture as it is. */
	async #onSeen(order: Seeing, result: Result | undefined): Promise<Done> {
		const run = this.#kept.run!;
		switch (order.kind) {
			case "apply":
				return isStep(order.step) && cropFits(order.step, this.#editor.width, this.#editor.height)
					? this.#add([{ type: order.step.type, params: order.step.params }])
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
			case "remove":
				return this.#remove(order.at);
			case "reset":
				return this.#reset();
			case "restart":
				// The run was computed anew: its steps go onto the new result.
				if (result === undefined || result.run.id !== run.id || result.run.dir !== run.dir) {
					return this.#fail("noResult");
				}
				return this.#anew(result.source, order.sure, this.#known, order.fresh === true);
			case "applyPreset":
				return this.#preset(order.id);
			case "savePreset":
				return this.#savePreset(order.name, order.replace);
			case "export":
				return this.#export(order.format, order.sure, order.replace);
		}
	}

	async #deleteCopy(file: string): Promise<Done> {
		try {
			await this.#allowed();
			await this.#hold({}, { old: await this.#calls!.deleteCopy(this.#kept.run!, file, this.#signal) });
			return done();
		} catch (error) {
			return this.#troubled(error, false);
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
	async #open(result: Result | undefined, sure: boolean, shown?: readonly Step[], chosen?: Chosen): Promise<Done> {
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
			let stand: Begun;
			/** The steps the backend had for the picture it asked about, and whether they are all in that picture. */
			let asked: readonly Step[] = [];
			let areIn = false;
			try {
				if (chosen !== undefined) {
					// Asked once more for what they are: people chose for just this.
					const now = await this.#begin(run).then(
						() => undefined,
						(error: unknown) => choiceOf(error) ?? Promise.reject(error),
					);
					if (now === undefined) return done("moved");
					if (now.choice.token !== chosen.token) return { ...done("ask"), choice: now.choice };
					asked = now.steps;
					// Else they lead to another picture than the one saved, or are of another run.
					areIn = now.choice.reason === "source_changed" || now.choice.reason === "unknown_origin";
				}
				stand = await this.#begin(run, chosen);
			} catch (error) {
				const now = choiceOf(error);
				if (now === undefined) throw error;
				return { ...done("ask"), choice: now.choice };
			}
			const unnamed = sure ? undefined : this.#unnamed(stand, files);
			// Kept nowhere: it is ended as this command is.
			if (unnamed !== undefined) return unnamed;
			if (
				shown !== undefined &&
				(chosen === undefined || chosen.way === "rebuild") &&
				!sameSteps(stand.steps, shown)
			)
				throw new Foreign(stand.steps);
			const saved = await this.#calls!.saved(id, this.#signal);
			this.#saved = saved.steps;
			const same = before.run?.id === id && before.run.dir === dir;
			// Steps that are part of a picture gone on with aren't offered to be applied to it again.
			const isIn = (steps: readonly Step[]) =>
				sameSteps(steps, stand.steps) || (chosen?.way === "keep" && areIn && sameSteps(steps, asked));
			const ours = same && isIn(before.steps) ? before.asides : setAside(before.asides, before.run, before.steps);
			// The backend's, where the picture has them not. Those of the table are kept as its own.
			const areKept = isIn(asked) || (same && sameSteps(before.steps, asked));
			const asides = areKept ? ours : setAside(ours, run, asked, true);
			// Whose steps they are, and of which result, only this table knows of its own.
			const own = same && before.source === result.source && sameSteps(before.steps, stand.steps);
			const guess = own ? before.unknown : stand.steps.length > 0 || hasCopy(files);
			const unknown = stand.bound ? stand.kept : guess;
			// Steps the backend had for the same run were made on the result of then.
			const isOlder = !stand.bound && same && stand.steps.length > 0 && before.source !== "";
			const source = isOlder ? before.source : result.source;
			const pixels = Math.max(pixelsOf(files), stand.width * stand.height);
			const redo = saved.redo;
			const steps = same ? marked(stand.steps, before.steps) : stand.steps;
			const kept = { run, source, session: stand.session, steps, redo, asides, pixels, unknown };
			this.#draw(stand.steps, stand.jpeg, { ...this.#kept, ...kept });
			await this.#hold(kept, {
				...{ phase: "open", theirs: null, width: stand.width, height: stand.height },
				...{ file: stand.file, byName: stand.byName, old: stand.old },
				...(stand.unsaved === null ? {} : { trouble: "unsavedElsewhere" as const, words: String(stand.unsaved) }),
				...(stand.rebuilt === "" ? {} : { trouble: "rebuilt" as const, words: stand.rebuilt }),
			});
			await this.#readPresets();
			return done();
		} catch (error) {
			return this.#troubled(error, false);
		}
	}

	/**
	 * Takes in a change the backend made: its session says what it holds now. `expected`: the steps it should hold, which
	 * say whose each is.
	 */
	async #changed(
		{ jpeg, saved, words, outdated }: Changed,
		part: Partial<KeptEditor> = {},
		expected: readonly Step[] = this.#kept.steps,
	): Promise<Done> {
		const { session } = this.#kept;
		const held = await this.#calls!.state(session, false, this.#signal);
		const pixels = Math.max(this.#kept.pixels, held.width * held.height);
		const next = { ...this.#kept, ...part, steps: marked(held.steps, expected, this.#aiActs), pixels };
		if (saved) this.#saved = held.steps;
		else this.#saved ??= this.#kept.steps;
		this.#draw(held.steps, jpeg, next);
		await this.#hold(next, {
			...{ phase: "open", theirs: null, width: held.width, height: held.height },
			...(outdated ? { trouble: "resultChanged" as const } : {}),
			...(saved ? {} : { trouble: "notSaved" as const, words }),
		});
		return done();
	}

	/** Sends a change; without an answer the session is asked what became of it. */
	async #send(
		change: (session: string) => Promise<Changed>,
		part?: Partial<KeptEditor>,
		expected?: readonly Step[],
	): Promise<Done> {
		try {
			await this.#claim(this.#kept.run!);
			await this.#unchanged();
		} catch (error) {
			if (error instanceof Foreign && this.#aiActs) {
				await this.#takeAi();
				return done("moved");
			}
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
				changed = { jpeg: held.jpeg!, saved: true, words: "", outdated: false };
			} catch {
				// Steps it may have made are found when the editor is opened again; the table's own stay.
				return this.#troubled(error, true);
			}
		}
		try {
			return await this.#changed(changed, part, expected);
		} catch (error) {
			return this.#troubled(error, true);
		}
	}

	#add(steps: readonly Step[], part: Partial<KeptEditor> = {}): Promise<Done> {
		const most = stepsMost(this.#kept.pixels);
		if (this.#kept.steps.length + steps.length > most) return Promise.resolve(this.#fail("tooMany", String(most)));
		return this.#send((session) => this.#calls!.apply(session, steps, this.#signal), { redo: [], ...part }, [
			...this.#kept.steps,
			...steps,
		]);
	}

	#step(kind: "undo" | "redo"): Promise<Done> {
		const { steps, redo } = this.#kept;
		if ((kind === "undo" ? steps : redo).length === 0) return Promise.resolve(done("moved"));
		const left = kind === "undo" ? [...redo, steps.at(-1)!] : redo.slice(0, -1);
		const after = kind === "undo" ? steps.slice(0, -1) : [...steps, redo.at(-1)!];
		return this.#send((session) => this.#calls![kind](session, this.#signal), { redo: left }, after);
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
	async #anew(source: string, sure: boolean, shown: readonly Step[], fresh = false): Promise<Done> {
		const { run, steps: own } = this.#kept;
		const steps = fresh ? [] : own;
		try {
			const files = await readFiles(this.#address, run!, this.#signal);
			const question = sure ? undefined : await this.#question(run!, steps.length, files);
			if (question !== undefined) return question;
			await this.#claim(run!, files);
			await this.#stillSaved(run!, shown);
			const known = this.#saved !== undefined && sameSteps(this.#saved, shown);
			const others = known || sameSteps(own, shown) ? [] : shown;
			const asides = setAside(this.#kept.asides, run, others, true);
			// The table's own too until they are applied: whatever happens on the way, they are there.
			await this.#hold({ asides: setAside(asides, run, own) });
			const saved = await this.#endOver(shown);
			let stand: Begun;
			try {
				stand = await this.#begin();
			} catch (error) {
				const now = choiceOf(error);
				if (now === undefined) throw error;
				// That the steps go onto the result of now is what was asked for; the backend keeps its older picture.
				await this.#stillSaved(run!, saved);
				stand = await this.#begin(run!, { way: "fresh", token: now.choice.token });
				this.#saved = [];
			}
			const unnamed = sure ? undefined : this.#unnamed(stand, files);
			if (unnamed !== undefined) return unnamed;
			// Once more, as beginning takes its time: the reset below drops what is saved.
			await this.#stillSaved(run!, this.#saved ?? saved);
			const clean = await this.#calls!.reset(stand.session, this.#signal);
			this.#saved = [];
			const pixels = Math.max(pixelsOf(files), stand.width * stand.height);
			this.#draw([], clean.jpeg, { ...this.#kept, source });
			await this.#hold(
				{ source, session: stand.session, steps: [], redo: [], pixels, unknown: false },
				{ phase: "open", theirs: null, file: stand.file, byName: stand.byName, old: stand.old },
			);
			if (steps.length === 0) return await this.#changed(clean);
			return await this.#changed(await this.#calls!.apply(stand.session, steps, this.#signal), { asides }, steps);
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
			const { steps, bound } = await this.#calls!.state(session, false, this.#signal);
			await this.#stillSaved(this.#kept.run!, shown);
			await this.#calls!.close(session, this.#signal);
			// One that knows who saved last leaves those: its end wrote these steps only where nobody else had.
			const now = bound ? (await this.#calls!.saved(this.#kept.run!.id, this.#signal)).steps : steps;
			if (!sameSteps(now, steps) && !sameSteps(now, shown)) throw new Foreign(now);
			saved = now;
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
		const { session, run } = this.#kept;
		if (session !== "" && run !== null) {
			const stays = await this.#end(session, run.id, this.#known);
			// It stays open: the last steps are in the backend's memory alone, and can be saved once it can write.
			if (stays?.why === "unwritten") return this.#fail("unwritten", stays.words);
		}
		await this.#release();
		this.#pictures.clear();
		this.#looks.clear();
		this.#sized.clear();
		const steps = this.#kept.steps.length > 0;
		const { asides, left } = this.#kept;
		await this.#hold(steps ? {} : { ...NO_EDITOR, asides, left }, {
			...{ phase: steps ? "paused" : "closed", theirs: null, width: 0, height: 0, file: "" },
		});
		return done();
	}
}

/** `theirs` with what was put into and taken out of `before` to make `own`. */
function changedAs<T>(theirs: readonly T[], before: readonly T[], own: readonly T[], idOf: (one: T) => string): T[] {
	const has = (all: readonly T[], one: T) => all.some((other) => idOf(other) === idOf(one));
	const added = own.filter((one) => !has(before, one) && !has(theirs, one));
	return [...theirs.filter((one) => has(own, one) || !has(before, one)), ...added];
}

/** What the AI asks of the page: a step with its values, or a command that people set. */
export type AiWant = { readonly step: Step } | { readonly command: string };

/** The backend's `steps`, which knows no giver of any, with the marks `known` has. `others`: one it lacks is the AI's. */
function marked(steps: readonly Step[], known: readonly Step[], others = false): Step[] {
	let at = 0;
	return steps.map((step) => {
		const { type, params } = step;
		const isKnown = known[at]?.type === type && known[at]?.params === params;
		const isAi = isKnown ? known[at]?.ai === true : others;
		if (isKnown) at += 1;
		return isAi ? { type, params, ai: true } : { type, params };
	});
}

/** What everyone sees of the memory held. */
const sizes = ({ pixels, left }: KeptEditor): Pick<Editor, "pixels" | "most" | "left"> => ({
	pixels,
	most: stepsMost(pixels),
	left: left.map(({ name, bytes, at, why, words }) => ({ name, bytes, at, why, words })),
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
