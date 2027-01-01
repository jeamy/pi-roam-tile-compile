// The shapes of starting new runs and of what else is done to them: the plan of a start as it is shown before it is
// confirmed, how one went that was sent, a queue of filters, an HTML report, a deletion, and a folder allowed.

import { ProgramChange } from "./programs.ts";
import { arr, bool, int, nul, num, obj, oneOf, type Static, str, union } from "./shell/objects.ts";

const MaybeNumber = union([num(), nul()]);
const MaybeText = union([str(), nul()]);
const Ref = obj({ id: str(), dir: str() });
const Change = obj({ key: str(), before: MaybeText, after: MaybeText });

/** With which config: the saved one, that with the draft's open changes, or one given as text. */
export const ConfigChoice = oneOf("draft", "saved", "text");
export type ConfigChoice = Static<typeof ConfigChoice>;

/** What makes a start impossible. `what`: the folder, the filter or the parameter it is about. */
export const StartObstacle = obj({
	code: oneOf(
		"noInput",
		/** Every row of the list is switched off. */
		"allOff",
		/** No absolute path. */
		"relative",
		/** The backend may not read the folder, or can't. */
		"denied",
		"missing",
		"noFolder",
		/** No FITS file there, or none the pattern matches. */
		"noFiles",
		/** The backend may not write there. */
		"runsDirDenied",
		/** Someone else saved the config since the draft was begun. */
		"foreign",
		/** The config's text can't take the changes: `what` is the parameter. */
		"unwritable",
		"noConfig",
		/** The text given in its place is none. */
		"noText",
		"invalid",
		/** The run needs data from a path that isn't there. */
		"path",
		/** Something was sent to this backend and nobody knows yet whether it began. */
		"unclear",
		/** The backend's runner doesn't take the ids of a queue. */
		"queueIds",
		/** A queue this table started goes on. */
		"queueRuns",
		/** `.` or `..` is no name for a filter. */
		"filterName",
		/** Two runs of the queue would get the same id: `what`. */
		"sameId",
		/** The run would use another program than the saved config names, which no owner let through: `what`. */
		"program",
		/** Flats are on, and these filters of several have none of their own: `what` names them. */
		"flatMissing",
		/** The filter `what` has no folder, file or shared folder for its flats. */
		"flatNoSource",
		/** No flat there: `what` is the folder, with the pattern. */
		"noFlats",
		/** This backend doesn't take flats per filter. */
		"flatOldBackend",
		/** The backend can't use what filter `what` says of its flats. */
		"flatRefused",
		/** Where the runs would go is somebody's folder already: `what`. */
		"targetExists",
		/** The same for a single run: a run or folder has its name. */
		"runExists",
		/** One run reads one folder: `what` names those that were sent. */
		"severalInputs",
		/** A filter alone is computed without its pattern, and that would take in other files. */
		"patternAlone",
	),
	what: str(),
});
export type StartObstacle = Static<typeof StartObstacle>;

/** What is worth knowing before a start and doesn't stop it. */
export const StartHint = obj({
	code: oneOf(
		"noScan",
		"scanOther",
		/** `what`: `<files now>|<files scanned>`. */
		"scanStale",
		"scanErrors",
		/** `what`: `<the scan's>|<the config's>`. */
		"modeDiffers",
		/** `what`: `<files>|<the least wanted>`. */
		"fewFrames",
		"noSource",
		/** The output folder is made by the backend. */
		"runsDirNew",
		/** The backend lists only runs in its own folder. */
		"runsDirUnlisted",
		"renamed",
		/** Several filters take the same files. */
		"sameFiles",
		/** Several filters are divided by the same flats: `what` is one of them, or `""` for all of a queue. */
		"sameFlats",
		/** Filters have flats of their own, and flats are off. */
		"flatsOff",
		/** A check of the backend's own that isn't fulfilled. */
		"guardrail",
		/** Another job of the backend goes on. */
		"job",
	),
	what: str(),
});
export type StartHint = Static<typeof StartHint>;

