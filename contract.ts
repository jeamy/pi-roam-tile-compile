// The table: a free canvas of tiles over one tile_compile backend. What people change is the table's own: where tiles
// are, which runs it shows, the lights' form and a draft of the config. What leaves it does so on a press alone: a
// scan of the lights, the draft saved as the backend's config, and the live editor's steps, exports and presets.
// are, which runs it shows, the lights' form and a draft of the config. What leaves it does so on a press alone: a scan
// of the lights, the draft saved as the backend's config, a run's resume and stop, and what the tools do.

import { Param } from "./config/catalog.ts";
import {
	Done,
	Edge,
	Order as EditOrder,
	Editor,
	PreviewArgs,
	Previewed,
	SuggestArgs,
	Suggested,
} from "./editor/model.ts";
import {
	ConfigChoice,
	Deleted,
	DeleteLook,
	Granted,
	GrantLook,
	Launches,
	QueueStopped,
	Reported,
	StartPlan,
} from "./launch.ts";
import { messages } from "./messages.ts";
import { tileCompilePlugin } from "./plugin.ts";
import { Previews, RenderArgs, Rendered } from "./preview/model.ts";
import { ProgramChange } from "./programs.ts";
import { Ending, Protocol } from "./protocol.ts";
import { EntryName, Plan, Released, RunControl, Started, StopLook, Stopped, Unclear } from "./run-control.ts";
import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
	viewer,
} from "./shell/objects.ts";
import {
	Agreed,
	Look,
	Order,
	OrderKind,
	StackParams,
	ToolCancelled,
	ToolFormPart,
	ToolPlan,
	ToolStarted,
	Tools,
	ValueChanges,
	ValuesOf,
} from "./tools/model.ts";

/** The table's one view. */
export const TableView = tileCompilePlugin.view("table");

const MaybeNumber = union([num(), nul()]);
const MaybeText = union([str(), nul()]);

/** A run by its id and its folder, always both: two folders may hold runs of one id. */
export const RunRef = obj({ id: str({ min: 1, max: 1024 }), dir: str({ min: 1, max: 4096 }) });
export type RunRef = Static<typeof RunRef>;

/**
 * A run as the backend lists it. `modified`: ISO, `""` when not given. `result`: whether it has a result picture, also
 * when a later resume broke off; a backend from before 86e5d800 doesn't say.
 */
/** What the built-in AI or an MCP client did to a run. `source`: who started it, `""` for a person. */
export const RunOrigin = obj({
	source: str(),
	actions: arr(obj({ what: str(), source: str(), at: str() })),
});
export type RunOrigin = Static<typeof RunOrigin>;

export const Run = obj({
	...{ id: str(), dir: str(), name: str(), status: str(), modified: str() },
	...{ result: opt(bool()), origin: opt(RunOrigin) },
});
export type Run = Static<typeof Run>;

export const TileName = oneOf(
	...(["lights", "calibration", "parameters", "monitor", "protocol", "runs", "statistics", "editor"] as const),
	...(["tools", "ai"] as const),
);
export type TileName = Static<typeof TileName>;

const Position = int({ min: -20_000, max: 20_000 });
/** Where a tile is, in the canvas's pixels, and whether only its head shows. */
export const Place = obj({ x: Position, y: Position, folded: bool() });
export type Place = Static<typeof Place>;
export const Layout = obj({
	lights: Place,
	calibration: Place,
	parameters: Place,
	monitor: Place,
	protocol: Place,
	runs: Place,
	statistics: Place,
	editor: Place,
	tools: Place,
	ai: Place,
});
export type Layout = Static<typeof Layout>;
/** What kind of page a table is seen on, `sideways` a phone held so: each arranges its tiles for itself. */
export const Device = oneOf("desktop", "tablet", "phone", "sideways");
export type Device = Static<typeof Device>;
/** Where tablets and phones have the tiles; null while nobody arranged them there. `Layout` alone is the desktop's. */
export const TouchLayouts = obj({
	tablet: union([Layout, nul()]),
	phone: union([Layout, nul()]),
	sideways: union([Layout, nul()]),
});
export type TouchLayouts = Static<typeof TouchLayouts>;

/** Why an answer of the backend could not be used. */
export const Problem = oneOf(
	"none",
	"unreachable",
	"timeout",
	"tooLarge",
	"badAnswer",
	"refused",
	"otherFolder",
	"badDefault",
);
export type Problem = Static<typeof Problem>;

