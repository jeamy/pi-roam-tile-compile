// The shapes of the live editor: what everyone at the table sees of it, and what may be asked of it.
import { arr, bool, int, nul, num, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

/** An applied command. `params`: its values as JSON, in one order. */
export const Step = obj({ type: str({ min: 1, max: 40 }), params: str({ max: 8000 }) });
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

/**
 * A session that couldn't be ended: ending it would write `steps` over others the backend has saved since. `at`: when it
 * was used last; the backend drops it once it begins another one more than half an hour after that.
 */
export const Left = obj({
	...{ address: str(), session: str(), run: str(), name: str() },
	...{ steps: Steps, bytes: num(), at: str() },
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
	asides: arr(Aside),
	/** Nobody knows whether the steps, or a copy without any, are of the result `source`: this table didn't make them. */
	unknown: bool(),
	/** The size of the largest picture among the result and its steps. */
	pixels: num(),
	left: arr(Left),
});
export type KeptEditor = Static<typeof KeptEditor>;
export const NO_EDITOR: KeptEditor = {
	...{ run: null, source: "", session: "", steps: [], redo: [], asides: [] },
	...{ unknown: false, pixels: 0, left: [] },
};

/** Why the last thing asked didn't come about. `unclear`: nobody knows whether it did. */
export const Trouble = oneOf(
	...(["none", "away", "unclear", "refused", "gone", "noResult", "otherFolder", "notSaved"] as const),
	/** The run is computed: its results are being replaced. */
	"computing",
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
);
export type Trouble = Static<typeof Trouble>;

export const Preset = obj({ id: str(), name: str(), steps: int(), updatedAt: str() });
export type Preset = Static<typeof Preset>;

/** The editor as everyone at the table sees it. */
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
	left: arr(obj({ name: str(), bytes: num(), at: str() })),
	/** The steps the backend has saved, while they are others. */
	theirs: union([Steps, nul()]),
	/** What is under way, `""` when nothing is. */
	busy: str(),
	trouble: Trouble,
	/** The backend's own words on it. */
	words: str(),
	width: int(),
	height: int(),
	/** The pictures the server has now, by key: the edited one, the one before the last step, and the unedited one. */
	picture: str(),
	before: str(),
	original: str(),
	/** The picture is a working copy that may be of an earlier result: this table didn't make its steps, or it has none. */
	unknownCopy: bool(),
	presets: arr(Preset),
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
	},
	...{ busy: "", trouble: "none", words: "", width: 0, height: 0 },
	...{ picture: "", before: "", original: "", unknownCopy: false, presets: [] },
};

/** The picture the caller saw: a command meant for another one isn't carried out. */
const seen = str({ max: 64 });
/** Whether its giver was told what it takes of the backend's memory, and what is computed beside it. */
const sure = bool();
const Seeing = union([
	obj({ kind: oneOf("apply"), seen, step: Step }),
	obj({ kind: oneOf("undo", "redo", "reset"), seen }),
	/** Begins from the new result and applies the steps to it. */
	obj({ kind: oneOf("restart"), seen, sure }),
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
	obj({ kind: oneOf("open"), sure }),
	Seeing,
	/** After a conflict: goes on from the backend's steps `shown` to its giver, or puts the table's in their place. */
	obj({ kind: oneOf("takeTheirs", "takeMine"), shown: Steps, sure }),
	obj({ kind: oneOf("dropAside"), id: str({ max: 64 }) }),
	obj({ kind: oneOf("close", "readPresets") }),
]);
export type Order = Static<typeof Order>;

/**
 * How it went. `moved`: the picture was another one by then. `taken`: the name is taken, or no longer free. `ask`:
 * nothing was done; `file` would be written, or a session of `bytes` begun, `beside` a run that is computed, on one of
 * `files` when it isn't sure to be the result shown. `trouble`: the editor's state says what.
 */
export const Done = obj({
	kind: oneOf("done", "moved", "taken", "ask", "trouble"),
	...{ file: str(), exists: bool(), bytes: num(), beside: bool(), files: arr(str()) },
});
export type Done = Static<typeof Done>;

/** A look at a step before it is applied. */
export const PreviewArgs = obj({ seen, step: Step });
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
