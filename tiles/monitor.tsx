// The run monitor: the run's phases with what each took, how far it is, its log and its result picture.
import { Button } from "@earendil-works/elanor-react";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useContext, useEffect, useEffectEvent, useState } from "react";
import type { LogLine, Measures, Monitor, Phase } from "../contract.ts";
import type { Reading } from "../table-view.tsx";
import { candidateName, clock, failureOf, runWord, statusWord, toneOf, useWords, type Words } from "../words.ts";
import { AskAgainButton, Facts, NotYet, Panel, RunIsOver } from "./parts.tsx";
import styles from "./tiles.module.css";

export function MonitorTile({ monitor }: { readonly monitor: Monitor }) {
	return (
		<>
			<p className={styles.runName}>{monitor.run.name}</p>
			<RunNote monitor={monitor} />
			<Phases phases={monitor.phases} />
			<Failure monitor={monitor} />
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
}) {
	const { monitor, measures, online, read } = props;
	const t = useWords();
	const { picture, run } = monitor;
	const over = useContext(RunIsOver);
	return (
		<>
			<RunNote monitor={monitor} />
			<div className={styles.monitorColumns}>
				<Panel title={t("phases")}>
					<Phases phases={monitor.phases} />
					<p className={styles.after}>{runWord(t, monitor)}</p>
					<Failure monitor={monitor} />
				</Panel>
				<div className={styles.stack}>
					<Panel title={t("result")}>
						<div className={styles.result}>
							{picture === null ? (
								<p className={styles.quiet}>{t(over ? "noPictureLeft" : "noPicture")}</p>
							) : (
								<ResultPicture
									online={online}
									alt={t("picture", run.name)}
									key={picture.key}
									pictureKey={picture.key}
									read={read}
								/>
							)}
							<Facts rows={resultRows(t, monitor, measures)} />
						</div>
					</Panel>
					<Panel title={t("log")}>
						<Log lines={monitor.log} />
					</Panel>
				</div>
			</div>
		</>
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

function Failure({ monitor }: { readonly monitor: Monitor }) {
	const t = useWords();
	const why = failureOf(monitor);
	return why === "" ? null : (
		<p className={styles.failure}>
			{t("reason")}: {why}
		</p>
	);
}

function Overall({ monitor: { status, progress, phases } }: { readonly monitor: Monitor }) {
	const t = useWords();
	if (status !== "running" || phases.length === 0) return null;
	return <p className={styles.after}>{t("overall", t("percent", progress))}</p>;
}

function Phases({ phases }: { readonly phases: readonly Phase[] }) {
	const t = useWords();
	return (
		<ol className={styles.phases} data-phases="">
			{phases.map(({ name, status, progress, seconds }) => {
				const running = status === "running";
				const share = t("percent", progress);
				return (
					<li data-phase={name} data-tone={toneOf(status)} key={name}>
						<i aria-hidden="true" />
						<code>{name}</code>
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
	);
}

/** Whether a phase without a duration has something to say in its place: one that waits has not. */
const ended = (status: string) => status !== "pending" && toneOf(status) !== "good";

function Log({ lines }: { readonly lines: readonly LogLine[] }) {
	const t = useWords();
	if (lines.length === 0) return <p className={styles.quiet}>{t("noLog")}</p>;
	return (
		<ol className={styles.log} data-selectable="">
			{lines.map((line, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: lines have no id, and two may be equal
				<li data-kind={line.kind} data-tone={lineTone(line)} key={at}>
					<time dateTime={line.at}>{clock(line.at)}</time> {lineText(t, line)}
				</li>
			))}
		</ol>
	);
}

const lineTone = ({ kind, status }: LogLine) => (kind === "end" || kind === "runEnd" ? toneOf(status) : undefined);

function lineText(t: Words, { kind, phase, status, text }: LogLine): string {
	switch (kind) {
		case "start":
			return t("logStart", phase);
		case "end":
			return [t("logEnd", phase, status), text].filter(Boolean).join(", ");
		case "runStart":
			return t("logRunStart");
		case "runEnd":
			return [t("logRunEnd", status), text].filter(Boolean).join(", ");
		default:
			return [phase, text].filter(Boolean).join(" ");
	}
}

type PictureState = { readonly kind: "reading" | "failed" } | { readonly kind: "ready"; readonly url: string };

/** The result picture, over the plugin's own route; its address signs in this page alone, so it is asked for first. */
function ResultPicture(props: {
	readonly pictureKey: string;
	readonly alt: string;
	readonly online: boolean;
	readonly read: Reading | undefined;
}) {
	const { pictureKey, alt, read, online } = props;
	const t = useWords();
	const action = useAction(read);
	const [state, setState] = useState<PictureState>({ kind: "reading" });
	const [shown, setShown] = useState(false);
	const [tried, setTry] = useState(0);
	const load = useEffectEvent(async (_try: number, _online: boolean) => {
		// Asked now it would only fail; it is asked for once the backend is back.
		if (read === undefined || !online || shown) return;
		setState({ kind: "reading" });
		const result = await action.overlap((ctx) => read.pictureUrl({ key: pictureKey }, ctx));
		if (result.kind === "done") setState({ kind: "ready", url: result.value });
		else if (result.kind === "failed") setState({ kind: "failed" });
	});
	useEffect(() => {
		void load(tried, online);
	}, [tried, online]);
	if (state.kind === "failed") {
		return (
			<div className={styles.picture}>
				<p>{t("pictureFailed")}</p>
				<Button hierarchy="secondary" onClick={() => setTry((n) => n + 1)}>
					{t("again")}
				</Button>
			</div>
		);
	}
	return (
		<div className={styles.picture} data-shown={shown ? "" : undefined}>
			{!shown && <output>{t(online ? "pictureReading" : "waiting")}</output>}
			{state.kind === "ready" && (
				<img alt={alt} onError={() => setState({ kind: "failed" })} onLoad={() => setShown(true)} src={state.url} />
			)}
		</div>
	);
}
