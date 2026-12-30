// What the server's files share: the table's stored values and the feed's object.
import { arr, bytes, method, nul, obj, str, union } from "@earendil-works/pi-roam/v1";
import {
	Choice,
	Comparison,
	Connection,
	Layout,
	Measures,
	Monitor,
	Run,
	RunRef,
	TableId,
	TableKind,
} from "./contract.ts";
import { START_LAYOUT } from "./grid/geometry.ts";
import { tileCompilePlugin } from "./plugin.ts";

/** The address an owner set, `""` for the default. */
export const AddressValue = tileCompilePlugin.thingValue(TableKind, "address", {
	version: 1,
	schema: str(),
	empty: "",
});
export const LayoutValue = tileCompilePlugin.thingValue(TableKind, "layout", {
	version: 1,
	schema: Layout,
	empty: START_LAYOUT,
});
export const ChoiceValue = tileCompilePlugin.thingValue(TableKind, "choice", {
	version: 1,
	schema: Choice,
	empty: { watched: null, compared: [] },
});

/** What table `table` knows of its backend: one per table, for everyone who has it open. */
export const TableFeed = tileCompilePlugin.local("feed", {
	version: 1,
	params: { table: TableId },
	members: {
		connection: Connection,
		runs: arr(Run),
		monitor: union([Monitor, nul()]),
		measures: union([Measures, nul()]),
		comparison: Comparison,
		askAgain: method(),
		/** Refuses a run the backend didn't list. */
		listed: method(obj({ run: RunRef })),
		picture: method(obj({ key: str() }), union([bytes(), nul()])),
	},
});
