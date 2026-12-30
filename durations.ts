import type { Phase } from "./contract.ts";

/** What the phases that ran took together; null while one of them has no duration: a sum without it would be wrong. */
export function secondsOf(phases: readonly Phase[]): number | null {
	const ran = phases.filter(({ status }) => status !== "skipped" && status !== "pending");
	if (ran.length === 0 || ran.some(({ seconds }) => seconds === null)) return null;
	return ran.reduce((sum, { seconds }) => sum + seconds!, 0);
}

/** What of a run that is over its phases tell: those of the begun ones with a duration, added up. Null without any. */
export function partOf(phases: readonly Phase[]): { seconds: number; timed: number; begun: number } | null {
	const begun = phases.filter(({ status }) => status !== "skipped" && status !== "pending");
	const timed = begun.flatMap(({ seconds }) => (seconds === null ? [] : [seconds]));
	if (timed.length === 0) return null;
	return { seconds: timed.reduce((sum, one) => sum + one, 0), timed: timed.length, begun: begun.length };
}