/** Whether the backend answers. `seenAt`: its last good answer; `nextAt`: the next try while it is offline (ISO or ""). */
export const Connection = obj({
	state: oneOf("connecting", "online", "offline"),
	problem: Problem,
	seenAt: str(),
	nextAt: str(),
});
export type Connection = Static<typeof Connection>;

/** `watched`: the run the table shows, null for always the newest. `compared`: at most two. */
export const Choice = obj({ watched: union([RunRef, nul()]), compared: arr(RunRef, { max: 2 }) });
export type Choice = Static<typeof Choice>;

/** A phase as the backend reports it. `seconds`: null while it has no measured duration. */
export const Phase = obj({ name: str(), status: str(), progress: num(), seconds: MaybeNumber });
export type Phase = Static<typeof Phase>;

/** The run the table shows. `state`: `reading` until its first status, `live` while followed, `ended`, or `failed`. */
export const Monitor = obj({
	run: Run,
	state: oneOf("reading", "live", "ended", "failed"),
	problem: Problem,
	status: str(),
	phase: str(),
	/** Why it failed, in the backend's own words, `""` when it says nothing. */
	reason: str(),
	progress: num(),
	phases: arr(Phase),
	/** Why the log or the results could not be read, after some tries; `none` while all is well or still tried. */
	unread: Problem,
	/** The result picture: `key` changes with the file. */
	picture: union([obj({ key: str(), file: str() }), nul()]),
	/** The HTML report the backend once made of the run, null when it has none. */
	report: union([obj({ key: str(), file: str() }), nul()]),
});
export type Monitor = Static<typeof Monitor>;

/**
 * A course over the frames: at most 130 medians of neighbouring frames, null where none was measured. `lost`: the points
 * that hold a frame left out.
 */
export const Series = obj({ frames: int(), points: arr(MaybeNumber), lost: arr(int()) });
export type Series = Static<typeof Series>;

/**
 * Frames that fared alike, counted from 1. `code`: why they were used or left out, one of `backend/frames.ts`.
 * `rejected`: the registration's own reasons, joined by `+`, `""` when it took the frame: it alone leaves no frame out.
 */
export const FrameGroup = obj({ code: str(), rejected: str(), used: bool(), count: int(), first: int(), last: int() });
export type FrameGroup = Static<typeof FrameGroup>;

const Split = obj({ used: MaybeNumber, lost: MaybeNumber });
/**
 * The frames used and left out, with their medians. `blurred`: those used though their FWHM is above
 * `limit`, a multiple of the used ones' median or the measurement's ceiling, with their share of the frame weight (`g_eff`), null without weights.
 */
export const FrameStats = obj({
	used: int(),
	total: int(),
	groups: arr(FrameGroup),
	fwhm: Split,
	background: Split,
	blurred: union([obj({ limit: num(), frames: int(), share: MaybeNumber }), nul()]),
});
export type FrameStats = Static<typeof FrameStats>;

/** What was measured of each frame, by its place; null where nothing was. `group`: its place in `groups`. */
export const FrameValues = obj({
	key: str(),
	groups: arr(FrameGroup),
	group: arr(int()),
	fwhm: arr(MaybeNumber),
	background: arr(MaybeNumber),
	stars: arr(MaybeNumber),
	correlation: arr(MaybeNumber),
	weight: arr(MaybeNumber),
});
export type FrameValues = Static<typeof FrameValues>;

/** A figure a phase told as it ended: the page words the keys it knows, and shows others as they are. */
export const Fact = obj({ key: str(), values: arr(union([str(), num(), bool()])) });
export type Fact = Static<typeof Fact>;
/** How a phase ended. `text`: the runner's own words. */
export const Outcome = obj({ phase: str(), status: str(), text: str(), facts: arr(Fact) });
export type Outcome = Static<typeof Outcome>;

/** A reconstruction the runner weighed; null where a measure doesn't apply or wasn't taken. */
export const Candidate = obj({
	name: str(),
	fwhm: MaybeNumber,
	p90: MaybeNumber,
	elongation: MaybeNumber,
	noise: MaybeNumber,
});
export type Candidate = Static<typeof Candidate>;

