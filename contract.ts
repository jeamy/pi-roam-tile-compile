// The table: a free canvas of tiles over one tile_compile backend. This version only reads from the backend; what
// people change is the table's own: where tiles are, which run it shows, which runs it compares.
import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { tileCompilePlugin } from "./plugin.ts";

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

export const TileName = oneOf("monitor", "runs", "statistics");
export type TileName = Static<typeof TileName>;

const Position = int({ min: -20_000, max: 20_000 });
/** Where a tile is, in the canvas's pixels, and whether only its head shows. */
export const Place = obj({ x: Position, y: Position, folded: bool() });
export type Place = Static<typeof Place>;
export const Layout = obj({ monitor: Place, runs: Place, statistics: Place });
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

/** A line of the run's log. `text`: the runner's own words, `""` when the kind says it all. */
export const LogLine = obj({
	at: str(),
	kind: oneOf("start", "progress", "end", "warning", "error", "runStart", "runEnd", "other"),
	phase: str(),
	status: str(),
	text: str(),
});
export type LogLine = Static<typeof LogLine>;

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
	log: arr(LogLine),
	/** Why the log or the results could not be read, after some tries; `none` while all is well or still tried. */
	unread: Problem,
	/** The result picture: `key` changes with the file. */
	picture: union([obj({ key: str(), file: str() }), nul()]),
});
export type Monitor = Static<typeof Monitor>;

/** A course over the frames: at most 130 medians of neighbouring frames, null where none was measured. */
export const Series = obj({ frames: int(), points: arr(MaybeNumber) });
export type Series = Static<typeof Series>;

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
	starWidth: MaybeNumber,
	framesUsed: MaybeNumber,
	framesTotal: MaybeNumber,
	selected: MaybeText,
	reason: MaybeText,
	device: MaybeText,
	pccResidual: MaybeNumber,
	pccStars: MaybeNumber,
	candidates: arr(Candidate),
	fwhm: union([Series, nul()]),
	weight: union([Series, nul()]),
	correlation: union([Series, nul()]),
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

export const Address = str({ max: 300 });

export const TableKind = tileCompilePlugin.thing("table", {
	version: 1,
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
	},
	methods: {
		/** An address of the result picture for the caller's page. */
		pictureUrl: method(obj({ key: str({ min: 1, max: 64 }) }), str()),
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
				...(["pictureUrl", "askAgain"] as const),
			],
			atLeast: viewer,
		},
		arrange: {
			label: messages.message("tickArrange"),
			gives: ["read", "move", "fold", "tidy", "watchRun", "compare"],
			atLeast: editor,
		},
		// No `atLeast`: an Admin's. The server asks for more in `setAddress`: only an owner of the Pi may choose what it calls.
		manage: { label: messages.message("tickManage"), for: "people", gives: ["read", "setAddress"] },
	},
});

export type TableId = IdOf<typeof TableKind>;
export const TableId = str<TableId>();

export const sameRun = (a: RunRef | null, b: RunRef | null) => a?.id === b?.id && a?.dir === b?.dir;
