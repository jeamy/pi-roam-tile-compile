// What the server's files share: the table's stored values and the feed's object.

import { Param } from "./config/catalog.ts";
import { NO_FLAT } from "./config/flats.ts";
import {
	Against,
	Choice,
	Comparison,
	Config,
	Connection,
	Draft,
	Edit,
	FrameValues,
	HelpText,
	Layout,
	Lights,
	Listing,
	Measures,
	Monitor,
	Origin,
	Review,
	Run,
	RunRef,
	Saved,
	Scan,
	TableId,
	TableKind,
	Templated,
	TouchLayouts,
} from "./contract.ts";
import { layoutOf, START_LAYOUT } from "./grid/geometry.ts";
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
import { tileCompilePlugin } from "./plugin.ts";
import { Ending, Protocol } from "./protocol.ts";
import {
	EntryName,
	NO_CONTROL,
	Plan,
	Released,
	RunControl,
	Started,
	StopLook,
	Stopped,
	Unclear,
} from "./run-control.ts";
import { arr, bool, bytes, int, map, method, nul, obj, oneOf, opt, type Static, str, union } from "./shell/objects.ts";

const WANTED = { run: RunRef, paths: union([arr(str()), nul()]), from: union([EntryName, nul()]), text: opt(str()) };

/** The address an owner set, `""` for the default. */
export const AddressValue = tileCompilePlugin.thingValue(TableKind, "address", {
	version: 1,
	schema: str(),
	empty: "",
});
/**
 * Version 1 (0.1.0) had the tiles monitor, runs and statistics; version 2 (0.2.0) had all but the protocol,
 * version 3 all but the live editor, the tools and the AI.
 */
export const LayoutValue = tileCompilePlugin.thingValue(TableKind, "layout", {
	version: 4,
	schema: Layout,
	empty: START_LAYOUT,
	migrate: (old, from) => layoutOf(old, from),
});
/**
 * The arrangements of tablets and phones, apart from the desktop's: a table made before them has none, and its own stays
 * as it is.
 */
export const TouchLayoutsValue = tileCompilePlugin.thingValue(TableKind, "touch-layouts", {
	version: 1,
	schema: TouchLayouts,
	empty: { tablet: null, phone: null, sideways: null },
});
export const ChoiceValue = tileCompilePlugin.thingValue(TableKind, "choice", {
	version: 1,
	schema: Choice,
	empty: { watched: null, compared: [] },
});

const Hash = str({ max: 100 });
/** The config draft with the text it was begun from: what tells later what someone else changed. */
const KeptDraft = obj({
	rev: int(),
	basis: union([obj({ source: str(), sha: Hash, yaml: str() }), nul()]),
	edits: map(Edit),
	situations: arr(str()),
	/** The last save sent: the hash of its text and the changes in it. Null once it is known how it went. */
	sent: union([obj({ sha: Hash, edits: map(Edit) }), nul()]),
});
export type KeptDraft = Static<typeof KeptDraft>;
export const DraftValue = tileCompilePlugin.thingValue(TableKind, "draft", {
	version: 3,
	schema: KeptDraft,
	empty: { rev: 0, basis: null, edits: {}, situations: [], sent: null },
	// Version 1 had no `sent`, version 2 no values that came from the AI.
	migrate: (old, from) => (from >= 2 ? (old as KeptDraft) : { ...(old as Omit<KeptDraft, "sent">), sent: null }),
});
export const LightsValue = tileCompilePlugin.thingValue(TableKind, "lights", {
	version: 3,
	schema: Lights,
	empty: { input: "", runsDir: "", runName: "", object: "", framesMin: 30, filters: [] },
	// Version 1 had no flats of a filter's own, version 2 no rows switched off and none for other lights.
	migrate: (old, from) => {
		const lights = old as Lights;
		if (from >= 2) return lights;
		return { ...lights, filters: lights.filters.map((filter) => ({ ...filter, flat: NO_FLAT })) };
	},
});
export const NO_SCAN: Scan = { state: "none", folders: [], startedAt: "", message: "", result: null };
/** The table's last scan with its job at the backend, `""` without one. */
export const ScanValue = tileCompilePlugin.thingValue(TableKind, "scan", {
	version: 2,
	schema: obj({ job: str(), scan: Scan }),
	empty: { job: "", scan: NO_SCAN },
	// Version 1 didn't list the files looked at.
	migrate: (old) => old as { job: string; scan: Scan },
});

/** The table's last resume and its last stop, written down before they are sent. */
export const ControlValue = tileCompilePlugin.thingValue(TableKind, "control", {
	version: 2,
	schema: RunControl,
	empty: NO_CONTROL,
	// Version 1 didn't note where a resume or a stop was sent.
	migrate: (old) => {
		const { resume, stop } = old as RunControl;
		return { resume: resume && { ...resume, address: "" }, stop: stop && { ...stop, address: "" } };
	},
});

/** The program values an owner let be sent from this table, by key (`programs.ts`). */
export const ProgramsValue = tileCompilePlugin.thingValue(TableKind, "programs", {
	version: 1,
	schema: map(str()),
	empty: {},
});

