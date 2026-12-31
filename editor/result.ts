// Which result the shown run has: told by the last computation that ended well, not by a file's size or a phase's time.
// A resume that broke off may have left files of two computations: then nobody knows.
import type { Monitor } from "../contract.ts";
import { sameRun } from "../contract.ts";
import type { Protocol, Step } from "../protocol.ts";
import { isComputed } from "./model.ts";

const UNCLEAR = " unclear";
export const isUnclear = (source: string): boolean => source.endsWith(UNCLEAR);

const endsWell = ({ kind, phase, status }: Step): boolean =>
	status === "ok" && (kind === "end" || (kind === "phase" && phase === "HYPERMETRIC_STRETCH"));

/**
 * Names the result of the run shown: the same as long as no other one was computed. Undefined where there is none, while
 * the run is computed, or before its log is read.
 */
export function sourceOf(monitor: Monitor | null, protocol: Protocol | null): string | undefined {
	if (monitor === null || monitor.picture === null || isComputed(monitor)) return undefined;
	const { file } = monitor.picture;
	if (protocol === null || !sameRun(protocol.run, monitor.run)) {
		// Without its log there is only the file to go by.
		return monitor.unread === "none" ? undefined : file;
	}
	const { steps } = protocol;
	const resumed = steps.findLastIndex(({ kind }) => kind === "resume");
	const last = steps.findLastIndex(endsWell);
	const made = last < 0 ? file : `${file} ${steps[last]!.end || steps[last]!.at}`;
	return resumed > last ? `${made}${UNCLEAR}` : made;
}
