// The run monitor: the run's phases with what each took, how far it is, its log and its result picture.
import { Button } from "@earendil-works/elanor-react";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useContext, useEffect, useEffectEvent, useState } from "react";
import type { Measures, Monitor, Phase } from "../contract.ts";
import type { Ending, Protocol } from "../protocol.ts";
import type { Reading } from "../table-view.tsx";
import { candidateName, runWord, statusWord, toneOf, useWords, type Words } from "../words.ts";
import { EndingNote, statusWith } from "./ending.tsx";
import { AskAgainButton, Facts, NotYet, Panel, RunIsOver } from "./parts.tsx";
import { ProtocolLink } from "./protocol.tsx";
import styles from "./tiles.module.css";

export function MonitorTile({ monitor, ending }: { readonly monitor: Monitor; readonly ending: Ending | null }) {
	return (
		<>
			<p className={styles.runName}>{monitor.run.name}</p>
			<RunNote monitor={monitor} />
			<Phases phases={phasesWith(monitor.phases, ending)} />
			<Failure ending={ending} />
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
	const { picture, run } = monitor;
	const over = useContext(RunIsOver);
	return (
		<>
			<RunNote monitor={monitor} />
			<div className={styles.monitorColumns}>
				<Panel title={t("phases")}>
					<Phases phases={phasesWith(monitor.phases, protocol?.ending)} />
					<p className={styles.after}>
						{runWord(t, { ...monitor, status: statusWith(monitor.status, protocol?.ending) })}
					</p>
					<Failure ending={protocol?.ending ?? null} />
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
					<Panel title={t("protocol")}>
						<ProtocolLink onOpen={onProtocol} protocol={protocol} />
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

/** The phase a run was in that may still run elsewhere hasn't broken off for certain. */
const phasesWith = (phases: readonly Phase[], ending: Ending | null | undefined): readonly Phase[] =>
	ending?.kind !== "unseen"
		? phases
		: phases.map((phase) => (phase.status === "aborted" ? { ...phase, status: "unknown" } : phase));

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
