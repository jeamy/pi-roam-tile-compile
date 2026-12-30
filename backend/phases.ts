// The order of a run's phases. The backend lists the ones it knows in the pipeline's order and any other at the end.

import type { Phase } from "../contract.ts";
import { fieldsAt, phaseOf } from "./parse.ts";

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