/** Resumes and stops of the run table `table` shows: one per table, for everyone at it. */
export const TableControl = tileCompilePlugin.local("runs-control", {
	version: 1,
	params: { table: TableId },
	members: {
		control: RunControl,
		plan: method(obj(WANTED), Plan),
		/** `caller`: the name its right is asked for again by (`admin.ts`). */
		start: method(obj({ ...WANTED, token: str(), besideRun: bool(), card: opt(str()), caller: str() }), Started),
		versions: method(obj({ run: RunRef }), arr(obj({ id: str(), at: str(), source: str() }))),
		config: method(obj({ run: RunRef, version: union([str(), nul()]) }), str()),
		cardConfig: method(obj({ card: str(), run: union([RunRef, nul()]) }), str()),
		lookStop: method(obj({ run: RunRef }), StopLook),
		stop: method(obj({ run: RunRef, job: str(), card: opt(str()), caller: str() }), Stopped),
		lookUnclear: method(obj({ run: RunRef }), Unclear),
		free: method(obj({ run: RunRef, token: str(), gone: bool(), caller: str() }), Released),
	},
});

/** The table's last start, report and deletion, written down before they are sent. */
export const LaunchValue = tileCompilePlugin.thingValue(TableKind, "launches", {
	version: 1,
	/** By the backend, as `backendOf` names it: what went to one is no other's. */
	schema: map(Launches),
	empty: {},
});

/**
 * New runs, reports, deletions and allowed folders of table `table`: one per table, for everyone at it. `caller`: the
 * name its right is asked for again by (`admin.ts`).
 */
export const TableLaunch = tileCompilePlugin.local("runs-launch", {
	version: 1,
	params: { table: TableId },
	members: {
		launches: Launches,
		plan: method(obj({ config: ConfigChoice, filter: str(), text: opt(str()) }), StartPlan),
		start: method(
			obj({
				...{ config: ConfigChoice, filter: str(), text: opt(str()), token: str(), besideRun: bool() },
				...{ card: opt(str()), caller: str() },
			}),
			Started,
		),
		stopQueue: method(obj({ job: str(), caller: str() }), QueueStopped),
		report: method(obj({ run: RunRef, caller: str() }), Reported),
		lookDelete: method(obj({ run: RunRef }), DeleteLook),
		remove: method(obj({ run: RunRef, typed: str(), token: str(), incomplete: str(), caller: str() }), Deleted),
		lookGrant: method(obj({ path: str() }), GrantLook),
		grant: method(obj({ path: str(), target: str(), caller: str() }), Granted),
	},
});

/** The config, the lights and the draft of table `table`, over its backend: one per table, for everyone at it. */
export const TableDesk = tileCompilePlugin.local("desk", {
	version: 1,
	params: { table: TableId },
	members: {
		config: Config,
		draft: Draft,
		scan: Scan,
		askAgain: method(),
		catalog: method(undefined, obj({ stamp: str(), params: arr(Param) })),
		help: method(obj({ language: oneOf("de", "en") }), map(HelpText)),
		editParams: method(
			obj({ changes: arr(obj({ path: str(), typed: union([str(), nul()]) })), from: Origin, owner: bool() }),
		),
		saveTemplate: method(obj({ name: str(), replace: bool() }), Templated),
		versions: method(undefined, arr(obj({ id: str(), at: str(), source: str() }))),
		restore: method(
			obj({ version: union([str(), nul()]), owner: bool() }),
			obj({ changed: int(), unknown: arr(str()), programs: arr(str()) }),
		),
		/** Lets `value` of a program key be sent; the caller was found to be an owner. */
		confirmProgram: method(obj({ path: str(), value: str() })),
		clearDraft: method(),
		setSituation: method(obj({ situation: str(), on: bool() })),
		loadValues: method(
			obj({ preset: union([str(), nul()]), owner: bool() }),
			obj({ changed: int(), unknown: arr(str()), programs: arr(str()) }),
		),
		rebase: method(obj({ theirs: arr(str()) })),
		browse: method(obj({ path: union([str(), nul()]), files: bool() }), Listing),
		scanLights: method(obj({ folders: arr(str()), besideRun: bool() })),
		review: method(undefined, Review),
		saveConfig: method(obj({ rev: int() }), Saved),
	},
});

/** What table `table` knows of its backend: one per table, for everyone who has it open. */
export const TableFeed = tileCompilePlugin.local("feed", {
	version: 2,
	params: { table: TableId },
	members: {
		connection: Connection,
		runs: arr(Run),
		monitor: union([Monitor, nul()]),
		measures: union([Measures, nul()]),
		comparison: Comparison,
		protocol: union([Protocol, nul()]),
		endings: arr(Ending),
		rawEvent: method(obj({ run: RunRef, event: str() }), str()),
		against: Against,
		frames: method(undefined, FrameValues),
		askAgain: method(),
		/** Refuses a run the backend didn't list. */
		listed: method(obj({ run: RunRef })),
		/** The bytes of the picture or the report with `key`, null when another one is shown by now. */
		file: method(obj({ of: oneOf("picture", "report"), key: str() }), union([bytes(), nul()])),
		/** A listed run's files; see `run-files.ts` for these four. */
		runFiles: method(obj({ run: RunRef }), arr(obj({ path: str(), size: int() }))),
		runFileAt: method(obj({ run: RunRef, path: str() }), union([obj({ address: str(), size: int() }), nul()])),
		runLog: method(obj({ run: RunRef }), union([str(), nul()])),
		openFolder: method(obj({ run: RunRef }), bool()),
	},
});