export const StartPlan = obj({
	/** `failed`: something could not be read (`problem`). */
	kind: oneOf("ready", "blocked", "failed"),
	problem: str(),
	/** Stands for all that is shown here: a start with it does this, or nothing. */
	token: str(),
	config: ConfigChoice,
	/** The draft's open changes against the saved config, or those of the text given. */
	changes: arr(Change),
	/** One run per filter, one after the other. */
	queue: bool(),
	/** The filters of the lights, to compute one of them alone. */
	filters: arr(obj({ id: str(), name: str() })),
	/** The one computed alone, `""` for all. */
	filter: str(),
	/**
	 * What is computed: a folder, with a pattern for some of its files. `files`: null when it can't be read. `flat`: the
	 * filter's own flats, `""` for the config's.
	 */
	items: arr(obj({ filter: str(), folder: str(), pattern: str(), files: MaybeNumber, flat: str() })),
	/** The table's own scan. `other`: it was of other folders. */
	scan: obj({ state: oneOf("none", "other", "current"), at: str(), frames: MaybeNumber, mode: MaybeText }),
	mode: str(),
	calibration: arr(obj({ kind: oneOf("bias", "dark", "flat"), source: str() })),
	/** The programs the run uses otherwise than the saved config names them (`programs.ts`). */
	programs: arr(ProgramChange),
	/** The run's name; the date and the time come after it. */
	name: str(),
	/** `""` when the backend doesn't tell its own. */
	runsDir: str(),
	ownRunsDir: bool(),
	/** The newest run over the same folder, and what differs from it. */
	last: union([obj({ run: str(), at: str(), changes: arr(Change) }), nul()]),
	/** Runs that are computed now. */
	others: arr(str()),
	/** Of what was sent without an answer: the run by which a person looks at it and frees it. */
	held: union([Ref, nul()]),
	obstacles: arr(StartObstacle),
	hints: arr(StartHint),
	errors: arr(str()),
	warnings: arr(str()),
	pathIssues: arr(str()),
});
export type StartPlan = Static<typeof StartPlan>;

/** A run of a queue. `state` is the backend's word. */
export const QueueItem = obj({ filter: str(), run: str(), state: str(), error: str() });
export type QueueItem = Static<typeof QueueItem>;

/** A start that was sent. */
export const Launch = obj({
	/** The run's id, of a queue the one of its first run. */
	id: str(),
	/** The backend it went to: it is looked for, followed and stopped there and nowhere else. */
	address: str(),
	at: str(),
	queue: bool(),
	/** `unclear`: no answer came; it is looked for in the backend's jobs and events. `notFound`: nothing was there. */
	state: oneOf("sending", "started", "refused", "unclear", "notFound"),
	job: str(),
	words: str(),
	/** Where the backend writes the runs, `""` until it told. */
	runsDir: str(),
	/** Of a queue: its runs, and how its job stands. `lost`: the backend was started anew and knows it no more. */
	items: arr(QueueItem),
	queueState: oneOf("", "running", "ok", "error", "cancelled", "lost"),
	/** Whether the whole queue was asked to stop. */
	stop: oneOf("", "sending", "requested", "refused", "unclear"),
	/** Why the stop was refused, in the backend's words. */
	stopWords: str(),
});
export type Launch = Static<typeof Launch>;

export const Report = obj({
	run: Ref,
	address: str(),
	at: str(),
	job: str(),
	state: oneOf("sending", "running", "done", "failed", "refused", "unclear", "notFound"),
	words: str(),
});
export type Report = Static<typeof Report>;

export const Deletion = obj({
	run: Ref,
	address: str(),
	at: str(),
	/** How many files it had, to tell afterwards whether some are gone. */
	files: int(),
	/** The folder as the backend had it, and some of what lay beside it. */
	dir: str(),
	beside: arr(str()),
	/** The number of the last thing the backend had noted before. */
	seq: int(),
	/**
	 * `deleted`: the backend removed its folder. `partial`: it is there with a part of the files. `notFound`: with all of
	 * them. `away`: the folder can't be found, and nothing shows that it was deleted.
	 */
	state: oneOf("sending", "deleted", "partial", "refused", "unclear", "notFound", "away"),
	/** The backend's words, or what is left. */
	words: str(),
});
export type Deletion = Static<typeof Deletion>;

export const Launches = obj({
	/** The last start that was tried. */
	launch: union([Launch, nul()]),
	/** The last queue that began: another start doesn't take its place. */
	queue: union([Launch, nul()]),
	report: union([Report, nul()]),
	deletion: union([Deletion, nul()]),
});
export type Launches = Static<typeof Launches>;
export const NO_LAUNCHES: Launches = { launch: null, queue: null, report: null, deletion: null };

export const QueueStopped = obj({ kind: oneOf("requested", "none", "refused", "unclear"), words: str() });
export type QueueStopped = Static<typeof QueueStopped>;

