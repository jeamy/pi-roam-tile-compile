// What the server's files share: the table's stored values and the feed's object.
import {
	arr,
	bool,
	bytes,
	int,
	map,
	method,
	nul,
	obj,
	oneOf,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Param } from "./config/catalog.ts";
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
} from "./contract.ts";
import { layoutOf, START_LAYOUT } from "./grid/geometry.ts";
import { tileCompilePlugin } from "./plugin.ts";
import { Ending, Protocol } from "./protocol.ts";

/** The address an owner set, `""` for the default. */
export const AddressValue = tileCompilePlugin.thingValue(TableKind, "address", {
	version: 1,
	schema: str(),
	empty: "",
});
/** Version 1 (0.1.0) had the tiles monitor, runs and statistics; version 2 (0.2.0) had all but the protocol. */
export const LayoutValue = tileCompilePlugin.thingValue(TableKind, "layout", {
	version: 3,
	schema: Layout,
	empty: START_LAYOUT,
	migrate: (old, from) => layoutOf(old, from),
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
	version: 2,
	schema: KeptDraft,
	empty: { rev: 0, basis: null, edits: {}, situations: [], sent: null },
	// Version 1 had no `sent`.
	migrate: (old) => ({ ...(old as Omit<KeptDraft, "sent">), sent: null }),
});
export const LightsValue = tileCompilePlugin.thingValue(TableKind, "lights", {
	version: 1,
	schema: Lights,
	empty: { input: "", runsDir: "", runName: "", object: "", framesMin: 30, filters: [] },
});
export const NO_SCAN: Scan = { state: "none", folders: [], startedAt: "", message: "", result: null };
/** The table's last scan with its job at the backend, `""` without one. */
export const ScanValue = tileCompilePlugin.thingValue(TableKind, "scan", {
	version: 1,
	schema: obj({ job: str(), scan: Scan }),
	empty: { job: "", scan: NO_SCAN },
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
		editParams: method(obj({ changes: arr(obj({ path: str(), typed: union([str(), nul()]) })), from: Origin })),
		clearDraft: method(),
		setSituation: method(obj({ situation: str(), on: bool() })),
		loadValues: method(obj({ preset: union([str(), nul()]) }), obj({ changed: int(), unknown: arr(str()) })),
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
	},
});