/** What a run measured, condensed on the server. Null: not there (yet) or not applicable, never 0 in its place. */
export const Measures = obj({
	run: RunRef,
	readAt: str(),
	/** Whether they were read once the run was over: what isn't there then won't come any more. */
	afterEnd: bool(),
	starWidth: MaybeNumber,
	/** Seconds from the run's start to its end. */
	took: MaybeNumber,
	framesUsed: MaybeNumber,
	framesTotal: MaybeNumber,
	selected: MaybeText,
	reason: MaybeText,
	device: MaybeText,
	pccResidual: MaybeNumber,
	/** The stars the colour calibration was fitted to. */
	pccStars: MaybeNumber,
	/** Those of them its residual was taken over, after the sigma clip. */
	pccClipped: MaybeNumber,
	candidates: arr(Candidate),
	fwhm: union([Series, nul()]),
	frameStats: union([FrameStats, nul()]),
	/** Changes with the frames' values, `""` while there are none: `frames` answers them. */
	framesKey: str(),
	/** The registration's reference frame. */
	reference: MaybeNumber,
	/** The run's own limits, from its config. */
	limits: obj({
		fwhmRatio: MaybeNumber,
		pccStars: MaybeNumber,
		pccResidual: MaybeNumber,
		positionResidual: MaybeNumber,
	}),
	outcomes: arr(Outcome),
	/** Files the run doesn't have (yet), and files that could not be read. */
	missing: arr(str()),
	unreadable: arr(str()),
});
export type Measures = Static<typeof Measures>;

/** The result picture of a run: `key` changes with the file. */
const PictureRef = union([obj({ key: str(), file: str() }), nul()]);
export const Compared = obj({
	...{ run: Run, problem: Problem, seconds: MaybeNumber, measures: union([Measures, nul()]) },
	picture: PictureRef,
	/** Its HTML report, if the backend made one. */
	report: opt(PictureRef),
});
export type Compared = Static<typeof Compared>;

/** A config value two runs differ in, as JSON; null where a run doesn't set it. */
export const ConfigChange = obj({ key: str(), before: MaybeText, after: MaybeText });
export type ConfigChange = Static<typeof ConfigChange>;

/** Two runs side by side, the older first. `changes`: null when a config could not be read. */
export const Comparison = obj({
	state: oneOf("none", "reading", "ready"),
	runs: arr(Compared),
	changes: union([arr(ConfigChange), nul()]),
});
export type Comparison = Static<typeof Comparison>;

/**
 * The run the shown one is held against. `rule`: the last one ticked in the runs, or else the last completed one before it
 * over the same lights. `input`: the shown run's folder of lights, `""` while it isn't known.
 */
export const Against = obj({
	state: oneOf("none", "reading", "ready"),
	rule: oneOf("chosen", "sameInput"),
	input: str(),
	run: union([Compared, nul()]),
});
export type Against = Static<typeof Against>;

export const Address = str({ max: 300 });

/** Where a value of the draft came from. */
export const Origin = oneOf("hand", "default", "run", "situation", "preset", "match", "ai");
export type Origin = Static<typeof Origin>;

/** A changed value of the draft: as JSON, and as it is written in the file (`1e-2`). */
export const Edit = obj({ json: str(), source: str(), from: Origin });
export type Edit = Static<typeof Edit>;

/** The config draft everyone at the table shares: the changes alone. `rev` rises with each of them. */
export const Draft = obj({ rev: int(), edits: map(Edit), situations: arr(str()) });
export type Draft = Static<typeof Draft>;

/** The config the draft is of. All values are JSON, by the parameter's path. */
export const Config = obj({
	state: oneOf("reading", "ready", "failed"),
	problem: Problem,
	/** The backend's file. */
	source: str(),
	/** Changes with the backend's parameters: then `catalog` answers others. */
	stamp: str(),
	/** The parameters' values in the file the draft started from; one it doesn't name has its default. */
	values: map(str()),
	/** Keys of the file the backend's schema doesn't have. They stay as they are. */
	unknown: arr(str()),
	/** What someone saved since the draft was begun; null when nothing. Until it is settled nothing is saved. */
	foreign: union([arr(ConfigChange), nul()]),
	presets: arr(str()),
	/** The shown run's own config. */
	run: union([obj({ run: RunRef, name: str(), values: map(str()) }), nul()]),
});
export type Config = Static<typeof Config>;

