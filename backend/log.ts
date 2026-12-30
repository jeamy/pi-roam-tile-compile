// The run's event log as the table shows it: a line per event, progress as one line per phase, and what only the log
// tells of the colour calibration.

import type { LogLine } from "../contract.ts";
import { type Fields, fieldsAt, numberOf, phaseOf, textOf } from "./parse.ts";

/** The lines shown: the last ones. */
const SHOWN = 150;

const KINDS: Readonly<Record<string, LogLine["kind"]>> = {
	phase_start: "start",
	phase_progress: "progress",
	phase_end: "end",
	warning: "warning",
	error: "error",
	run_start: "runStart",
	run_end: "runEnd",
};

export function logLines(events: readonly unknown[]): LogLine[] {
	const lines: LogLine[] = [];
	for (const item of events) {
		const event = fieldsAt(item);
		const type = textOf(event.type, 40);
		if (type === "") continue;
		const line = lineOf(event, type);
		const last = lines.at(-1);
		// A phase tells its progress many times a second: only where it got to is worth a line.
		if (line.kind === "progress" && last?.kind === "progress" && last.phase === line.phase) lines.pop();
		lines.push(line);
	}
	return lines.slice(-SHOWN);
}

function lineOf(event: Fields, type: string): LogLine {
	const kind = KINDS[type] ?? "other";
	const words = [event.message, event.error, event.substep, event.reason]
		.map((said) => textOf(said, 600))
		.find(Boolean);
	return {
		at: textOf(event.ts, 40),
		kind,
		phase: phaseOf(event),
		status: textOf(event.status, 60),
		text: words ?? (kind === "other" ? type : ""),
	};
}

type Pcc = { readonly residual: number | null; readonly stars: number | null; readonly matched: number | null };

/** The colour calibration's remaining error, the stars it used and found, from the last PCC if that ended well. */
export function pccOf(events: readonly unknown[]): Pcc {
	const ended = events
		.map((item) => fieldsAt(item))
		.findLast((event) => event.type === "phase_end" && phaseOf(event) === "PCC");
	if (ended?.status !== "ok") return { residual: null, stars: null, matched: null };
	return {
		residual: numberOf(ended.residual_rms),
		stars: numberOf(ended.stars_used),
		matched: numberOf(ended.stars_matched),
	};
}
