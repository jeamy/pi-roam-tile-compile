// The next thing that makes sense at the table, and how each tile stands: for the overview of a phone. No page and no
// server here. It only says where to go; whatever changes something is pressed there.
import type { Connection, Monitor, Scan, TileName } from "../contract.ts";
import type { Ending } from "../protocol.ts";
import type { Shown } from "../table-route.ts";

export type Dot = "good" | "going" | "warn" | "bad" | "quiet";

export type Situation = {
	readonly connection: Connection["state"];
	/** Whether the config and the runs are there: before that everything would look undone. */
	readonly isRead: boolean;
	/** What the reader may do: nothing, change the table, or also scan and start. */
	readonly may: "read" | "edit" | "start";
	readonly input: string;
	readonly scan: Scan["state"];
	/** When the scan of the folders chosen now was made, `""` without one. */
	readonly foundAt: string;
	/** Open changes of the config. */
	readonly edits: number;
	/** A start or a resume was sent and nobody knows yet what became of it. */
	readonly isSent: boolean;
	/** The run the table shows, its status as its ending proves it. */
	readonly monitor: Monitor | null;
	readonly ending: Ending["kind"] | null;
};

export type Next = {
	readonly code:
		| ("live" | "sent" | "changes" | "noInput" | "scanning" | "noScan" | "ready")
		| ("stopped" | "failed" | "done");
	readonly to: Shown;
};

const timeOf = (at: string) => Date.parse(at) || 0;

/** Undefined while nothing can be said, or a reader has nothing to look at. */
export function nextOf(now: Situation): Next | undefined {
	const { monitor, may, foundAt, edits } = now;
	if (now.connection !== "online" || !now.isRead) return undefined;
	if (monitor?.state === "live") return { code: "live", to: "monitor" };
	if (now.isSent) return { code: "sent", to: "monitor" };
	if (may !== "read" && edits > 0) return { code: "changes", to: "parameters" };
	const ended = monitor?.state === "ended" ? endedAs(monitor, now.ending) : undefined;
	// A scan that came after the run is for the next one.
	const isNew = foundAt !== "" && (monitor === null || timeOf(foundAt) > timeOf(monitor.run.modified));
	if (may === "start" && isNew) return { code: "ready", to: "start" };
	if (may !== "read" && now.scan === "running") return { code: "scanning", to: "lights" };
	if (ended !== undefined) return ended;
	if (may === "read" || monitor !== null) return undefined;
	if (now.input === "") return { code: "noInput", to: "lights" };
	return foundAt === "" ? { code: "noScan", to: "lights" } : undefined;
}

function endedAs({ status }: Monitor, ending: Situation["ending"]): Next | undefined {
	if (status === "completed") return { code: "done", to: "statistics" };
	if (ending === "stopped" || ["cancelled", "stopped"].includes(status)) return { code: "stopped", to: "monitor" };
	return ending !== null || ["failed", "error", "aborted"].includes(status)
		? { code: "failed", to: "monitor" }
		: undefined;
}

export type Standing = {
	readonly input: string;
	readonly scan: Scan["state"];
	readonly foundAt: string;
	/** The calibrations that are on, and those of them without a source. */
	readonly calibrations: number;
	readonly sourceless: number;
	readonly edits: number;
	/** How the shown run stands (`toneOf` of its status), undefined without one. */
	readonly run: Dot | undefined;
	readonly errors: number;
	readonly warnings: number;
	readonly hasLog: boolean;
	readonly hasMeasures: boolean;
	readonly hasRuns: boolean;
	readonly isRunning: boolean;
	readonly editor: Dot;
	readonly isToolGoing: boolean;
	readonly isAnswering: boolean;
};

/** One point of colour for each tile. */
export function dotsOf(now: Standing): Readonly<Record<TileName, Dot>> {
	const lights: Dot =
		now.scan === "running" ? "going" : now.foundAt !== "" ? "good" : now.input === "" ? "quiet" : "warn";
	return {
		lights,
		calibration: now.sourceless > 0 ? "warn" : now.calibrations > 0 ? "good" : "quiet",
		parameters: now.edits > 0 ? "warn" : "good",
		monitor: now.run ?? "quiet",
		protocol: !now.hasLog ? "quiet" : now.errors > 0 ? "bad" : now.warnings > 0 ? "warn" : "good",
		statistics: now.hasMeasures ? "good" : "quiet",
		runs: now.isRunning ? "going" : now.hasRuns ? "good" : "quiet",
		editor: now.editor,
		tools: now.isToolGoing ? "going" : "quiet",
		ai: now.isAnswering ? "going" : "quiet",
	};
}
