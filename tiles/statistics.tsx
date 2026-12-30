// The statistics: what the shown run measured, frame by frame and per result, and two runs side by side.
import { Button } from "@earendil-works/elanor-react";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useContext } from "react";
import type { Candidate, Compared, Comparison, Measures, Monitor, Phase } from "../contract.ts";
import { candidateName, dayTime, useWords } from "../words.ts";
import { Chart } from "./chart.tsx";
import { AskAgainButton, Facts, Measure, NotYet, Panel, RunIsOver } from "./parts.tsx";
import styles from "./tiles.module.css";

export function StatisticsTile({ measures, onOpen }: { readonly measures: Measures; readonly onOpen: () => void }) {
	const t = useWords();
	const { selected, fwhm } = measures;
	return (
		<>
			<Facts
				rows={[
					[t("starWidth"), <StarWidth key="width" measures={measures} />],
					[t("framesUsed"), <Frames key="frames" measures={measures} />],
					[t("selected"), selected === null ? <NotYet key="selected" /> : candidateName(t, selected)],
				]}
			/>
			{fwhm !== null && (
				<>
					<h3 className={styles.small}>{t("fwhmPerFrame")}</h3>
					<Chart height={90} look="run" name={t("fwhmPerFrame")} px series={fwhm} width={340} />
				</>
			)}
			<FileNotes measures={measures} />
			<div className={styles.actions}>
				<Button hierarchy="secondary" onClick={onOpen}>
					{t("comparisonOpen")}
				</Button>
			</div>
		</>
	);
}

export function StatisticsLarge(props: {
	readonly measures: Measures | null;
	readonly monitor: Monitor | null;
	readonly comparison: Comparison;
}) {
	const { measures, monitor, comparison } = props;
	const t = useWords();
	const { fwhm = null, weight = null, correlation = null } = measures ?? {};
	const width = useNarrowViewport() ? 340 : 640;
	return (
		<div className={styles.statisticsColumns}>
			<Panel title={t("fwhmPerFrame")}>
				{measures === null || (fwhm === null && weight === null && correlation === null) ? (
					<NoMeasures />
				) : (
					<>
						{fwhm === null ? (
							<NotYet />
						) : (
							<Chart height={120} look="run" name={t("fwhmPerFrame")} px series={fwhm} width={width} />
						)}
						<h3>{t("weightPerFrame")}</h3>
						{weight === null ? (
							<NotYet />
						) : (
							<Chart height={90} look="config" name={t("weightPerFrame")} series={weight} width={width} />
						)}
						<h3>{t("correlation")}</h3>
						{correlation === null ? (
							<NotYet />
						) : (
							<Chart height={90} look="frames" name={t("correlation")} series={correlation} width={width} />
						)}
						<p className={styles.quiet}>{t("coursePoints")}</p>
					</>
				)}
				{measures !== null && <FileNotes measures={measures} />}
			</Panel>
			<Panel title={t("comparison")}>
				<ComparisonTables comparison={comparison} />
			</Panel>
			<Panel title={t("selection")}>
				{measures === null || measures.candidates.length === 0 ? <NotYet /> : <Candidates measures={measures} />}
			</Panel>
			<Panel title={t("phaseTimes")}>
				<PhaseTimes phases={monitor?.phases ?? []} />
			</Panel>
		</div>
	);
}

/** The stars' width: a run that hasn't measured its picture yet is another thing than one that could not. */
function StarWidth({ measures }: { readonly measures: Measures | null }) {
	const early = measures === null || measures.missing.includes("image_quality.json");
	return early ? <NotYet /> : <Measure digits={2} px value={measures.starWidth} />;
}

export function NoMeasures() {
	const t = useWords();
	return <p className={styles.quiet}>{t(useContext(RunIsOver) ? "noMeasuresLeft" : "noMeasures")}</p>;
}

function Frames({ measures }: { readonly measures: Measures | null }) {
	const t = useWords();
	const { framesUsed = null, framesTotal = null } = measures ?? {};
	if (framesUsed === null) return <NotYet />;
	const used = t("number", framesUsed, 0);
	return framesTotal === null ? used : t("ofFrames", used, t("number", framesTotal, 0));
}

function FileNotes({ measures: { missing, unreadable } }: { readonly measures: Measures }) {
	const t = useWords();
	const gone = useContext(RunIsOver) ? "measuresGone" : "measuresMissing";
	return (
		<>
			{missing.length > 0 && <p className={styles.quiet}>{t(gone, missing.join(", "))}</p>}
			{unreadable.length > 0 && (
				<div className={styles.unread}>
					<p className={styles.warning}>{t("measuresUnreadable", unreadable.join(", "))}</p>
					<AskAgainButton />
				</div>
			)}
		</>
	);
}

