// What made the run shown anew, as its log tells it.
import { type Monitor, sameRun } from "../contract.ts";
import type { Protocol } from "../protocol.ts";
import type { RunControl } from "../run-control.ts";
import type { Rerun } from "./notes.tsx";

/** So far may the time a resume was asked for and that in the log lie apart. */
const APART_MS = 300_000;

/** The last resume of the run, and whether it was asked for at this table; undefined where none is known. */
export function rerunOf(
	monitor: Monitor | null,
	protocol: Protocol | null,
	asked: RunControl["resume"],
): Rerun | undefined {
	if (monitor === null || protocol === null || !sameRun(protocol.run, monitor.run)) return undefined;
	const last = protocol.steps.findLast(({ kind }) => kind === "resume");
	// Without a word of it, the run's last change tells at least when.
	if (last === undefined) return { at: monitor.run.modified, phase: "", isHere: false };
	const isNear = asked !== null && Math.abs(Date.parse(asked.at) - Date.parse(last.at)) < APART_MS;
	const isHere = isNear && asked.state === "started" && sameRun(asked.run, monitor.run);
	return { at: last.at, phase: last.phase, isHere };
}
