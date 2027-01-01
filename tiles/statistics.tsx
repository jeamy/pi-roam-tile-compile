// The statistics: what the shown run measured. Small, its key figures and how many checks ask for a look; large, the
// summary, the measures of every frame, and the phases. All of it is read from the run's files; nothing is written.
import { Button, Tabs } from "@earendil-works/elanor-react";
import { type ReactNode, useContext, useEffect, useMemo, useRef } from "react";
import { beyondLimit, checksOf, LIMIT_PARAMS } from "../checks.ts";
import type { Against, Comparison, Measures, Monitor } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { partOf, secondsOf } from "../durations.ts";
import { keyOf } from "../run-key.ts";
import { useAction } from "../shell/page.ts";
import type { Reading } from "../table-view.tsx";
import { dayTime, statusWord, useWords } from "../words.ts";
import { CheckList } from "./check-list.tsx";
import { Candidates, ComparisonTables } from "./comparison.tsx";
import { FrameMetrics } from "./frame-metrics.tsx";
import { MakeReport } from "./launching.tsx";
import { OriginActions } from "./origin.tsx";
import { AskAgainButton, Facts, FramesUsed, Measure, NotYet, Panel, RunIsOver, StarWidth } from "./parts.tsx";
import { ResultPicture } from "./picture.tsx";
import { Pipeline } from "./pipeline.tsx";
import { RunFiles } from "./run-files.tsx";
import styles from "./statistics.module.css";
import shared from "./tiles.module.css";

type Shown = {
	readonly measures: Measures;
	readonly monitor: Monitor;
	readonly against: Against;
	/** The run was stopped, and that is proven. */
	readonly stopped: boolean;
};

/** Whether the run ended well and its files were read since: only then is its evaluation complete. */
export const isEvaluated = (monitor: Monitor | null, measures: Measures | null): boolean =>
	measures?.afterEnd === true && monitor?.state === "ended" && monitor.status === "completed";

function useChecks({ measures, monitor: { phases }, stopped }: Shown) {
	const { byPath } = useDesk();
	return useMemo(() => {
		const defaultOf = (path: string) => {
			const value: unknown = JSON.parse(byPath.get(path)?.fallback ?? "null");
			return typeof value === "number" ? value : null;
		};
		const { pccStars, pccResidual } = LIMIT_PARAMS;
		const defaults = { pccStars: defaultOf(pccStars), pccResidual: defaultOf(pccResidual) };
		return checksOf({ measures, phases, defaults, stopped });
	}, [measures, phases, byPath, stopped]);
}

export function StatisticsTile(props: Shown & { readonly onOpen: () => void }) {
	const { measures, monitor, onOpen } = props;
	const t = useWords();
	const checks = useChecks(props);
	return (
		<>
			<p className={shared.runName}>{monitor.run.name}</p>
			{!isEvaluated(monitor, measures) && <RunState {...props} />}
			<Facts
				rows={[
					[t("starWidth"), <StarWidth key="width" measures={measures} />],
					[t("framesUsed"), <FramesUsed key="frames" measures={measures} />],
					[t("pccResidual"), <Residual key="residual" measures={measures} />],
					[t("took"), <Duration key="took" seconds={measures.took} />],
					[t("checks"), <span key="checks">{t("checksToLook", beyondLimit(checks), checks.length)}</span>],
				]}
			/>
			<FileNotes measures={measures} />
			<div className={shared.actions}>
				<Button hierarchy="secondary" onClick={onOpen}>
					{t("statisticsOpen")}
				</Button>
			</div>
		</>
	);
}

/** Says how complete the values are: never that a run is done which broke off. */
function RunState({ measures, monitor }: { readonly measures: Measures; readonly monitor: Monitor }) {
	const t = useWords();
	if (isEvaluated(monitor, measures)) {
		return (
			<p className={styles.ready} data-evaluated="">
				{t("evaluated")}
			</p>
		);
	}
	const over = measures.afterEnd && monitor.state === "ended";
	return (
		<p className={shared.quiet} data-partial="">
			{t(over ? "partialOver" : "partialGoing", statusWord(t, monitor.status))}
		</p>
	);
}

