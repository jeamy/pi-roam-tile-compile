// The run monitor: the run's phases with what each took, how far it is, its log and its result picture.
import { useEffect, useRef, useState } from "react";
import type { Measures, Monitor, Phase } from "../contract.ts";
import { Foot } from "../mobile/foot.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { phaseLabel } from "../phase-names.ts";
import type { Ending, Protocol } from "../protocol.ts";
import { keyOf } from "../run-key.ts";
import type { Reading } from "../table-view.tsx";
import { candidateName, runWord, statusWord, toneOf, useWords, type Words } from "../words.ts";
import { EndingNote, statusWith } from "./ending.tsx";
import { DeleteRun, LaunchNote, NewRun, useLaunching, useLaunchWords } from "./launching.tsx";
import { AskAgainButton, Facts, NotYet, Panel } from "./parts.tsx";
import { ResultPicture } from "./picture.tsx";
import { ProtocolLink } from "./protocol.tsx";
import { PhaseName, PhaseNote, RunActions, useControl } from "./run-control.tsx";
import styles from "./tiles.module.css";

export function MonitorTile({ monitor, ending }: { readonly monitor: Monitor; readonly ending: Ending | null }) {
	return (
		<>
			<div className={styles.runLine}>
				<p className={styles.runName}>{monitor.run.name}</p>
				<NewRun />
			</div>
			<LaunchNote monitor={monitor} short />
			<RunNote monitor={monitor} />
			<Phases phases={monitor.phases} />
			<Failure ending={ending} />
			<RunActions ending={ending} monitor={monitor} />
			<Overall monitor={monitor} />
		</>
	);
}

export function MonitorLarge(props: {
	readonly monitor: Monitor;
	readonly measures: Measures | null;
	/** Whether the backend answers. */
	readonly online: boolean;
	readonly read: Reading | undefined;
	readonly protocol: Protocol | null;
	readonly onProtocol: () => void;
}) {
	const { monitor, measures, online, read, protocol, onProtocol } = props;
	const t = useWords();
	const l = useLaunchWords();
	const { deleting } = useLaunching();
	// Under a finger what goes on comes first and large, and its stop stays at hand.
	const isTouched = useIsTouched();
	const { arrange } = useControl();
	const isLive = isTouched && monitor.state === "live";
	const actions = <RunActions ending={protocol?.ending ?? null} monitor={monitor} />;
	// How the run stands, and why it ended: on a phone that would be below the fold, under all phases.
	const outcome = (
		<>
			<p className={styles.after} data-outcome="">
				{runWord(t, { ...monitor, status: statusWith(monitor.status, protocol?.ending) })}
			</p>
			<Failure ending={protocol?.ending ?? null} />
		</>
	);
	// How it ended stands at the top: whoever followed the phases further down is brought there.
	const ended = useRef<HTMLDivElement>(null);
	const wasLive = useRef(isLive);
	useEffect(() => {
		if (wasLive.current && !isLive) ended.current?.closest("[data-step-body]")?.scrollTo({ top: 0 });
		wasLive.current = isLive;
	}, [isLive]);
	return (
		<>
			{isLive ? (
				<Now monitor={monitor} />
			) : (
				<div className={styles.runLine}>
					<NewRun />
				</div>
			)}
			<RunNote monitor={monitor} />
			{isTouched && !isLive && (
				<div className={styles.outcome} ref={ended}>
					{outcome}
				</div>
			)}
			<div className={styles.monitorColumns}>
				<Panel title={t("phases")}>
					<Phases hint phases={monitor.phases} />
					{!isTouched && outcome}
					{!isLive && actions}
					<LaunchNote monitor={monitor} />
				</Panel>
				<div className={styles.stack}>
					<Panel title={t("result")}>
						<div className={styles.result}>
							<ResultPicture monitor={monitor} online={online} read={read} />
							<Facts rows={resultRows(t, monitor, measures)} />
						</div>
					</Panel>
					<Panel title={t("protocol")}>
						<ProtocolLink onOpen={onProtocol} protocol={protocol} />
					</Panel>
					{deleting !== undefined && (
						<Panel title={l("deletePanel")}>
							<DeleteRun key={keyOf(monitor.run)} monitor={monitor} />
						</Panel>
					)}
				</div>
			</div>
			{isLive && arrange !== undefined && <Foot>{actions}</Foot>}
		</>
	);
}