/** `active`: the run is computed or a report is made of it. `failed`: that could not be read. */
export const Reported = obj({
	kind: oneOf("started", "active", "moved", "failed", "refused", "unclear"),
	words: str(),
});
export type Reported = Static<typeof Reported>;

/** What a deletion would remove. `files` and `bytes`: those the backend lists; it leaves out its caches. */
export const DeleteLook = obj({
	kind: oneOf(
		"ready",
		"active",
		"notListed",
		"unclear",
		"failed",
		/** Another run lies in its folder: `what`. */
		"holdsRuns",
		/** It is the folder of all runs, one the backend was allowed, or holds such a one: `what`. */
		"runsRoot",
		/** The lights or the calibration it was made of lie in its folder: `what`. */
		"lightsInside",
	),
	/** The folder as the backend has it: links are followed. */
	dir: str(),
	files: int(),
	/** Of those the backend tells the size of; `unsized`: how many others there are. */
	bytes: num(),
	unsized: int(),
	/** The number of the last thing the backend has noted. */
	seq: int(),
	modified: str(),
	/** Where its lights were, `""` when its log doesn't tell. `stays`: that this is outside was seen. */
	input: str(),
	stays: bool(),
	/** Lights and calibration that can't be told to lie elsewhere. */
	unsure: arr(str()),
	/** Files that no run makes by itself, and how many more there are. A link: `<path> -> <where it leads>`. */
	foreign: arr(str()),
	moreForeign: int(),
	/** Folders in it whose contents nobody saw. */
	unseen: arr(str()),
	/** Some of what lies beside it. */
	beside: arr(str()),
	what: str(),
	words: str(),
	/** Stands for all that is shown here: a deletion with it is of just this. */
	token: str(),
});
export type DeleteLook = Static<typeof DeleteLook>;

export const Deleted = obj({
	kind: oneOf(
		"deleted",
		/** It broke off: `words` tells what is left. */
		"partial",
		"mistyped",
		"notListed",
		"active",
		/** See `DeleteLook`. */
		"holdsRuns",
		"runsRoot",
		"lightsInside",
		"failed",
		/** The live editor or one of the tools is at a file in it, or may still be: `words` names them. */
		"inUse",
		/** The original lights or calibration files are in the run's folder. */
		"rawInside",
		/** It counts as computed though nobody sees by what: see `Busy`. */
		"recent",
		"someRun",
		/** A drive or folder is mounted in the run's: `words` names where. */
		"mounted",
		/** One was mounted there while it was deleted: that is untouched, other files are gone. `words` names where. */
		"mountedLate",
		/** The run's folder is a link, which stays as what it leads to does: `words` names that. */
		"linked",
		/** The backend has several folders for the run's id: `words` names them. */
		"twoFolders",
		/** The backend could not archive all it keeps of a run: `issues`. */
		"incomplete",
		"identity",
		/** The archive could not be written. */
		"snapshot",
		"otherFolder",
		/** What was agreed to isn't what is missing now. */
		"moved",
		"refused",
		"unclear",
	),
	words: str(),
	issues: arr(obj({ path: str(), reason: str() })),
	/** Stands for `issues`: a deletion all the same names it. */
	token: str(),
});
export type Deleted = Static<typeof Deleted>;

const NO_GRANT = [
	...(["relative", "whole", "dots", "system", "control", "missing", "noFolder", "tooWide", "refused"] as const),
] as const;
/** What allowing a folder would be, before it is sent. */
export const GrantLook = obj({
	/** `leads`: it leads to `path`, which isn't allowed from here. The others are those of `Granted`. */
	kind: oneOf("ready", "already", "leads", ...NO_GRANT),
	/** The folder that would be allowed, with its links followed. */
	path: str(),
	linked: bool(),
	/** Whether the backend told where it leads. */
	known: bool(),
	words: str(),
});
export type GrantLook = Static<typeof GrantLook>;

export const Granted = obj({
	/**
	 * `control`: a line break or another control character in it. `whole`: the root of a drive. `dots`: `.` or `..` in it. `system`: a folder of the operating system. `tooWide`: the backend
	 * doesn't allow `path` as a whole. `linked`:
	 * allowed, but it led to `path`. `already`: the backend may read it as it is. `moved`: it leads elsewhere than shown.
	 */
	kind: oneOf("granted", "linked", "already", "moved", "leads", ...NO_GRANT, "unclear"),
	/** The folder as the backend has it: links are followed. */
	path: str(),
	words: str(),
});
export type Granted = Static<typeof Granted>;
