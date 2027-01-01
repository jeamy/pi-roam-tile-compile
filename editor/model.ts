// The shapes of the live editor: what everyone at the table sees of it, and what may be asked of it.
import { arr, bool, int, nul, num, obj, oneOf, opt, type Static, str, union } from "../shell/objects.ts";

/** The longest edge a page shows a picture with, in its screen's pixels. */
export const Edge = int({ min: 1, max: 100_000 });
/** The sizes the backend makes pictures in. */
const EDGES = [480, 960, 1600, 2400] as const;
/** The size to ask for where `edge` pixels are seen; 0, the whole picture, beyond the largest. */
export const edgeFor = (edge: number): number => EDGES.find((one) => one >= edge) ?? 0;

/** The name of the picture `key` in a size for `edge`. */
export function sizedKey(key: string, edge: number | undefined): string {
	const size = edge === undefined ? 0 : edgeFor(edge);
	return size === 0 ? key : `${key}@${size}`;
}

/** An applied command. `params`: its values as JSON, in one order. `ai`: the AI applied it, asked by a person. */
export const Step = obj({ type: str({ min: 1, max: 40 }), params: str({ max: 8000 }), ai: opt(bool()) });
export type Step = Static<typeof Step>;
/**
 * How much of the backend's memory one session may take, in bytes. The backend keeps a picture of 12 bytes a pixel for
 * the result, the edited picture and each step, and its machine computes runs beside it.
 */
export const MEMORY_MOST = 4e9;
const STEPS_MOST = 60;
/** What the backend holds of a picture of `pixels` with `steps` steps, done or taken back. */
export const memoryFor = (pixels: number, steps: number): number => pixels * 12 * (2 + steps);
/** No step is added beyond this many: 20 at 14.5 megapixels. Others may have made more. */
export const stepsMost = (pixels: number): number =>
	Math.max(1, Math.min(STEPS_MOST, Math.floor(MEMORY_MOST / (12 * Math.max(1, pixels))) - 2));
export const Steps = arr(Step);

export const EditedRun = obj({ id: str({ min: 1, max: 1024 }), dir: str({ min: 1, max: 4096 }), name: str() });
export type EditedRun = Static<typeof EditedRun>;

/** Steps kept aside: of another run, or in the place of which others came. `foreign`: another table or page made them. */
export const Aside = obj({ id: str({ max: 64 }), run: str(), steps: Steps, foreign: bool() });
export type Aside = Static<typeof Aside>;

const LeftWhy = oneOf("others", "unwritten", "unanswered");
/**
 * A session that couldn't be ended: its end writes `steps` as the run's. `at`: when it
 * was used last; the backend drops it once it begins another one more than half an hour after that.
 */
export const Left = obj({
	...{ address: str(), session: str(), run: str(), name: str() },
	...{ steps: Steps, bytes: num(), at: str() },
	/** The steps the backend had saved for this table, when the session holds others. */
	saved: Steps,
	/**
	 * `others`: someone else's steps would be written over. `unwritten`: the backend could not write the session's, `words`
	 * says why. `unanswered`: it didn't say.
	 */
	why: LeftWhy,
	words: str(),
});
export type Left = Static<typeof Left>;

/** What the table keeps of its editor, also when the backend forgets it. */
export const KeptEditor = obj({
	run: union([EditedRun, nul()]),
	/** The key of the result the steps were made on. */
	source: str(),
	/** The backend's session, `""` without one. */
	session: str(),
	steps: Steps,
	/** Steps taken back, the next one to redo last. */
	redo: Steps,
	/** The steps the backend saved last for this table, null while they are `steps`: it could not write the later ones. */
	saved: union([Steps, nul()]),
	asides: arr(Aside),
	/** Nobody knows whether the steps, or a copy without any, are of the result `source`: this table didn't make them. */
	unknown: bool(),
	/** The size of the largest picture among the result and its steps. */
	pixels: num(),
	left: arr(Left),
});
export type KeptEditor = Static<typeof KeptEditor>;
export const NO_EDITOR: KeptEditor = {
	...{ run: null, source: "", session: "", steps: [], redo: [], saved: null, asides: [] },
	...{ unknown: false, pixels: 0, left: [] },
};

/** `kept` as text, the same whatever order its fields came in. */
export const keptText = (kept: KeptEditor): string =>
	JSON.stringify(kept, (_key, value: unknown) =>
		typeof value === "object" && value !== null && !Array.isArray(value)
			? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
			: value,
	);

