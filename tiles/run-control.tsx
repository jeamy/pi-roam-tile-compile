// What the monitor and the parameters offer of resuming and stopping: which phase a run can be entered at, how the last
// one sent went, and the stop. Only an Admin of the Pi is offered any of it; the server decides it again.
import { Button } from "@earendil-works/elanor-react";
import { createContext, useContext, useState } from "react";
import { useAiWords } from "../ai/state.tsx";
import { type Entry, isEntry } from "../config/resume.ts";
import { type Monitor, type RunRef, sameRun } from "../contract.ts";
import type { PreviewKind } from "../preview/model.ts";
import type { Ending } from "../protocol.ts";
import { resumeMessages } from "../resume-messages.ts";
import type { RunControl, StopLook, Stopped } from "../run-control.ts";
import { ConfirmSheet, ErrorLine, useAction, useMessages } from "../shell/page.ts";
import type { Arranger } from "../table-view.tsx";
import { clock } from "../words.ts";
import styles from "./resume.module.css";
import type { Picked } from "./selection.ts";

export const useResumeWords = () => useMessages(resumeMessages).t;

/** Where the large view begins: at a phase without changes, with all of the draft that count, or with `picked`. */
export type Begin = { readonly from: Entry | null; readonly all: boolean; readonly picked?: Picked };

export type Controlling = {
	readonly control: RunControl;
	/** Undefined for who isn't an Admin of the Pi. */
	readonly arrange: Arranger | undefined;
	/** The shown run when it is over and can be resumed as far as the page knows. */
	readonly resumable: boolean;
	readonly open: (begin: Begin) => void;
	/** Undefined within a preview: there is no way from it to itself. */
	readonly openPreview: ((kind: PreviewKind) => void) | undefined;
};
const Context = createContext<Controlling | undefined>(undefined);
export const ControlProvider = Context.Provider;
export function useControl(): Controlling {
	const control = useContext(Context);
	if (control === undefined) throw new Error("tile-compile: a run's controls outside the table");
	return control;
}

/** The phase whose entry runs a phase that has none of its own; `""`: a resume never runs it. */
const BY: Readonly<Record<string, Entry>> = { MULTIBAND: "FORWARD_DRIZZLE", STACKING: "FORWARD_DRIZZLE" };

/**
 * A phase's name: pressed it opens the resume from there, or says why it can't be entered. `reached`: all phases before
 * it ended well. `onWhy` takes the phase to explain.
 */
export function PhaseName(props: {
	readonly name: string;
	readonly reached: boolean;
	readonly onWhy: (phase: string) => void;
	/** What it does in a few words, below its name; `""` for none. */
	readonly label?: string;
}) {
	const { name, reached, onWhy, label = "" } = props;
	const p = useResumeWords();
	const { arrange, resumable, open } = useControl();
	const words = (
		<>
			<code>{name}</code>
			{label !== "" && <small>{label}</small>}
		</>
	);
	if (arrange === undefined || !resumable) return <span className={styles.phaseWords}>{words}</span>;
	const entry = isEntry(name) && reached ? name : null;
	return (
		<button
			aria-label={entry === null ? undefined : p("resumeFrom", name)}
			className={styles.phaseName}
			data-entry={entry === null ? "no" : "yes"}
			onClick={() => (entry === null ? onWhy(name) : open({ from: entry, all: false }))}
			type="button"
		>
			{words}
		</button>
	);
}

/** Below the phases: why the one pressed can't be entered; with `hint`, else, that they can be pressed. */
export function PhaseNote({ why, hint }: { readonly why: string; readonly hint: boolean }) {
	const p = useResumeWords();
	const { arrange, resumable } = useControl();
	if (arrange === undefined || !resumable || (why === "" && !hint)) return null;
	const unreached = isEntry(why);
	return (
		<output className={styles.note} data-phase-note="">
			{why === "" ? p("phaseHint") : unreached ? p("notReached", why) : p("noEntry", why, BY[why] ?? "")}
		</output>
	);
}

/** Opens the resume with the draft's changes that count. */
export function ApplyToRun() {
	const p = useResumeWords();
	const { arrange, resumable, open } = useControl();
	if (arrange === undefined || !resumable) return null;
	return (
		<Button data-apply-to-run="" hierarchy="secondary" onClick={() => open({ from: null, all: true })}>
			{p("applyToRun")}
		</Button>
	);
}