const FolderPath = str({ max: 4096 });
const FilterId = str({ min: 1, max: 40 });
/** Where a filter's flats are (`config/flats.ts`). */
const FlatOf = obj({
	from: oneOf("config", "folder", "master"),
	path: str({ max: 4096 }),
	pattern: str({ max: 200 }),
});
export const Filter = obj({
	...{ id: FilterId, name: str(), folder: str(), pattern: str(), flat: FlatOf },
	/** Switched off: kept, but neither scanned nor computed. */
	off: opt(bool()),
});
export type Filter = Static<typeof Filter>;

/** What a run starts from: the lights' form. The colour mode isn't here: it is the config's `data.color_mode`. */
export const Lights = obj({
	input: str(),
	runsDir: str(),
	runName: str(),
	object: str(),
	framesMin: int(),
	/** The rows of a queue: a folder, or a pattern in one, each. For monochrome lights one per filter. */
	filters: arr(Filter),
	/** Lights that aren't monochrome are read from the rows too, one run per folder. */
	several: opt(bool()),
});
export type Lights = Static<typeof Lights>;

const Range = union([obj({ low: num(), high: num() }), nul()]);
/** What a scan found. A null says that no file told it. */
/** A file a scan looked at, with what its header told. */
export const ScannedFrame = obj({
	...{ name: str(), folder: str(), camera: str() },
	...{ exposure: MaybeNumber, gain: MaybeNumber, temperature: MaybeNumber },
});
export type ScannedFrame = Static<typeof ScannedFrame>;

export const ScanResult = obj({
	at: str(),
	ok: bool(),
	folders: arr(obj({ folder: str(), frames: int() })),
	frames: int(),
	/** How many files' headers the answer holds: the backend sends the first ones of many. */
	looked: int(),
	width: MaybeNumber,
	height: MaybeNumber,
	colorMode: MaybeText,
	bayer: MaybeText,
	/** From the headers of the files looked at. */
	exposure: Range,
	gain: Range,
	temperature: Range,
	camera: MaybeText,
	/** From the file names, where all of them say the same. */
	namedExposure: MaybeNumber,
	namedGain: MaybeNumber,
	errors: arr(str()),
	warnings: arr(str()),
	/** The files looked at, as many as are kept. Absent in a scan from before. */
	list: opt(arr(ScannedFrame)),
});
export type ScanResult = Static<typeof ScanResult>;

/** The table's own scan. `lost`: the backend no longer knows it; `unclear`: nobody knows whether it began. */
export const Scan = obj({
	state: oneOf("none", "running", "done", "failed", "lost", "unclear"),
	folders: arr(str()),
	startedAt: str(),
	message: str(),
	result: union([ScanResult, nul()]),
});
export type Scan = Static<typeof Scan>;

/** What a look at the draft before saving it says. */
export const Review = obj({
	/** `unconfirmed`: the text would run another program than the saved one, which no owner let through. */
	kind: oneOf("ready", "nothing", "invalid", "foreign", "unwritable", "unconfirmed", "failed"),
	/** The programs the text to be saved names otherwise than the saved config (`programs.ts`). */
	programs: arr(ProgramChange),
	problem: Problem,
	rev: int(),
	changes: arr(ConfigChange),
	/** With `unwritable`: the parameter the file's text can't take, and why (`config/yaml.ts`). */
	blocked: union([obj({ path: str(), why: oneOf("syntax", "alias", "group", "layout") }), nul()]),
	errors: arr(str()),
	warnings: arr(str()),
	pathIssues: arr(str()),
});
export type Review = Static<typeof Review>;

/** How a save went. `unclear`: the backend can't say now; the config is read again as soon as it answers. */
export const Saved = obj({
	kind: oneOf("saved", "nothing", "invalid", "foreign", "moved", "unwritable", "unconfirmed", "notSaved", "unclear"),
	problem: Problem,
	errors: arr(str()),
});
export type Saved = Static<typeof Saved>;

/** How keeping the draft under a name went. */
export const Templated = obj({
	kind: oneOf("saved", "exists", "badName", "invalid", "unconfirmed", "failed"),
	path: str(),
	errors: arr(str()),
});
export type Templated = Static<typeof Templated>;