/** Why the last thing asked didn't come about. `unclear`: nobody knows whether it did. */
export const Trouble = oneOf(
	...(["none", "away", "unclear", "refused", "gone", "noResult", "otherFolder", "notSaved"] as const),
	/** The run is computed: its results are being replaced. */
	"computing",
	/** The backend can't tell which of the run's files is the result, or the one the run names isn't there: `words` has them. */
	"ambiguous",
	/** The backend didn't answer in time: it is still computing the steps, and may be for a while. */
	"slow",
	/** Its memory is held by sessions it could not save: `words` names their runs. */
	"noMemory",
	/** Another session of the run has steps the backend could not save: `words` is how many. */
	"unsavedElsewhere",
	"missing",
	/** The session could not be ended, as the backend can't write its steps. */
	"unwritten",
	/** The run's result was written again since: the picture is of the earlier one. */
	"resultChanged",
	/** What the backend has saved of the run isn't known to be of its result: it asks as the picture is opened. */
	"choose",
	/** The backend made the working copy anew from the steps: `words` is why. */
	"rebuilt",
	/** The backend can't read the result, or the working copy beside it. */
	"unreadable",
	/** More steps than the backend may hold: `words` says how many it may. */
	"tooMany",
	/** A resume of the run was sent without an answer: it may be computed. */
	"maybeComputing",
	/** One of the tools writes the working copy or the picture itself. */
	"toolWrites",
	/** The backend no longer has the picture, and the result it was made of was computed anew. */
	"replaced",
	/** The backend no longer has the picture, and a resume broke off since: the result may be of two computations. */
	"unclearResult",
	/** The backend no longer has the picture, and the table shows another run: nobody knows whether the result is the same. */
	"notShown",
	/** The AI had taken back steps of people: they are applied again, and what it did in their place is gone. */
	"aiUndid",
);
export type Trouble = Static<typeof Trouble>;

export const Preset = obj({ id: str(), name: str(), steps: int(), updatedAt: str() });
export type Preset = Static<typeof Preset>;

/** The editor as everyone at the table sees it. */
export const OldCopies = obj({
	count: int(),
	bytes: num(),
	/** Each of them; `inUse`: the steps of the run are made on it, so it stays. */
	files: opt(arr(obj({ file: str(), bytes: num(), inUse: bool() }))),
});
export type OldCopies = Static<typeof OldCopies>;

export const Editor = obj({
	/**
	 * `closed`: no run is being edited. `paused`: the steps are known, the backend has no session for them. `conflict`:
	 * the backend's saved steps are others than the table's.
	 */
	phase: oneOf("closed", "paused", "open", "conflict"),
	run: union([EditedRun, nul()]),
	source: str(),
	/** The shown run's result when it is another one: of the `same` run computed anew, or of an `other`. `unclear`: see `result.ts`. */
	offer: oneOf("none", "same", "other", "unclear"),
	steps: Steps,
	redo: Steps,
	asides: arr(Aside),
	pixels: num(),
	/** The most steps of this picture. */
	most: int(),
	/** Sessions the backend still holds and that can't be ended. */
	left: arr(obj({ name: str(), bytes: num(), at: str(), why: LeftWhy, words: str() })),
	/** The run's file the backend edits, `""` when it doesn't say. `byName`: nothing in the run names it. */
	file: str(),
	byName: bool(),
	/** How many earlier working copies the backend kept of the run, and their size. */
	old: OldCopies,
	/** The steps the backend has saved, while they are others. */
	theirs: union([Steps, nul()]),
	/** What is under way, `""` when nothing is. */
	busy: str(),
	trouble: Trouble,
	/** The backend's own words on it. */
	words: str(),
	width: int(),
	height: int(),
	/** The size before any crop, 0 while it isn't known. */
	fullWidth: int(),
	fullHeight: int(),
	/** The pictures the server has now, by key: the edited one, the one before the last step, and the unedited one. */
	picture: str(),
	before: str(),
	original: str(),
	/** The picture is a working copy that may be of an earlier result: this table didn't make its steps, or it has none. */
	unknownCopy: bool(),
	presets: arr(Preset),
	/** Another page works on the picture, on the device of this name; null where this one may. */
	elsewhere: union([str(), nul()]),
	/** The command the AI named without values for it: people set them. `""` without one. */
	named: str(),
});
export type Editor = Static<typeof Editor>;
export const CLOSED: Editor = {
	...{
		phase: "closed",
		run: null,
		source: "",
		offer: "none",
		steps: [],
		redo: [],
		asides: [],
		theirs: null,
		pixels: 0,
		most: 1,
		left: [],
		file: "",
		byName: false,
		old: { count: 0, bytes: 0 },
	},
	...{ busy: "", trouble: "none", words: "", width: 0, height: 0, fullWidth: 0, fullHeight: 0 },
	...{ picture: "", before: "", original: "", unknownCopy: false, presets: [], named: "", elsewhere: null },
};

