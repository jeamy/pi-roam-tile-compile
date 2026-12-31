// How a run ended that has no result, in one line for the tiles and the list, and in full for the log.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { knownIn } from "../known-messages.ts";
import type { Ending } from "../protocol.ts";
import { protocolMessages } from "../protocol-messages.ts";
import { clock, dayTime, useWords, type Words } from "../words.ts";
import { Facts } from "./parts.tsx";
import styles from "./protocol.module.css";

export const useProtocolWords = () => useMessages(protocolMessages).t;
export type ProtocolWords = ReturnType<typeof useProtocolWords>;

const kindOf = (p: ProtocolWords, { kind, resumed }: Ending): string =>
	resumed ? p("resumed", p("ending", kind)) : p("ending", kind);

/** Why, in the source's own words and with the source. `""` when nothing says so. */
function reasonOf(p: ProtocolWords, { reason, source, kind, stopAt }: Ending): string {
	if (reason !== "") {
		const known = knownIn(reason);
		return `${known === undefined ? reason : p("knownBrief", known)} (${p("source", source)})`;
	}
	if (kind !== "stopped") return "";
	if (stopAt !== "") return p("stopRequest");
	return p(source === "job" ? "jobCancelled" : "statusCancelled");
}

/** Why there is no exit code, `""` when the job was read. */
const noCodeOf = (p: ProtocolWords, { silent }: Ending): string =>
	silent.includes("jobNone") ? p("noCode", true) : silent.includes("jobUnread") ? p("noCode", false) : "";

/** Kind, time, phase with its progress, reason with its source, exit code. */
export function endingLine(p: ProtocolWords, t: Words, ending: Ending): string {
	const { at, atLast, phase, between, progress, reason, stopAt, exitCode, last, silent } = ending;
	const why = reasonOf(p, ending);
	const parts = [
		kindOf(p, ending),
		at === "" ? "" : atLast ? p("lastEntry", clock(at)) : clock(at),
		phase === "" ? "" : p(between ? "afterPhase" : "phase", phase),
		phase === "" || between || progress === null ? "" : t("percent", progress),
		why === "" ? p("noReason") : why,
		reason !== "" && stopAt !== "" ? p("stopRequestAt", clock(stopAt)) : "",
		exitCode !== null
			? p("exitCode", exitCode)
			: ending.kind === "stopped" && noCodeOf(p, ending) !== ""
				? p("exitCodeNone", noCodeOf(p, ending))
				: "",
	];
	if (why === "") {
		parts.push(last === null ? "" : p("lastEvent", `${last.type} ${last.phase}`.trim()));
		if (silent.length > 0) parts.push(p("silent", silent));
	}
	return parts.filter(Boolean).join(", ");
}

/**
 * A run's status word with what its ending proves: the backend calls a run broken off that it finds no process of, also
 * one that was stopped and one that runs where it doesn't look.
 */
export function statusWith(status: string, ending: Ending | null | undefined): string {
	// The backend goes on calling a run completed whose resume came to nothing.
	if (ending?.resumed && status === "completed") {
		if (ending.kind === "stopped") return "cancelled";
		return ending.kind === "failed" || ending.kind === "vanished" ? "failed" : "unknown";
	}
	if (ending?.kind === "stopped" && status === "aborted") return "cancelled";
	return ending?.kind === "unseen" || (ending?.kind === "unknown" && !ending.resumed) ? "unknown" : status;
}

export function EndingNote({ ending }: { readonly ending: Ending }) {
	const [p, t] = [useProtocolWords(), useWords()];
	return (
		<span className={styles.ending} data-ending={ending.kind}>
			{endingLine(p, t, ending)}
		</span>
	);
}

const STDERR = { whole: "stderr", end: "stderrEnd", head: "stderrHead", start: "stderrStart" } as const;

/** Kind and time alone, for a line of a fixed height; what shows it has the rest at hand. */
export function EndingBrief({ ending }: { readonly ending: Ending }) {
	const p = useProtocolWords();
	const { kind, at } = ending;
	return (
		<span className={styles.ending} data-ending={kind}>
			{[p("endingBrief", kind), at === "" ? "" : dayTime(at)].filter(Boolean).join(", ")}
		</span>
	);
}

/** Everything known of the ending, each with its name, and the end of what the process wrote as its errors. */
export function EndingFacts({ ending }: { readonly ending: Ending }) {
	const [p, t] = [useProtocolWords(), useWords()];
	const { at, atLast, phase, between, progress, reason, source, stopAt, exitCode, stderr, stderrPart, last, silent } =
		ending;
	const known = reasonOf(p, ending) !== "";
	const said = knownIn(reason);
	const noCode = noCodeOf(p, ending);
	const rows: (readonly [string, string])[] = [
		[p("factKind"), kindOf(p, ending)],
		[p(atLast ? "factLastEntry" : "factTime"), fullTime(at)],
		[p("factPhase"), phase === "" ? "–" : between ? p("afterPhase", phase) : phase],
		...(progress === null || between ? [] : [[p("factProgress"), t("percent", progress)] as const]),
		[p("factReason"), said === undefined ? reason || reasonOf(p, ending) || p("noReason") : p("known", said)],
		...(said === undefined ? [] : [[p("factOriginal"), reason] as const]),
		...(known ? [[p("factSource"), p("source", source)] as const] : []),
		...(stopAt === "" ? [] : [[p("factStop"), fullTime(stopAt)] as const]),
		...(exitCode !== null
			? [[p("factExit"), p("code", exitCode)] as const]
			: known && noCode !== ""
				? [[p("factExit"), noCode] as const]
				: []),
		...(last === null || atLast
			? []
			: [[p("factLastEntry"), [last.type, last.phase, fullTime(last.at)].filter(Boolean).join(", ")] as const]),
		...(known || silent.length === 0 ? [] : [[p("factSilent"), p("silentList", silent)] as const]),
	];
	return (
		<section className={styles.facts} data-ending={ending.kind} data-ending-facts="">
			<Facts rows={rows} />
			{stderr !== "" && (
				<figure className={styles.stderr}>
					<figcaption>{p(STDERR[stderrPart])}</figcaption>
					<pre data-stderr="">{stderr}</pre>
				</figure>
			)}
		</section>
	);
}

function fullTime(at: string): string {
	const time = new Date(at);
	return Number.isNaN(time.getTime()) ? "–" : time.toLocaleString([], { dateStyle: "medium", timeStyle: "medium" });
}