export const PARTS = ["summary", "frames", "phases"] as const;
/** What the large view shows. `comparison`: the summary, at the two ticked runs. */
export type Part = (typeof PARTS)[number] | "comparison";
const TITLES = { summary: "summary", frames: "frameMetrics", phases: "pipeline" } as const;

export function StatisticsLarge(props: {
	readonly measures: Measures | null;
	readonly monitor: Monitor | null;
	readonly against: Against;
	readonly stopped: boolean;
	readonly comparison: Comparison;
	readonly online: boolean;
	readonly read: Reading | undefined;
	readonly part: Part;
	readonly onPart: (part: Part) => void;
}) {
	const { measures, monitor, comparison, part, onPart, read } = props;
	const t = useWords();
	const compared = useRef<HTMLElement>(null);
	useEffect(() => {
		if (part === "comparison") compared.current?.scrollIntoView({ block: "start" });
	}, [part]);
	const shown = part === "comparison" ? "summary" : part;
	const drawn = (of: (typeof PARTS)[number]): ReactNode => {
		if (measures === null || monitor === null) return <NoMeasures />;
		if (of === "frames") {
			return (
				<section className={shared.panel}>
					<FrameMetrics measures={measures} read={read} />
				</section>
			);
		}
		if (of === "phases") return <Pipeline measures={measures} phases={monitor.phases} />;
		return <Summary {...props} measures={measures} monitor={monitor} />;
	};
	return (
		<Tabs.Root
			className={styles.tabs}
			onValueChange={(next) => onPart(PARTS.find((one) => one === next) ?? "summary")}
			value={shown}
		>
			<Tabs.List aria-label={t("statistics")} className={styles.tabList}>
				{PARTS.map((one) => (
					<Tabs.Tab data-part={one} key={one} value={one}>
						{t(TITLES[one])}
					</Tabs.Tab>
				))}
			</Tabs.List>
			{PARTS.map((one) => (
				<Tabs.Panel className={styles.part} data-shows={one} key={one} value={one}>
					{drawn(one)}
					{one === "summary" && monitor !== null && <OriginActions origin={monitor.run.origin} />}
					{one === "summary" && monitor !== null && <RunFiles run={monitor.run} />}
					{one === "summary" && (
						<section className={shared.panel} ref={compared}>
							<h3>{t("comparison")}</h3>
							<ComparisonTables comparison={comparison} read={read} />
						</section>
					)}
				</Tabs.Panel>
			))}
		</Tabs.Root>
	);
}

function Summary(
	props: Shown & {
		readonly online: boolean;
		readonly read: Reading | undefined;
		readonly onPart: (part: Part) => void;
	},
) {
	const { measures, monitor, against, stopped, online, read, onPart } = props;
	const t = useWords();
	const checks = useChecks(props);
	return (
		<>
			<div className={styles.top}>
				<section className={shared.panel}>
					<h3>{t("keyFigures")}</h3>
					<RunState measures={measures} monitor={monitor} />
					<KeyFigures against={against} measures={measures} monitor={monitor} />
					<p className={shared.quiet} data-rule={against.rule}>
						{ruleWords(t, against)}
					</p>
					<FileNotes measures={measures} />
					{monitor.report !== null && (
						<Report key={monitor.report.key} read={read} reportKey={monitor.report.key} />
					)}
					<MakeReport key={keyOf(monitor.run)} monitor={monitor} />
				</section>
				<ResultPicture monitor={monitor} online={online} read={read} />
			</div>
			<section className={shared.panel}>
				<h3>{t("checks")}</h3>
				<p className={shared.quiet}>{t("checksToLook", beyondLimit(checks), checks.length)}</p>
				<CheckList
					against={against}
					checks={checks}
					measures={measures}
					onFrames={() => onPart("frames")}
					onPhases={() => onPart("phases")}
					phases={monitor.phases}
					stopped={stopped}
				/>
			</section>
			<Panel title={t("candidates")}>
				{measures.candidates.length === 0 ? <NotYet /> : <Candidates measures={measures} />}
			</Panel>
		</>
	);
}

function ruleWords(t: ReturnType<typeof useWords>, { state, rule, input, run }: Against): string {
	if (state === "reading") return t("againstReading");
	if (run === null) return input === "" ? t("againstNoInput") : t("againstNone", input);
	return `${t("against", run.run.name)} ${t(rule === "chosen" ? "againstChosen" : "againstSame", input)}`;
}

