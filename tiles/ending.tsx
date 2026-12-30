// How a run ended that has no result, in one line for the tiles and the list, and in full for the log.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Ending } from "../protocol.ts";
import { protocolMessages } from "../protocol-messages.ts";
import { clock, useWords, type Words } from "../words.ts";
import { Facts } from "./parts.tsx";
import styles from "./protocol.module.css";

export const useProtocolWords = () => useMessages(protocolMessages).t;
export type ProtocolWords = ReturnType<typeof useProtocolWords>;

const kindOf = (p: ProtocolWords, { kind, resumed }: Ending): string =>
	resumed ? p("resumed", p("ending", kind)) : p("ending", kind);

/** Why, in the source's own words and with the source. `""` when nothing says so. */
function reasonOf(p: ProtocolWords, { reason, source, kind, stopAt }: Ending): string {
	if (reason !== "") return `${reason} (${p("source", source)})`;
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
		why,
		reason !== "" && stopAt !== "" ? p("stopRequestAt", clock(stopAt)) : "",
		exitCode !== null
			? p("exitCode", exitCode)
			: ending.kind === "stopped" && noCodeOf(p, ending) !== ""
				? p("exitCodeNone", noCodeOf(p, ending))
				: "",
	];
	// A signal's name is all there is to say of a process that was killed.
	if (why === "" && exitCode !== null) parts[parts.length - 1] += ` (${p("source", "job")})`;
	else if (why === "") {
		parts.push(p("noReason"), last === null ? "" : p("lastEvent", `${last.type} ${last.phase}`.trim()));
		if (silent.length > 0) parts.push(p("silent", silent));
	}
	return parts.filter(Boolean).join(", ");
}

/**
 * A run's status word with what its ending tells: of a stopped run without a job the backend knows only that it broke
 * off.
 */
export const statusWith = (status: string, ending: Ending | null | undefined): string =>
	status === "aborted" && ending?.kind === "stopped" ? "cancelled" : status;

export function EndingNote({ ending }: { readonly ending: Ending }) {
	const [p, t] = [useProtocolWords(), useWords()];
	return (
		<span className={styles.ending} data-ending={ending.kind}>
			{endingLine(p, t, ending)}
		</span>
	);
}

/** Everything known of the ending, each with its name, and the end of what the process wrote as its errors. */
export function EndingFacts({ ending }: { readonly ending: Ending }) {
	const [p, t] = [useProtocolWords(), useWords()];
	const { at, atLast, phase, between, progress, reason, source, stopAt, exitCode, stderr, stderrPart, last, silent } =
		ending;
	const known = reasonOf(p, ending) !== "" || exitCode !== null;
	const noCode = noCodeOf(p, ending);
	const rows: (readonly [string, string])[] = [
		[p("factKind"), kindOf(p, ending)],
		[p(atLast ? "factLastEntry" : "factTime"), fullTime(at)],
		[p("factPhase"), phase === "" ? "–" : between ? p("afterPhase", phase) : phase],
		...(progress === null || between ? [] : [[p("factProgress"), t("percent", progress)] as const]),
		[p("factReason"), reason || reasonOf(p, ending) || (exitCode === null ? p("noReason") : p("exitCode", exitCode))],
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
					<figcaption>
						{p(stderrPart === "head" ? "stderrHead" : stderrPart === "end" ? "stderrEnd" : "stderr")}
					</figcaption>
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