function Candidates({ measures: { candidates, selected, reason } }: { readonly measures: Measures }) {
	const t = useWords();
	const columns: readonly (readonly [string, keyof Candidate & ("fwhm" | "p90" | "elongation" | "noise")])[] = [
		[t("fwhmMedian"), "fwhm"],
		[t("fwhmP90"), "p90"],
		[t("elongation"), "elongation"],
		[t("noise"), "noise"],
	];
	return (
		<>
			<div className={styles.wide}>
				<table>
					<thead>
						<tr>
							<td />
							{columns.map(([title, key]) => (
								<th key={key} scope="col">
									{title}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{candidates.map((candidate) => (
							<tr key={candidate.name}>
								<th scope="row">
									{candidate.name === selected ? (
										<>
											<b>{candidateName(t, candidate.name)}</b>, {t("chosen")}
										</>
									) : (
										candidateName(t, candidate.name)
									)}
								</th>
								{columns.map(([, key]) => (
									<td key={key}>
										<Measure
											digits={key === "fwhm" || key === "p90" ? 2 : 3}
											value={candidate[key]}
											{...(key === "fwhm" || key === "p90" ? { px: true as const } : {})}
										/>
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
			{reason !== null && (
				<p className={styles.quiet}>
					{t("reason")}: {reason}
				</p>
			)}
		</>
	);
}

/** Each phase's share of the longest one, those that took a second or more. */
function PhaseTimes({ phases }: { readonly phases: readonly Phase[] }) {
	const t = useWords();
	const timed = phases.flatMap(({ name, seconds }) => (seconds !== null && seconds >= 1 ? [{ name, seconds }] : []));
	if (timed.length === 0) return <NotYet />;
	const longest = Math.max(...timed.map(({ seconds }) => seconds));
	return (
		<ul className={styles.times}>
			{timed.map(({ name, seconds }) => (
				<li key={name}>
					<code>{name}</code>
					<span aria-hidden="true">
						<b style={{ inlineSize: `${(seconds / longest) * 100}%` }} />
					</span>
					<span>{t("duration", seconds)}</span>
				</li>
			))}
		</ul>
	);
}

function ComparisonTables({ comparison: { state, runs, changes } }: { readonly comparison: Comparison }) {
	const t = useWords();
	if (state === "none") return <p className={styles.quiet}>{t("comparisonNone")}</p>;
	const heads = runs.map(({ run }) => (
		<th key={JSON.stringify([run.id, run.dir])} scope="col">
			{run.name}
			<br />
			{dayTime(run.modified)}
		</th>
	));
	return (
		<>
			{state === "reading" && <output>{t("comparisonReading")}</output>}
			{state === "ready" && (
				<div className={styles.wide}>
					<table data-comparison="">
						<thead>
							<tr>
								<td />
								{heads}
							</tr>
						</thead>
						<tbody>
							<Row runs={runs} title={t("starWidth")}>
								{({ measures }) => <StarWidth measures={measures} />}
							</Row>
							<Row runs={runs} title={t("framesUsed")}>
								{({ measures }) => <Frames measures={measures} />}
							</Row>
							<Row runs={runs} title={t("selected")}>
								{({ measures }) =>
									measures?.selected == null ? <NotYet /> : candidateName(t, measures.selected)
								}
							</Row>
							<Row runs={runs} title={t("pccResidual")}>
								{({ measures }) => <Measure digits={3} value={measures?.pccResidual ?? null} />}
							</Row>
							<Row runs={runs} title={t("pccStars")}>
								{({ measures }) => <Measure digits={0} value={measures?.pccStars ?? null} />}
							</Row>
							<Row runs={runs} title={t("phasesTogether")}>
								{({ seconds }) => (seconds === null ? <NotYet /> : t("duration", seconds))}
							</Row>
						</tbody>
					</table>
				</div>
			)}
			{runs.map(({ run, measures }) =>
				measures === null || measures.unreadable.length === 0 ? null : (
					<p className={styles.warning} key={JSON.stringify([run.id, run.dir])}>
						{run.name}: {t("measuresUnreadable", measures.unreadable.join(", "))}
					</p>
				),
			)}
			{runs.some(({ measures }) => measures !== null && measures.unreadable.length > 0) && <AskAgainButton />}
			{runs.length < 2 ? (
				<p className={styles.quiet}>{t("comparisonOne")}</p>
			) : (
				state === "ready" && (
					<>
						<h3>{t("configChanges")}</h3>
						{changes === null ? (
							<p className={styles.warning}>{t("configUnreadable")}</p>
						) : changes.length === 0 ? (
							<p className={styles.quiet}>{t("configSame")}</p>
						) : (
							<>
								<div className={styles.wide}>
									<table data-config-changes="">
										<thead>
											<tr>
												<td />
												{heads}
											</tr>
										</thead>
										<tbody>
											{changes.map(({ key, before, after }) => (
												<tr key={key}>
													<th scope="row">{key}</th>
													<td>{before ?? <span className={styles.quiet}>{t("notSet")}</span>}</td>
													<td>{after ?? <span className={styles.quiet}>{t("notSet")}</span>}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
								<p className={styles.quiet}>{t("configCaution", changes.length)}</p>
							</>
						)}
					</>
				)
			)}
		</>
	);
}

function Row(props: {
	readonly title: string;
	readonly runs: readonly Compared[];
	readonly children: (run: Compared) => ReactNode;
}) {
	const { title, runs, children } = props;
	const t = useWords();
	return (
		<tr>
			<th scope="row">{title}</th>
			{runs.map((one) => (
				<td key={JSON.stringify([one.run.id, one.run.dir])}>
					{one.problem === "none" ? (
						<RunIsOver value={!["running", "pending"].includes(one.run.status)}>{children(one)}</RunIsOver>
					) : (
						<span className={styles.warning}>{t("comparisonFailed")}</span>
					)}
				</td>
			))}
		</tr>
	);
}
