// The backend's words as people read them, and times as their page writes them.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Monitor } from "./contract.ts";
import { secondsOf } from "./durations.ts";
import { messages } from "./messages.ts";

export const useWords = () => useMessages(messages).t;
export type Words = ReturnType<typeof useWords>;

/** How a run or a phase stands, for its colour. */
export type Tone = "good" | "going" | "bad" | "quiet";

export function toneOf(status: string): Tone {
	if (status === "completed" || status === "ok" || status === "done") return "good";
	if (status === "running") return "going";
	return ["failed", "error", "aborted"].includes(status) ? "bad" : "quiet";
}

export function statusWord(t: Words, status: string): string {
	switch (status) {
		case "completed":
		case "ok":
		case "done":
			return t("statusCompleted");
		case "running":
			return t("statusRunning");
		case "pending":
			return t("statusPending");
		case "failed":
		case "error":
			return t("statusFailed");
		case "aborted":
			return t("statusAborted");
		case "cancelled":
		case "stopped":
			return t("statusCancelled");
		case "skipped":
			return t("statusSkipped");
		case "unknown":
		case "":
			return t("statusUnknown");
		default:
			return status;
	}
}

/** How the shown run stands: how far it is while it runs, how long its phases took together once it is
 * done (the run itself takes a little longer: there is time between phases). */
export function runWord(t: Words, monitor: Monitor): string {
	const { status, phases, progress } = monitor;
	if (status === "running" && phases.length > 0) return t("statusRunningAt", t("percent", progress));
	const seconds = status === "completed" ? secondsOf(phases) : null;
	return seconds === null ? statusWord(t, status) : t("statusFinishedIn", t("duration", seconds));
}

/** Why the run is over without a result, in the runner's own words, `""` when nothing says so. */
export function failureOf({ state, status, reason, log }: Monitor): string {
	if (state !== "ended" || toneOf(status) !== "bad") return "";
	if (reason !== "") return reason;
	return (
		log.findLast(
			({ kind, status, text }) => text !== "" && (kind === "error" || (kind === "end" && toneOf(status) === "bad")),
		)?.text ?? ""
	);
}

export function candidateName(t: Words, name: string): string {
	switch (name) {
		case "drizzle_raw":
			return t("raw");
		case "drizzle_uniform":
			return t("uniform");
		case "drizzle_multiband":
			return t("multiband");
		default:
			return name;
	}
}

const written = (at: string, format: Intl.DateTimeFormatOptions): string => {
	const time = new Date(at);
	return Number.isNaN(time.getTime()) ? "–" : time.toLocaleString([], format);
};
export const dayTime = (at: string) => written(at, { dateStyle: "medium", timeStyle: "short" });
export const clock = (at: string) => written(at, { timeStyle: "medium" });
