// The table: a free canvas of tiles over one tile_compile backend. What people change is the table's own: where tiles
// are, which runs it shows, the lights' form and a draft of the config. Two things leave it, each on a press alone: a
// scan of the lights, and the draft saved as the backend's config.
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
} from "@earendil-works/pi-roam/v1";
import { Param } from "./config/catalog.ts";
import { messages } from "./messages.ts";
import { tileCompilePlugin } from "./plugin.ts";
import { Ending, Protocol } from "./protocol.ts";

/** The table's one view. */
export const TableView = tileCompilePlugin.view("table");

const MaybeNumber = union([num(), nul()]);
const MaybeText = union([str(), nul()]);

/** A run by its id and its folder, always both: two folders may hold runs of one id. */
export const RunRef = obj({ id: str({ min: 1, max: 1024 }), dir: str({ min: 1, max: 4096 }) });
export type RunRef = Static<typeof RunRef>;

/** A run as the backend lists it. `modified`: ISO, `""` when not given. */
export const Run = obj({ id: str(), dir: str(), name: str(), status: str(), modified: str() });
export type Run = Static<typeof Run>;

export const TileName = oneOf("lights", "calibration", "parameters", "monitor", "protocol", "runs", "statistics");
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
});
export type Layout = Static<typeof Layout>;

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

export const Compared = obj({ run: Run, problem: Problem, seconds: MaybeNumber, measures: union([Measures, nul()]) });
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
export const Origin = oneOf("hand", "default", "run", "situation", "preset", "match");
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
export const Filter = obj({ id: FilterId, name: str(), folder: str(), pattern: str() });
export type Filter = Static<typeof Filter>;

/** What a run starts from: the lights' form. The colour mode isn't here: it is the config's `data.color_mode`. */
export const Lights = obj({
	input: str(),
	runsDir: str(),
	runName: str(),
	object: str(),
	framesMin: int(),
	/** For monochrome lights: a folder, or a pattern in one, per filter. */
	filters: arr(Filter),
});
export type Lights = Static<typeof Lights>;

const Range = union([obj({ low: num(), high: num() }), nul()]);
/** What a scan found. A null says that no file told it. */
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
	kind: oneOf("ready", "nothing", "invalid", "foreign", "unwritable", "failed"),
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
	kind: oneOf("saved", "nothing", "invalid", "foreign", "moved", "unwritable", "notSaved", "unclear"),
	problem: Problem,
	errors: arr(str()),
});
export type Saved = Static<typeof Saved>;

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

export const TableKind = tileCompilePlugin.thing("table", {
	// Version 2 added the lights, the draft and the tiles for them, version 3 the protocol in the place of the monitor's
	// log and more of a run's measures. What tables stored is migrated in `own.server.ts`.
	version: 3,
	make: { atLeast: editor },
	state: {
		/** The address asked, `""` when the default one is unusable. */
		address: str(),
		layout: Layout,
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
			obj({ changed: int(), unknown: arr(str()) }),
		),
		/** Begins again from the config as it is saved now, own changes kept but for those at `theirs`. */
		rebase: method(obj({ theirs: arr(str({ max: 300 }), { max: 5000 }) })),
		setLights: method(
			obj({
				input: opt(FolderPath),
				runsDir: opt(FolderPath),
				runName: opt(str({ max: 200 })),
				object: opt(str({ max: 200 })),
				framesMin: opt(int({ min: 1, max: 1_000_000 })),
			}),
		),
		addFilter: method(),
		setFilter: method(
			obj({ id: FilterId, name: opt(str({ max: 40 })), folder: opt(FolderPath), pattern: opt(str({ max: 200 })) }),
		),
		removeFilter: method(obj({ id: FilterId })),
		// The four below reach the machine itself. The server lets an Admin of the Pi through, nobody else.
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
		/** An address of the result picture for the caller's page. */
		pictureUrl: method(obj({ key: str({ min: 1, max: 64 }) }), str()),
		/** An event of the shown run's protocol as it was written, as JSON; `""` when it isn't there. */
		rawEvent: method(obj({ run: RunRef, event: str({ min: 1, max: 100 }) }), str()),
		/** An address of the run's HTML report, to be opened on its own. */
		reportUrl: method(obj({ key: str({ min: 1, max: 64 }) }), str()),
		/** Every frame's values of the shown run as they are now; `measures.framesKey` tells when there are others. */
		frames: method(undefined, FrameValues),
		/** Asks the backend again now. */
		askAgain: method(),
		move: method(obj({ tile: TileName, x: Position, y: Position })),
		fold: method(obj({ tile: TileName, folded: bool() })),
		tidy: method(),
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
				...(["address", "layout", "choice", "connection", "runs", "monitor", "measures", "comparison"] as const),
				...(["protocol", "endings", "rawEvent"] as const),
				...(["against", "frames", "reportUrl"] as const),
				...(["config", "draft", "lights", "scan", "catalog", "help"] as const),
				...(["pictureUrl", "askAgain"] as const),
			],
			atLeast: viewer,
		},
		arrange: {
			label: messages.message("tickArrange"),
			gives: [
				...(["read", "move", "fold", "tidy", "watchRun", "compare"] as const),
				...(["editParams", "clearDraft", "setSituation", "loadValues", "rebase"] as const),
				...(["setLights", "addFilter", "setFilter", "removeFilter"] as const),
				...(["browse", "scanLights", "review", "saveConfig"] as const),
			],
			atLeast: editor,
		},
		// No `atLeast`: an Admin's. The server asks for more in `setAddress`: only an owner of the Pi may choose what it calls.
		manage: { label: messages.message("tickManage"), for: "people", gives: ["read", "setAddress"] },
	},
});

export type TableId = IdOf<typeof TableKind>;
export const TableId = str<TableId>();

export const sameRun = (a: RunRef | null, b: RunRef | null) => a?.id === b?.id && a?.dir === b?.dir;
