// Two ticked runs side by side with the differences of their configs, and the reconstructions a run chose from.
import type { ReactNode } from "react";
import type { Candidate, Compared, Comparison, Measures } from "../contract.ts";
import { candidateName, dayTime, useWords } from "../words.ts";
import { AskAgainButton, FramesUsed, Measure, NotYet, RunIsOver, StarWidth } from "./parts.tsx";
import styles from "./tiles.module.css";

export function Candidates({ measures: { candidates, selected, reason } }: { readonly measures: Measures }) {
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

export function ComparisonTables({ comparison: { state, runs, changes } }: { readonly comparison: Comparison }) {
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
								{({ measures }) => <FramesUsed measures={measures} />}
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
								{({ measures }) =>
									measures?.pccStars == null ? <NotYet /> : t("number", measures.pccStars, 0)
								}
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