export const REASONS = ["source_changed", "unknown_origin", "copy_and_steps_differ", "other_folder"] as const;
/** What the backend asks about an earlier picture it saved of a run. */
export const Choice = obj({
	reason: oneOf(...REASONS),
	/** How many steps are saved of it, and whether none is missing. */
	steps: int(),
	whole: bool(),
	canRebuild: bool(),
	canKeep: bool(),
	/** The step the result doesn't take, 0 without one, and why. */
	failedStep: int(),
	failedWords: str(),
	/** Stands for all that is told here. */
	token: str(),
});
export type Choice = Static<typeof Choice>;
/** `rebuild`: the steps go onto the result of now. `keep`: the older picture is gone on with. `fresh`: without either. */
export const Chosen = obj({ way: oneOf("rebuild", "keep", "fresh"), token: str({ min: 1, max: 200 }) });
export type Chosen = Static<typeof Chosen>;

/** The picture the caller saw: a command meant for another one isn't carried out. */
const seen = str({ max: 64 });
/** Whether its giver was told what it takes of the backend's memory, and what is computed beside it. */
const sure = bool();
const Seeing = union([
	obj({ kind: oneOf("apply"), seen, step: Step }),
	obj({ kind: oneOf("undo", "redo", "reset"), seen }),
	/** Takes back one step of the AI alone, `at` its place; those after it are applied again. */
	obj({ kind: oneOf("remove"), seen, at: int({ min: 0, max: 1000 }) }),
	/** Begins from the new result and applies the steps to it; `fresh`: without them, they are kept aside. */
	obj({ kind: oneOf("restart"), seen, sure, fresh: opt(bool()) }),
	/** Applies the steps kept aside as `id`. */
	obj({ kind: oneOf("reuse"), seen, id: str({ max: 64 }) }),
	obj({ kind: oneOf("applyPreset"), seen, id: str({ min: 1, max: 80 }) }),
	/** `replace`: the caller saw that the name is taken. */
	obj({ kind: oneOf("savePreset"), seen, name: str({ min: 1, max: 200 }), replace: bool() }),
	/** Without `sure` it only says where the file will be and whether one is there. */
	obj({ kind: oneOf("export"), seen, format: oneOf("png", "fits"), sure: bool(), replace: bool() }),
]);
/** An order meant for the picture its giver saw. */
export type Seeing = Static<typeof Seeing>;
export const Order = union([
	/** Edits the shown run's result. */
	obj({ kind: oneOf("open"), sure, chosen: opt(Chosen) }),
	Seeing,
	/** After a conflict: goes on from the backend's steps `shown` to its giver, or puts the table's in their place. */
	obj({ kind: oneOf("takeTheirs", "takeMine"), shown: Steps, sure, chosen: opt(Chosen) }),
	obj({ kind: oneOf("dropAside"), id: str({ max: 64 }) }),
	/** `takeOver`: goes on here with the picture another page works on. */
	obj({ kind: oneOf("close", "readPresets", "takeOver") }),
	/** Deletes one of the earlier working copies the backend kept of the run. */
	obj({ kind: oneOf("deleteCopy"), file: str({ max: 300 }) }),
]);
export type Order = Static<typeof Order>;

/**
 * How it went. `moved`: the picture was another one by then. `taken`: the name is taken, or no longer free. `ask`:
 * nothing was done; `file` would be written, or a session of `bytes` begun, `beside` a run that is computed, on one of
 * `files` when it isn't sure to be the result shown; or the backend has to be told how to go on (`choice`). `trouble`: the editor's state says what.
 */
export const Done = obj({
	kind: oneOf("done", "moved", "taken", "ask", "trouble"),
	...{ file: str(), exists: bool(), bytes: num(), beside: bool(), files: arr(str()) },
	choice: union([Choice, nul()]),
});
export type Done = Static<typeof Done>;

/** A look at a step before it is applied. */
export const PreviewArgs = obj({ seen, step: Step, edge: opt(Edge) });
/** `url`: the picture's address; `""` when the edited picture is another one by now. */
export const Previewed = obj({ url: str(), words: str() });
export type Previewed = Static<typeof Previewed>;
/** The values the backend derives from the picture for a command, null when it has none. */
export const SuggestArgs = obj({ seen, command: str({ min: 1, max: 40 }) });
export const Suggested = obj({ step: union([Step, nul()]) });

export const sameSteps = (a: readonly Step[], b: readonly Step[]): boolean =>
	a.length === b.length && a.every(({ type, params }, at) => type === b[at]!.type && params === b[at]!.params);

/** About how much memory the backend holds for a picture and its steps, in bytes. */
export const memoryOf = ({ pixels, steps, redo }: Pick<Editor, "pixels" | "steps" | "redo">): number =>
	memoryFor(pixels, steps.length + redo.length);

/** Whether the shown run is computed, or not known yet to be over: its results may be replaced any moment. */
export const isComputed = ({ state }: { readonly state: string }): boolean => state === "live" || state === "reading";
