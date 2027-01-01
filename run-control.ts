// The shapes of what people do to a run: the plan of a resume as it is shown before it is confirmed, how one went that
// was sent, and a stop.

import { ProgramChange } from "./programs.ts";
import { arr, bool, int, map, nul, num, obj, oneOf, opt, type Static, str, union } from "./shell/objects.ts";

const MaybeNumber = union([num(), nul()]);
const MaybeText = union([str(), nul()]);
const Ref = obj({ id: str(), dir: str() });
export const EntryName = oneOf("GLOBAL_QUALITY", "FORWARD_DRIZZLE", "ASTROMETRY", "BGE", "PCC", "HYPERMETRIC_STRETCH");

/** What speaks against a resume, or against an entry. */
export const Obstacle = obj({
	code: oneOf(
		/** The table shows another run by now. */
		"notShown",
		/** The run is computed, or its log still grows. */
		"running",
		/** One of the tools writes into the run's folder, or was sent without an answer and may still: `what` is the file. */
		"toolWrites",
		"toolMayWrite",
		/** The live editor writes its working copy there. */
		"editorWrites",
		/** A resume of the run was sent and nobody knows yet whether it began. */
		"unclear",
		/** The backend doesn't resume from these phases: one from before may take a check for the real thing. */
		"backend",
		"otherFolder",
		/** The backend has several folders for the run's id: `what` names them. */
		"twoFolders",
		/** The resume would run another program than the saved config names, which no owner let through: `what`. */
		"program",
		/** An output of the config lies outside the run's folder: `what` names the parameter and the path. */
		"outputPath",
		/** The text written for the run is no config. */
		"noText",
		/** The text changes what a resume can't make effective: `what` names the values. */
		"textUseless",
		/** The run's config is no YAML that can be read. */
		"noConfig",
		/** A chosen change counts only from an earlier phase on: `what` names it. */
		"tooLate",
		/** An earlier resume didn't finish: `what` is the latest phase that can be entered. */
		"unfinished",
		/** A file the phase reads isn't there: `what` names it. */
		"inputMissing",
		"cacheMissing",
		/** The stretch is off in the config. */
		"stretchOff",
		/** The config's text can't take the changes: `what` is the parameter. */
		"unwritable",
		/** The backend's check of the config found errors. */
		"invalid",
		/** The run isn't of a kind that can be resumed. */
		"scope",
		/** The config differs from the reused results in parts that can't be changed. */
		"mismatch",
		/** The backend refused for another reason: `words` has it. */
		"refused",
	),
	what: str(),
	/** The backend's own words, `""` without any. */
	words: str(),
});
export type Obstacle = Static<typeof Obstacle>;

/** Of the AI's card something was opened from: why it can't be used, or its state after something was sent; and the run. */
const OF_CARD = { card: opt(str()), run: opt(str()) };

const Change = obj({ key: str(), before: MaybeText, after: MaybeText });

/** A value the run could take over: an open change of the draft, or what the shared config says otherwise by now. */
export const Option = obj({
	...{ key: str(), before: MaybeText, after: MaybeText },
	chosen: bool(),
	/** The latest phase from which on it counts; null when resuming can't make it count. */
	from: union([EntryName, nul()]),
	useless: oneOf("", "noEffect", "notAllowed"),
	/** Whether it is the shared config's and no open change. */
	isSaved: bool(),
});
export type Option = Static<typeof Option>;

export const Plan = obj({
	/** `choose`: neither a change nor a phase is chosen. `failed`: something could not be read (`problem`). */
	kind: oneOf("ready", "choose", "blocked", "failed"),
	problem: str(),
	run: Ref,
	/** Stands for all that is shown here: a start with it does this, or nothing. */
	token: str(),
	from: union([EntryName, nul()]),
	/** The latest phase from which on all that is chosen counts. */
	latest: union([EntryName, nul()]),
	entries: arr(obj({ phase: EntryName, obstacle: union([Obstacle, nul()]) })),
	options: arr(Option),
	/** What an earlier resume that didn't finish changed in the run's config: it counts now too. */
	leftover: arr(Change),
	/** The phases that run again, with what each took the last time it ended well. */
	rerun: arr(obj({ phase: str(), seconds: MaybeNumber, at: str() })),
	kept: arr(str()),
	/** The files replaced, null where the size isn't known. */
	files: arr(obj({ path: str(), size: MaybeNumber })),
	writesConfig: bool(),
	/** The programs the resume runs otherwise than the saved config names them (`programs.ts`). */
	programs: arr(ProgramChange),
	/** Of the values asked for that the run has already: what it has, by path, as JSON. */
	held: map(str()),
	/** Runs that are computed now besides this one. */
	others: arr(str()),
	obstacles: arr(Obstacle),
	warnings: arr(str()),
	pathIssues: arr(str()),
	errors: arr(str()),
});
export type Plan = Static<typeof Plan>;