export const HelpText = obj({ label: str(), short: str(), detail: str() });
export type HelpText = Static<typeof HelpText>;

/** A folder as the backend shows it. `denied`: outside the folders it is allowed to read. */
export const Listing = obj({
	kind: oneOf("listed", "denied", "failed"),
	path: str(),
	parent: MaybeText,
	items: arr(obj({ name: str(), path: str(), folder: bool() })),
});
export type Listing = Static<typeof Listing>;

/** The AI's card a start, a resume or a stop was opened from: it has to be open still, and is dismissed with it. */
const CardId = str({ max: 40 });
/** A whole config as text. */
const ConfigText = str({ max: 500_000 });
const WANTED = {
	run: RunRef,
	paths: union([arr(str({ max: 300 }), { max: 5000 }), nul()]),
	from: union([EntryName, nul()]),
	/** The run's config as written by a person, in the place of chosen changes. */
	text: opt(ConfigText),
};

/** A filter of the lights to compute alone, `""` for all of them. */
const FilterChoice = str({ max: 40 });

export const TableKind = tileCompilePlugin.thing("table", {
	// Version 2 added the lights, the draft and the tiles for them, version 3 the protocol in the place of the monitor's
	// log and more of a run's measures, version 4 the live editor, the tools, the AI, whose talk is held apart (`ai/own.ts`), and what is done to runs: started, resumed,
	// stopped, deleted. What tables stored is migrated in `own.server.ts`.
	version: 4,
	make: { atLeast: editor },
	state: {
		/** The address asked, `""` when the default one is unusable. */
		address: str(),
		layout: Layout,
		touchLayouts: TouchLayouts,
		choice: Choice,
		connection: Connection,
		runs: arr(Run),
		monitor: union([Monitor, nul()]),
		measures: union([Measures, nul()]),
		comparison: Comparison,
		/** The shown run's errors, warnings and course. */
		protocol: union([Protocol, nul()]),
		/** How the listed runs ended that have no result, the shown one too. */
		endings: arr(Ending),
		against: Against,
		config: Config,
		draft: Draft,
		lights: Lights,
		scan: Scan,
		/** The last resume and the last stop asked for at this table. */
		control: RunControl,
		/** The live editor: its steps are the table's, its pictures the backend's. */
		editor: Editor,
		/** What the background extraction and the stretch looked like last with values someone tried. */
		previews: Previews,
		/** What is set for the tools, and how the last of each went. */
		tools: Tools,
		/** The last start, report and deletion asked for at this table. */
		launches: Launches,
	},
	methods: {
		/** The backend's parameters as its schema has them now. */
		catalog: method(undefined, obj({ stamp: str(), params: arr(Param) })),
		/** The backend's help texts by parameter, none when it has no such file. */
		help: method(obj({ language: oneOf("de", "en") }), map(HelpText)),
		/** Changes values of the draft, null taking a change back. Only the parameters named change. */
		editParams: method(
			obj({
				changes: arr(obj({ path: str({ max: 300 }), typed: union([str({ max: 4000 }), nul()]) }), {
					min: 1,
					max: 5000,
				}),
				from: Origin,
			}),
		),
		/** Takes every change back. */
		clearDraft: method(),
		setSituation: method(obj({ situation: str({ max: 40 }), on: bool() })),
		/** Takes in a preset's or the shown run's values as changes; answers how many, and the keys it left out. */
		loadValues: method(
			obj({ preset: union([str({ max: 300 }), nul()]) }),
			/** `programs`: the keys that name a program, left out for who isn't an owner of the Pi. */
			obj({ changed: int(), unknown: arr(str()), programs: arr(str()) }),
		),
		/** Writes the draft as a preset of its own; one that exists is replaced only with `replace`. */
		saveTemplate: method(obj({ name: str({ min: 1, max: 100 }), replace: bool() }), Templated),
		/** The versions the backend keeps of the shared config, the newest first. */
		versions: method(undefined, arr(obj({ id: str(), at: str(), source: str() }))),
		/**
		 * Takes in a whole config as changes: the version `version`, or with null every default. Answers as `loadValues`.
		 */
		restore: method(
			obj({ version: union([str({ max: 100 }), nul()]) }),
			obj({ changed: int(), unknown: arr(str()), programs: arr(str()) }),
		),
		/** An owner's word that `value` of the program key `path` may be sent. */
		confirmProgram: method(obj({ path: str({ max: 300 }), value: str({ max: 4096 }) })),
		/** Begins again from the config as it is saved now, own changes kept but for those at `theirs`. */
		rebase: method(obj({ theirs: arr(str({ max: 300 }), { max: 5000 }) })),
		setLights: method(
			obj({
				input: opt(FolderPath),
				runsDir: opt(FolderPath),
				runName: opt(str({ max: 200 })),
				object: opt(str({ max: 200 })),
				framesMin: opt(int({ min: 1, max: 1_000_000 })),
				several: opt(bool()),
			}),
		),
		addFilter: method(),
		setFilter: method(
			obj({
				...{ id: FilterId, name: opt(str({ max: 40 })), folder: opt(FolderPath), pattern: opt(str({ max: 200 })) },
				flat: opt(FlatOf),
				off: opt(bool()),
			}),
		),
		removeFilter: method(obj({ id: FilterId })),
		// The nine below reach the machine itself. The server lets an Admin of the Pi through, nobody else.
		/** The folders the backend may read, `path` null for the topmost ones. */
		browse: method(obj({ path: union([FolderPath, nul()]), files: bool() }), Listing),
		/**
		 * Scans the lights' folders: `folders` as the caller sees them, refused when they have changed since. Refused
		 * while a run goes on or nobody knows whether one does, unless `besideRun`.
		 */
		scanLights: method(obj({ folders: arr(FolderPath, { max: 40 }), besideRun: bool() })),
		/** Has the backend check the draft, and says what a save would change. */
		review: method(undefined, Review),
		/** Saves the draft as `review` saw it (`rev`) as the backend's config. */
		saveConfig: method(obj({ rev: int() }), Saved),
		/**
		 * What resuming the shown run would do: `paths` are the draft's changes to take over, null for all that count;
		 * `from` is the phase to begin at, null for the latest that does. It starts nothing.
		 */
		planResume: method(obj(WANTED), Plan),
		/**
		 * Resumes the run as the plan with `token` says, or not at all: it writes into the run's folder and starts a
		 * computation. `besideRun`: although other runs are computed.
		 */
		startResume: method(
			obj({ ...WANTED, token: str({ min: 1, max: 100 }), besideRun: bool(), card: opt(CardId) }),
			Started,
		),
		/** The versions the run's folder keeps of its config, the newest first. */
		runVersions: method(obj({ run: RunRef }), arr(obj({ id: str(), at: str(), source: str() }))),
		/** The run's config as it is, or as a version of it had it. */
		runConfig: method(obj({ run: RunRef, version: union([str({ max: 100 }), nul()]) }), str()),
		/** The config the AI's card brings along for a resume of `run`, or for a new run. */
		cardConfig: method(obj({ card: CardId, run: union([RunRef, nul()]) }), str()),
		/** What a stop of the run would end. */
		lookStop: method(obj({ run: RunRef }), StopLook),
		/** Stops the run's `job`, as `lookStop` named it. */
		stopRun: method(obj({ run: RunRef, job: str({ min: 1, max: 200 }), card: opt(CardId) }), Stopped),
		/** What a new run over the lights would be, with the saved config, with the draft's changes or with `text`. It starts nothing. */
		planStart: method(obj({ config: ConfigChoice, filter: FilterChoice, text: opt(ConfigText) }), StartPlan),
		/** Starts it as the plan with `token` says, or not at all. `besideRun`: although other runs are computed. */
		startRun: method(
			obj({
				...{ config: ConfigChoice, filter: FilterChoice, token: str({ min: 1, max: 100 }) },
				...{ text: opt(ConfigText), besideRun: bool(), card: opt(CardId) },
			}),
			Started,
		),
		/** Ends the queue this table started: the run that is computed, and all that wait. */
		stopQueue: method(obj({ job: str({ min: 1, max: 200 }) }), QueueStopped),
		/** Has the backend write the shown run's HTML report into its folder. */
		makeReport: method(obj({ run: RunRef }), Reported),
		// The three below are an owner's of the Pi: what they do can't be taken back.
		lookDelete: method(obj({ run: RunRef }), DeleteLook),
		/**
		 * Deletes the run's folder for good. `typed`: the run's id as the person wrote it. `token`: stands for what
		 * `lookDelete` showed; when any of it is another by now, nothing is deleted. `incomplete`: `""`, or the token
		 * of what the backend couldn't archive, to delete all the same.
		 */
		deleteRun: method(
			obj({ run: RunRef, typed: str({ max: 1024 }), token: str({ max: 100 }), incomplete: str({ max: 100 }) }),
			Deleted,
		),
		/** Allows the backend to read a folder and all below it, for good. */
		lookGrant: method(obj({ path: FolderPath }), GrantLook),
		/** `target`: the folder `lookGrant` showed; it is that one or none. */
		grantFolder: method(obj({ path: FolderPath, target: FolderPath }), Granted),
		/** What is known of a resume of the run, or a new run, that no answer came for. */
		lookUnclear: method(obj({ run: RunRef }), Unclear),
		/** Frees what `lookUnclear` showed, so that it can be sent anew. */
		releaseUnclear: method(obj({ run: RunRef, token: str({ max: 100 }), gone: bool() }), Released),
		// The three below reach the backend: an Admin of the Pi. Every step writes the run's working copy.
		/** Edits a run's result, or saves what came of it. */
		editorOrder: method(obj({ order: EditOrder }), Done),
		/** What a step would make of the picture; it writes nothing. */
		editorPreview: method(PreviewArgs, Previewed),
		editorSuggest: method(SuggestArgs, Suggested),
		/** An address of one of the editor's pictures for the caller's page. */
		/** `edge`: as large as the page shows it, where the backend makes it so; else the whole picture. */
		editorPicture: method(obj({ key: str({ min: 1, max: 100 }), edge: opt(Edge) }), str()),
		/** Has the backend compute a preview with values nobody took over yet. It changes neither run nor config. */
		renderPreview: method(RenderArgs, Rendered),
		/** An address of one of the previews' pictures for the caller's page. */
		previewUrl: method(obj({ key: str({ min: 1, max: 64 }) }), str()),
		setToolForm: method(ToolFormPart),
		/** Sets values for a tool beside the config's, which stays as it is. */
		setToolValues: method(obj({ of: ValuesOf, changes: ValueChanges })),
		/** The raw stack's parameters by group, as the backend has them now. */
		stackParams: method(undefined, StackParams),
		/** An address of the last raw stack's report, `""` without one. */
		stackReportUrl: method(undefined, str()),
		/** ASTAP's program and folder: the backend runs what is there, so the server lets an owner of the Pi alone set them. */
		setAstap: method(obj({ program: opt(FolderPath), dataDir: opt(FolderPath) })),
		// Those below reach the machine too; installing a program is an owner's.
		/** Has the backend look for what is there; `problem` `""` when it answered. It writes nothing. */
		lookTool: method(obj({ what: Look }), obj({ problem: str() })),
		/** What `order` would write, load or compute. It starts nothing. */
		planTool: method(obj({ order: Order }), ToolPlan),
		/** Does what the plan with `token` says, or nothing: sent once. */
		startTool: method(obj({ order: Order, token: str({ min: 1, max: 100 }), agreed: Agreed }), ToolStarted),
		cancelTool: method(obj({ kind: OrderKind, job: str({ min: 1, max: 200 }) }), ToolCancelled),
		/**
		 * What is known of a tool's order no answer came for; `stem`: what its files begin with; `address`: where it was
		 * sent, `""` for the table's backend. Only an address something is held at is asked.
		 */
		lookUnclearTool: method(obj({ kind: OrderKind, stem: FolderPath, address: Address }), Unclear),
		/** Frees what `lookUnclearTool` showed, so that it can be sent anew. */
		releaseTool: method(
			obj({ kind: OrderKind, stem: FolderPath, address: Address, token: str({ max: 100 }), gone: bool() }),
			Released,
		),
		/** An address of the shown run's result picture, or a compared one's, for the caller's page. */
		pictureUrl: method(obj({ key: str({ min: 1, max: 64 }) }), str()),
		/** An event of the shown run's protocol as it was written, as JSON; `""` when it isn't there. */
		rawEvent: method(obj({ run: RunRef, event: str({ min: 1, max: 100 }) }), str()),
		/** An address of the run's HTML report, to be opened on its own. */
		reportUrl: method(obj({ key: str({ min: 1, max: 64 }) }), str()),
		/** Every frame's values of the shown run as they are now; `measures.framesKey` tells when there are others. */
		frames: method(undefined, FrameValues),
		/** The files in a run's folder. They name what the machine's folders hold, so Admins only. */
		runFiles: method(obj({ run: RunRef }), arr(obj({ path: str(), size: int() }))),
		/** An address of one of them, to be opened or saved. */
		runFileUrl: method(obj({ run: RunRef, path: str({ min: 1, max: 1000 }) }), str()),
		/** Opens a run's folder on the machine; false where the backend is on another one. */
		openRunFolder: method(obj({ run: RunRef }), bool()),
		/** An address of a run's whole log, to be read on its own or saved. */
		logUrl: method(obj({ run: RunRef, save: bool() }), str()),
		/** Asks the backend again now. */
		askAgain: method(),
		/**
		 * `on`: whose arrangement is meant, the desktop's when it isn't said; so too for `fold` and `tidy`. `from`: where the
		 * page put the tiles by itself, which is what is changed while nobody arranged them.
		 */
		move: method(obj({ tile: TileName, x: Position, y: Position, on: opt(Device), from: opt(Layout) })),
		fold: method(obj({ tile: TileName, folded: bool(), on: opt(Device), from: opt(Layout) })),
		/** Puts the tiles in order. `heights`: how high they are on the page, by name; `size`: how large their canvas is. */
		tidy: method(
			obj({
				heights: map(int({ min: 0, max: 5000 })),
				on: opt(Device),
				size: opt(obj({ width: int({ min: 1, max: 20_000 }), height: int({ min: 1, max: 20_000 }) })),
			}),
		),
		/** Shows a run of the list, or always the newest (null). It changes nothing in the backend. */
		watchRun: method(obj({ run: union([RunRef, nul()]) })),
		/** Takes a run into the comparison or out of it; a third one replaces the one taken first. */
		compare: method(obj({ run: RunRef, on: bool() })),
		/** Asks another backend; `""` goes back to the default. */
		setAddress: method(obj({ address: Address })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				...([
					"address",
					"layout",
					"touchLayouts",
					"choice",
					"connection",
					"runs",
					"monitor",
					"measures",
					"comparison",
				] as const),
				...(["protocol", "endings", "rawEvent"] as const),
				...(["against", "frames", "reportUrl", "logUrl"] as const),
				...(["config", "draft", "lights", "scan", "control", "launches", "catalog", "help"] as const),
				...(["tools", "stackParams", "stackReportUrl"] as const),
				...(["previews", "previewUrl"] as const),
				...(["pictureUrl", "askAgain", "editor", "editorPicture"] as const),
			],
			atLeast: viewer,
		},
		arrange: {
			label: messages.message("tickArrange"),
			gives: [
				...(["read", "move", "fold", "tidy", "watchRun", "compare"] as const),
				...(["editParams", "clearDraft", "setSituation", "loadValues", "rebase"] as const),
				...(["versions", "restore", "saveTemplate"] as const),
				"confirmProgram",
				...(["setLights", "addFilter", "setFilter", "removeFilter"] as const),
				...(["browse", "scanLights", "review", "saveConfig"] as const),
				...(["planResume", "startResume", "lookStop", "stopRun", "lookUnclear", "releaseUnclear"] as const),
				...(["runVersions", "runConfig", "cardConfig"] as const),
				...(["runFiles", "runFileUrl", "openRunFolder"] as const),
				...(["renderPreview", "editorOrder", "editorPreview", "editorSuggest"] as const),
				...(["setToolForm", "setToolValues", "lookTool", "planTool", "startTool", "cancelTool"] as const),
				...(["lookUnclearTool", "releaseTool"] as const),
				...(["planStart", "startRun", "stopQueue", "makeReport"] as const),
				...(["lookDelete", "deleteRun", "lookGrant", "grantFolder"] as const),
			],
			atLeast: editor,
		},
		// No `atLeast`: an Admin's. The server asks for more in `setAddress`: only an owner of the Pi may choose what it calls.
		manage: { label: messages.message("tickManage"), for: "people", gives: ["read", "setAddress", "setAstap"] },
	},
});

export type TableId = IdOf<typeof TableKind>;
export const TableId = str<TableId>();

export const sameRun = (a: RunRef | null, b: RunRef | null) => a?.id === b?.id && a?.dir === b?.dir;