/** The key figures beside those of the comparison run, if there is one. */
function KeyFigures({ measures, monitor, against: { run } }: Omit<Shown, "stopped">) {
	const t = useWords();
	const other = run === null || run.problem !== "none" ? null : run;
	const seconds = secondsOf(monitor.phases);
	// A phase that broke off has no duration: then the others' sum, said to be a part.
	const part = seconds === null && monitor.state === "ended" ? partOf(monitor.phases) : null;
	const over = other !== null && !["running", "pending"].includes(other.run.status);
	const rows: readonly (readonly [string, (of: Measures | null, seconds: number | null) => ReactNode])[] = [
		[t("starWidth"), (of) => <StarWidth measures={of} />],
		[t("framesUsed"), (of) => <FramesUsed measures={of} />],
		[t("pccResidual"), (of) => <Residual measures={of} />],
		[t("took"), (of) => <Duration seconds={of?.took ?? null} />],
		[
			t("phasesTogether"),
			(of, seconds) =>
				of === measures && part !== null ? (
					t("phasesPart", t("duration", part.seconds), part.timed, part.begun)
				) : (
					<Duration seconds={seconds} />
				),
		],
	];
	return (
		<div className={shared.wide}>
			<table className={styles.figures} data-key-figures="">
				<thead>
					<tr>
						<td />
						<th scope="col">{dayTime(monitor.run.modified)}</th>
						{run !== null && <th scope="col">{dayTime(run.run.modified)}</th>}
					</tr>
				</thead>
				<tbody>
					{rows.map(([title, value]) => (
						<tr key={title}>
							<th scope="row">{title}</th>
							<td>
								<b>{value(measures, seconds)}</b>
							</td>
							{run !== null && (
								<td>
									{other === null ? (
										t("comparisonFailed")
									) : (
										<RunIsOver value={over}>{value(other.measures, other.seconds)}</RunIsOver>
									)}
								</td>
							)}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** The colour calibration's remaining error: a run without one never calibrated its colours, or not yet. */
function Residual({ measures }: { readonly measures: Measures | null }) {
	const value = measures?.pccResidual ?? null;
	return value === null ? <NotYet /> : <Measure digits={3} value={value} />;
}

function Duration({ seconds }: { readonly seconds: number | null }) {
	const t = useWords();
	return seconds === null ? <NotYet /> : t("duration", seconds);
}

/** Opens the report the backend once made, on a page of its own that has nothing of this one. */
function Report({ reportKey, read }: { readonly reportKey: string; readonly read: Reading | undefined }) {
	const t = useWords();
	const action = useAction(read);
	if (read === undefined) return null;
	const open = async () => {
		// Opened within the press, or the browser takes it for a popup; its address comes a moment later.
		const page = window.open("about:blank", "_blank");
		if (page === null) return;
		page.opener = null;
		const result = await action.run((ctx) => read.reportUrl({ key: reportKey }, ctx));
		if (result.kind === "done") page.location.replace(new URL(result.value, location.href).href);
		else page.close();
	};
	return (
		<div className={styles.report}>
			<Button data-report="" hierarchy="secondary" onClick={() => void open()}>
				{t("reportOpen")}
			</Button>
			<span className={shared.quiet}>{action.error ?? t("reportHint")}</span>
		</div>
	);
}

export function NoMeasures() {
	const t = useWords();
	return <p className={shared.quiet}>{t(useContext(RunIsOver) ? "noMeasuresLeft" : "noMeasures")}</p>;
}

function FileNotes({ measures: { missing, unreadable } }: { readonly measures: Measures }) {
	const t = useWords();
	const gone = useContext(RunIsOver) ? "measuresGone" : "measuresMissing";
	return (
		<>
			{missing.length > 0 && <p className={shared.quiet}>{t(gone, missing.join(", "))}</p>}
			{unreadable.length > 0 && (
				<div className={shared.unread}>
					<p className={shared.warning}>{t("measuresUnreadable", unreadable.join(", "))}</p>
					<AskAgainButton />
				</div>
			)}
		</>
	);
}
