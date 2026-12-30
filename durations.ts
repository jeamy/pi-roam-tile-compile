import type { Phase } from "./contract.ts";

/** What the phases that ran took together; null while one of them has no duration: a sum without it would be wrong. */
export function secondsOf(phases: readonly Phase[]): number | null {
	const ran = phases.filter(({ status }) => status !== "skipped" && status !== "pending");
	if (ran.length === 0 || ran.some(({ seconds }) => seconds === null)) return null;
	return ran.reduce((sum, { seconds }) => sum + seconds!, 0);
}