/** A resume that was sent. */
export const Attempt = obj({
	run: Ref,
	/** The backend it was sent to: it is looked for there alone. `""`: noted before this was kept. */
	address: str(),
	from: EntryName,
	at: str(),
	/**
	 * `sending`: the answer isn't there yet. `unclear`: it didn't come, and is looked for in the backend's jobs and
	 * events. `notFound`: nothing of it was found there.
	 */
	state: oneOf("sending", "started", "refused", "unclear", "notFound"),
	job: str(),
	/** Why it was refused, in the backend's words. */
	words: str(),
});
export type Attempt = Static<typeof Attempt>;

/** A stop that was asked for. */
export const Stopping = obj({
	run: Ref,
	/** As an `Attempt`'s. */
	address: str(),
	job: str(),
	at: str(),
	/** `requested`: the backend took it; the run's ending tells when its process is gone. */
	state: oneOf("sending", "requested", "refused", "unclear", "notFound"),
	words: str(),
});
export type Stopping = Static<typeof Stopping>;

export const RunControl = obj({ resume: union([Attempt, nul()]), stop: union([Stopping, nul()]) });
export type RunControl = Static<typeof RunControl>;
export const NO_CONTROL: RunControl = { resume: null, stop: null };

/**
 * How a start went. `moved`: something changed since the plan was shown; `beside`: other runs are computed; `active`,
 * `stopping` and `deleting`: the backend says the run's folder is worked in, so nothing was started. `card`: the AI's card
 * it was opened from can't be used, so nothing was sent.
 */
export const Started = obj({
	kind: oneOf(
		...(["started", "blocked", "moved", "beside", "active", "stopping", "deleting", "refused", "unclear"] as const),
		/** The run counts as computed though nobody sees by what: see `Busy`. */
		"recent",
		"someRun",
		/** The backend has several folders for the run's id: `words` names them. */
		"twoFolders",
		"card",
	),
	words: str(),
	/** Why the backend itself refused, where the plan has a word for it: one of `StartObstacle`. */
	against: opt(obj({ code: str(), what: str() })),
	...OF_CARD,
});
export type Started = Static<typeof Started>;

/** What is known of something sent for a run that no answer came for, for the person who is to free it. */
export const Unclear = obj({
	/**
	 * `waiting`: still looked for. `active`: a job that may be it goes on. `none`: nothing is held. `begun`: it did begin,
	 * as `run`, and holds nothing back any more.
	 */
	kind: oneOf("ready", "waiting", "active", "none", "begun", "failed"),
	/** Stands for what is shown here: what a person frees is what they saw. */
	token: str(),
	/** When it was sent. */
	at: str(),
	/** The run it was sent for. */
	run: str(),
	/**
	 * The backend it was sent to, when that one can't be reached and the table asks another by now: jobs and log below
	 * are then this one's, and freeing asks for a word of its own. `""` otherwise.
	 */
	gone: str(),
	/** The jobs of runs that go on at the backend. */
	jobs: arr(obj({ id: str(), type: str(), run: str() })),
	/** What the backend was last asked of this run. */
	events: arr(obj({ at: str(), kind: str(), job: str() })),
	/** The last entry of the run's log. */
	log: union([obj({ at: str(), type: str(), phase: str() }), nul()]),
});
export type Unclear = Static<typeof Unclear>;
export const Released = obj({ kind: oneOf("released", "waiting", "active", "none", "begun", "moved", "failed") });
export type Released = Static<typeof Released>;

/** What a stop would end. */
export const StopLook = obj({
	/**
	 * `none`: the backend has no job of this run that goes on, and names no process of it. `shared`: a job of its id goes on that can't be told to be
	 * this run's. `several`: more than one job of this run goes on.
	 */
	kind: oneOf("ready", "none", "shared", "several", "failed"),
	/** Its job, or the process of a run that has none (`type` is `process` then). */
	job: str(),
	type: str(),
	/** The runs of its queue that wouldn't begin any more. */
	waiting: int(),
});
export type StopLook = Static<typeof StopLook>;
export const Stopped = obj({
	kind: oneOf("requested", "none", "shared", "several", "moved", "refused", "unclear", "twoFolders", "card"),
	words: str(),
	...OF_CARD,
});
export type Stopped = Static<typeof Stopped>;
