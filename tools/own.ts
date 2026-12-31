// What the server's files share of the tools: what a table keeps of them, and its object.
import { arr, bool, bytes, method, nul, obj, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { TableId, TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import { Released, Unclear } from "../run-control.ts";
import {
	Agreed,
	Look,
	NO_FORM,
	Order,
	OrderKind,
	StackParams,
	ToolCancelled,
	ToolForm,
	ToolJob,
	ToolPlan,
	ToolStarted,
	Tools,
	ValueChanges,
	ValuesOf,
} from "./model.ts";
import { isGoing } from "./orders.ts";

/** What is set for the tools, and the last job of each kind: written down before it is sent. */
const KeptTools = obj({ form: ToolForm, jobs: arr(ToolJob) });
export const ToolsValue = tileCompilePlugin.thingValue(TableKind, "tools", {
	version: 2,
	schema: KeptTools,
	empty: { form: NO_FORM, jobs: [] },
	// Version 1, which was never released, let an Editor set ASTAP's folder, and noted no job's address: nothing of it is
	// to be trusted. A job that goes on is found among the backend's own before another of its kind is sent.
	migrate: () => ({ form: NO_FORM, jobs: [] }),
});

/** The tools of table `table`: one per table, for everyone at it. */
export const TableTools = tileCompilePlugin.local("tools-of-table", {
	version: 1,
	params: { table: TableId },
	members: {
		tools: Tools,
		look: method(obj({ what: Look }), obj({ problem: str() })),
		/** `owner`: whether the caller is one of the Pi, who alone names a program. */
		setValues: method(obj({ of: ValuesOf, changes: ValueChanges, owner: bool() })),
		stackParams: method(undefined, StackParams),
		/** The key of the last raw stack's report, `""` without one, and the report with a key, null when it is gone. */
		reportKey: method(undefined, str()),
		report: method(obj({ key: str() }), union([bytes(), nul()])),
		plan: method(obj({ order: Order }), ToolPlan),
		/** `caller`: the name its right is asked for again by (`admin.ts`). */
		start: method(obj({ order: Order, token: str(), agreed: Agreed, caller: str() }), ToolStarted),
		/**
		 * What is known of an order of `kind` no answer came for; `stem`: what its files begin with; `address`: where it
		 * was sent, `""` for the table's backend.
		 */
		lookUnclear: method(obj({ kind: OrderKind, stem: str(), address: str() }), Unclear),
		free: method(
			obj({ kind: OrderKind, stem: str(), address: str(), token: str(), gone: bool(), caller: str() }),
			Released,
		),
		cancel: method(obj({ kind: OrderKind, job: str(), caller: str() }), ToolCancelled),
	},
});
/** What a table keeps when it asks another backend: what still goes on is followed where it was sent. */
export const elsewhere = ({ jobs }: Static<typeof KeptTools>): Static<typeof KeptTools> => ({
	form: NO_FORM,
	jobs: jobs.filter(isGoing),
});