/** Whether the stop asked for has yet to show: until the run's ending names its process's end. */
function isStopping({ stop, resume }: RunControl, run: RunRef, ending: Ending | null, monitor: Monitor): boolean {
	if (stop === null || !sameRun(stop.run, run)) return false;
	if (resume !== null && sameRun(resume.run, run) && resume.at > stop.at) return false;
	if (stop.state !== "requested") return true;
	if (monitor.state !== "ended") return true;
	const gone = ending?.silent.some((one) => one === "jobNone" || one === "jobUnread") === true;
	return ending?.kind === "stopped" && ending.exitCode === null && !gone;
}

/** How the last resume and the last stop of the shown run went, and the stop of a run that is computed. */
export function RunActions({ monitor, ending }: { readonly monitor: Monitor; readonly ending: Ending | null }) {
	const p = useResumeWords();
	const { control, arrange } = useControl();
	const { run, state, status } = monitor;
	const { resume, stop } = control;
	const stopping = isStopping(control, run, ending, monitor);
	const sent = resume !== null && sameRun(resume.run, run) ? resume : null;
	// Once the run itself tells of it, the run is what counts.
	const told = sent?.state === "started" && (state !== "ended" || ending !== null);
	const live = state === "live" && (status === "running" || status === "pending");
	const asked = stopping && stop !== null && ["sending", "requested", "unclear"].includes(stop.state);
	return (
		<>
			{sent !== null && !told && (
				<output className={styles.sent} data-attempt={sent.state}>
					{p("attempt", sent.state, sent.from, clock(sent.at), sent.words)}
				</output>
			)}
			{stopping && stop !== null && (
				<output className={styles.sent} data-stopping={stop.state}>
					{p("stopState", stop.state, clock(stop.at), stop.words)}
				</output>
			)}
			{live && !asked && arrange !== undefined && <StopButton arrange={arrange} name={run.name} run={run} />}
		</>
	);
}

/** Asks what a stop would end, and stops it once that is confirmed. `card`: of the AI, which it was opened from. */
export function StopButton({
	arrange,
	run,
	name,
	card,
	onWent,
	onBusy,
}: {
	readonly arrange: Arranger;
	readonly run: RunRef;
	readonly name: string;
	readonly card?: string;
	/** Told in the place of saying it here: how it went, and in words why not. */
	readonly onWent?: (went: Stopped, words: string) => void;
	/** From its confirmation to its answer. */
	readonly onBusy?: (busy: boolean) => void;
}) {
	const p = useResumeWords();
	const a = useAiWords();
	const action = useAction(arrange);
	const [look, setLook] = useState<StopLook>();
	const [said, setSaid] = useState("");
	const at = { id: run.id, dir: run.dir };
	const ask = async () => {
		setSaid("");
		const result = await action.run((ctx) => arrange.lookStop({ run: at }, ctx));
		if (result.kind !== "done") return;
		if (result.value.kind === "ready") setLook(result.value);
		else setSaid(p("stopNo", result.value.kind, ""));
	};
	const text = [
		p("stopText"),
		look?.type === "resume" ? p("stopResume") : "",
		look?.type === "process" ? p("stopProcess") : "",
		look !== undefined && look.waiting > 0 ? p("stopQueue", look.waiting) : "",
	];
	return (
		<div className={styles.stop}>
			<Button
				data-stop=""
				density="compact"
				hierarchy="secondary"
				onClick={() => void ask()}
				pending={action.pending}
				semantic="negative"
			>
				{p("stop")}
			</Button>
			{said !== "" && (
				<output className={styles.sent} data-stop-said="">
					{said}
				</output>
			)}
			<ErrorLine text={action.error} />
			{look !== undefined && (
				<ConfirmSheet
					act={p("stopGo")}
					data={{ "data-stop-confirm": "" }}
					onClose={() => setLook(undefined)}
					onConfirm={async (ctx) => {
						const of = card === undefined ? {} : { card };
						onBusy?.(true);
						try {
							const went = await arrange.stopRun({ run: at, job: look.job, ...of }, ctx);
							const { kind, words } = went;
							const why = kind === "card" ? ` ${a("cardNow", went.card ?? "")}` : "";
							// What was asked for shows by itself, for everyone at the table.
							const told = kind === "requested" ? "" : `${p("stopNo", kind, words)}${why}`;
							if (onWent === undefined) setSaid(told);
							else onWent(went, told);
						} finally {
							onBusy?.(false);
						}
					}}
					text={text.filter(Boolean).join(" ")}
					title={p("stopTitle", name)}
				/>
			)}
		</div>
	);
}
