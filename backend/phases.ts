// The order of a run's phases. The backend lists the ones it knows in the pipeline's order and any other at the end.

import { isEntry, rerunFrom } from "../config/resume.ts";
import type { Phase } from "../contract.ts";
import type { Item } from "./event-log.ts";
import { fieldsAt, numberOf, phaseOf, textOf } from "./parse.ts";

/** The pipeline's phases in its order. The backend's list decides which are shown; this only says which it knows. */
export const KNOWN_PHASES: readonly string[] = [
	...["SCAN_INPUT", "CHANNEL_SPLIT", "NORMALIZATION", "REGISTRATION", "NORMALIZED_CACHE", "SAMPLING_GEOMETRY"],
	...["COMMON_OVERLAP", "SOURCE_QUALITY_MAPS", "GLOBAL_QUALITY", "FORWARD_DRIZZLE", "MULTIBAND", "ASTROMETRY"],
	...["BGE", "PCC", "HYPERMETRIC_STRETCH"],
];

/** `phases` of a run that is over: one still running broke off with it. */
export const brokenOff = (phases: readonly Phase[]): Phase[] =>
	phases.map((phase) => (phase.status === "running" ? { ...phase, status: "aborted" } : phase));

/**
 * `phases` with each one the pipeline's list doesn't have moved behind the phase that started before it, as far as
 * `events` (the run's last ones) tell; without a word about it, it stays at the end.
 */
export function orderPhases(phases: readonly Phase[], events: readonly unknown[]): Phase[] {
	const known = new Set(KNOWN_PHASES);
	const starts = events.flatMap((item) => {
		const event = fieldsAt(item);
		return event.type === "phase_start" ? [phaseOf(event)] : [];
	});
	const ordered = phases.filter(({ name }) => known.has(name));
	for (const phase of phases.filter(({ name }) => !known.has(name))) {
		const start = starts.lastIndexOf(phase.name);
		const before = start > 0 ? ordered.findIndex(({ name }) => name === starts[start - 1]) : -1;
		if (before === -1) ordered.push(phase);
		else ordered.splice(before + 1, 0, phase);
	}
	return ordered;
}

const timeOf = ({ event }: Item): number => Date.parse(textOf(event.ts, 40)) || 0;
/** An entry behind ASTROMETRY notes it as skipped, as its solution is there: the phase is as it was. */
const isKept = ({ type, event }: Item): boolean =>
	type === "phase_end" && event.status === "skipped" && event.reason === "existing_wcs";

/** How `phase` ended in `items`, by its last end that isn't only noted, with the time it took. */
function endOf(phase: string, items: readonly Item[]): Phase | undefined {
	const at = items.findLastIndex((item) => item.type === "phase_end" && item.phase === phase && !isKept(item));
	if (at === -1) return undefined;
	const start = items.slice(0, at).findLast((item) => item.type === "phase_start" && item.phase === phase);
	const took = start === undefined ? -1 : timeOf(items[at]!) - timeOf(start);
	const status = textOf(items[at]!.event.status, 40).toLowerCase();
	return { name: phase, status, progress: 1, seconds: took >= 0 ? took / 1000 : null };
}

/**
 * `phases` as the log has them after a resume. The backend shows the phase a run was resumed from as running and those
 * behind it as waiting for as long as the resume goes on, and a phase whose result was kept as skipped. `resumed`: the
 * resume that goes on now, undefined when none does.
 */
export function afterResume(
	phases: readonly Phase[],
	items: readonly Item[],
	resumed: { readonly at: string; readonly from: string } | undefined,
): Phase[] {
	const kept = phases.map((phase) => {
		const last = items.findLast((item) => item.type === "phase_end" && item.phase === phase.name);
		return last !== undefined && isKept(last) && phase.status === "skipped"
			? (endOf(phase.name, items) ?? phase)
			: phase;
	});
	if (resumed === undefined || !isEntry(resumed.from)) return kept;
	// The backend notes a resume just after it began it.
	const since = (Date.parse(resumed.at) || 0) - 2000;
	const own = items.filter((item) => timeOf(item) >= since && item.type.startsWith("phase_"));
	const rerun = new Set(rerunFrom(resumed.from));
	return kept.map((phase) => {
		if (!rerun.has(phase.name)) return phase;
		const last = own.findLast((item) => item.phase === phase.name);
		const waiting = { ...phase, progress: 0, seconds: null };
		if (last === undefined) {
			return { ...waiting, status: own.length === 0 && phase.name === resumed.from ? "running" : "pending" };
		}
		if (last.type === "phase_end") return endOf(phase.name, own) ?? phase;
		const progress = numberOf(last.event.progress) ?? 0;
		return { ...waiting, status: "running", progress: Math.min(1, Math.max(0, progress)) };
	});
}

/** How far a run is: its phases done, and the share of the one that runs. As the backend counts it. */
export function progressOf(phases: readonly Phase[]): number {
	if (phases.length === 0) return 0;
	const done = phases.map(({ status, progress }) =>
		status === "ok" || status === "skipped" ? 1 : status === "running" ? progress : 0,
	);
	return done.reduce((sum: number, one) => sum + one, 0) / phases.length;
}