/** The phase that is computed, and how far the whole run is. */
function Now({ monitor: { phases, phase, progress, status } }: { readonly monitor: Monitor }) {
	const t = useWords();
	const at = phases.findIndex(({ name }) => name === phase);
	const label = phaseLabel(t("language"), phase);
	return (
		<section className={styles.nowAt} data-now={phase}>
			<div>
				<b>{phase === "" ? statusWord(t, status) : phase}</b>
				{label !== "" && <small>{label}</small>}
			</div>
			<output>{t("percent", progress)}</output>
			<span
				aria-label={t("overall", "")}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={Math.round(progress * 100)}
				className={styles.bar}
				role="progressbar"
			>
				<b style={{ inlineSize: `${progress * 100}%` }} />
			</span>
			{at !== -1 && (
				<small>
					{t("phaseOf", at + 1, phases.length)}, {t("percent", phases[at]!.progress)}
				</small>
			)}
		</section>
	);
}

function resultRows(t: Words, { picture, run }: Monitor, measures: Measures | null) {
	const said = (text: string | null | undefined) => text ?? <NotYet />;
	const { framesUsed = null, framesTotal = null, selected = null } = measures ?? {};
	const frames =
		framesUsed === null || framesTotal === null
			? null
			: t("ofFrames", t("number", framesUsed, 0), t("number", framesTotal, 0));
	return [
		[t("selected"), said(selected === null ? null : candidateName(t, selected))],
		[t("reason"), said(measures?.reason)],
		[t("framesUsed"), said(frames)],
		[t("device"), said(measures?.device)],
		[t("file"), said(picture?.file)],
		[t("folder"), run.dir],
	] as const;
}

/** What is wrong with what the monitor shows, if anything. */
function RunNote({ monitor: { state, problem, unread, phases } }: { readonly monitor: Monitor }) {
	const t = useWords();
	if (problem === "otherFolder") return <p role="alert">{t("runOtherFolder")}</p>;
	if (problem !== "none") {
		return <output className={styles.warning}>{t(state === "failed" ? "runFailed" : "runProblem")}</output>;
	}
	if (unread !== "none") {
		return (
			<div className={styles.unread}>
				<output className={styles.warning}>{t("runUnread")}</output>
				<AskAgainButton />
			</div>
		);
	}
	if (phases.length > 0) return null;
	return <p className={styles.quiet}>{t(state === "reading" ? "readingRun" : "noPhases")}</p>;
}

function Failure({ ending }: { readonly ending: Ending | null }) {
	return ending === null ? null : (
		<p className={styles.after}>
			<EndingNote ending={ending} />
		</p>
	);
}

function Overall({ monitor: { status, progress, phases } }: { readonly monitor: Monitor }) {
	const t = useWords();
	if (status !== "running" || phases.length === 0) return null;
	return <p className={styles.after}>{t("overall", t("percent", progress))}</p>;
}

function Phases({ phases, hint = false }: { readonly phases: readonly Phase[]; readonly hint?: boolean }) {
	const t = useWords();
	const [why, setWhy] = useState("");
	const broken = phases.findIndex(({ status }) => toneOf(status) !== "good" && status !== "skipped");
	/** The last phase with all before it done. */
	const done = broken === -1 ? phases.length : broken;
	return (
		<>
			<ol className={styles.phases} data-phases="">
				{phases.map(({ name, status, progress, seconds }, at) => {
					const running = status === "running";
					const share = t("percent", progress);
					return (
						<li data-phase={name} data-tone={toneOf(status)} key={name}>
							<i aria-hidden="true" />
							<PhaseName
								label={hint ? phaseLabel(t("language"), name) : ""}
								name={name}
								onWhy={(phase) => setWhy(why === phase ? "" : phase)}
								reached={at <= done}
							/>
							<span className={styles.hidden}>{statusWord(t, status)}</span>
							<span className={styles.time}>
								{running
									? share
									: seconds !== null
										? t("duration", seconds)
										: ended(status) && statusWord(t, status)}
							</span>
							{running && (
								<span
									aria-label={name}
									aria-valuemax={100}
									aria-valuemin={0}
									aria-valuenow={Math.round(progress * 100)}
									className={styles.bar}
									role="progressbar"
								>
									<b style={{ inlineSize: `${progress * 100}%` }} />
								</span>
							)}
						</li>
					);
				})}
			</ol>
			{phases.length > 0 && <PhaseNote hint={hint} why={why} />}
		</>
	);
}

/** Whether a phase without a duration has something to say in its place: one that waits has not. */
const ended = (status: string) => status !== "pending" && toneOf(status) !== "good";
