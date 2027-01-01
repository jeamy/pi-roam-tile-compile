// Two ticked runs side by side with the differences of their configs, and the reconstructions a run chose from.
import { Button } from "@earendil-works/elanor-react";
import { type ReactNode, useState } from "react";
import { useAiWords } from "../ai/state.tsx";
import { AskAi } from "../ai/tile.tsx";
import type { Candidate, Compared, Comparison, Measures } from "../contract.ts";
import { Viewer } from "../editor/viewer.tsx";
import { filesMessages } from "../files-messages.ts";
import { edgeFor, sized } from "../picture-sizes.ts";
import { ErrorLine, useMessages } from "../shell/page.ts";
import type { Reading } from "../table-view.tsx";
import { candidateName, dayTime, statusWord, useWords } from "../words.ts";
import { AskAgainButton, FramesUsed, Measure, NotYet, RunIsOver, StarWidth } from "./parts.tsx";
import { useResultUrl } from "./picture.tsx";
import styles from "./tiles.module.css";
import { useServed } from "./use-file.ts";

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

/** Both results over each other, on a press: the backend draws each from its file. */
function ComparedPictures({ runs, read }: { readonly runs: readonly Compared[]; readonly read: Reading | undefined }) {
	const t = useWords();
	const [open, setOpen] = useState(false);
	const [before, after] = runs;
	// They are zoomed into: more than the page shows at first.
	const [edge] = useState(() => edgeFor(innerWidth * 2, devicePixelRatio));
	const [left, right] = [
		useResultUrl(read, open ? sized(before?.picture?.key ?? "", edge) : ""),
		useResultUrl(read, open ? sized(after?.picture?.key ?? "", edge) : ""),
	];
	const [size, setSize] = useState({ width: 3, height: 2 });
	if (before?.picture == null || after?.picture == null) return null;
	if (!open) {
		return (
			<div className={styles.actions}>
				<Button data-compare-pictures="" hierarchy="secondary" onClick={() => setOpen(true)}>
					{t("comparePictures")}
				</Button>
			</div>
		);
	}
	const isFailed = left.failed || right.failed;
	return (
		<div className={styles.comparedPictures} data-compared-pictures="">
			{isFailed ? (
				<p className={styles.warning}>{t("pictureFailed")}</p>
			) : (
				<>
					{(left.url === "" || right.url === "") && <output>{t("pictureReading")}</output>}
					{/* The viewer has to know the size before it draws. */}
					{right.url !== "" && (
						<img
							alt=""
							hidden
							onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
								setSize({ width: naturalWidth, height: naturalHeight })
							}
							src={right.url}
						/>
					)}
					<Viewer
						alt={t("picture", after.run.name)}
						height={size.height}
						split={{ url: left.url, left: before.run.name, right: after.run.name }}
						url={right.url}
						width={size.width}
					/>
				</>
			)}
			<p className={styles.quiet}>{t("comparePicturesNote")}</p>
		</div>
	);
}

export function ComparisonTables(props: { readonly comparison: Comparison; readonly read: Reading | undefined }) {
	const { state, runs, changes } = props.comparison;
	const t = useWords();
	const m = useMessages(filesMessages).t;
	const served = useServed(props.read);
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
							<Row runs={runs} title={m("state")}>
								{({ run }) => statusWord(t, run.status)}
							</Row>
							<Row runs={runs} title={m("report")}>
								{({ report, run }) =>
									report == null ? (
										<span className={styles.quiet}>{m("noReport")}</span>
									) : (
										<Button
											data-compared-report={run.id}
											hierarchy="tertiary"
											onClick={() =>
												props.read &&
												void served.open((ctx) => props.read!.reportUrl({ key: report.key }, ctx))
											}
										>
											{m("openReport")}
										</Button>
									)
								}
							</Row>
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
			<ErrorLine text={served.error} />
			{state === "ready" && runs.length === 2 && (
				<ComparedPictures
					key={runs.map(({ picture }) => picture?.key ?? "").join(" ")}
					read={props.read}
					runs={runs}
				/>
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
						<AskComparison comparison={{ state, runs, changes }} />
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

/** So many differences of the configs go along; the AI can read both. */
const SOME = 40;

/** Both runs' figures go along as words, the newer run as the reference: the backend knows none for two. */
function AskComparison({ comparison: { runs, changes } }: { readonly comparison: Comparison }) {
	const t = useWords();
	const a = useAiWords();
	const newer = runs.at(-1)?.run;
	if (newer === undefined) return null;
	const said = (value: number | null | undefined, digits: number) =>
		value == null ? t("notMeasured") : t("number", value, digits);
	const lines = runs.map(({ run, measures, seconds }) => {
		const { starWidth, framesUsed, framesTotal, selected, pccResidual, pccStars } = measures ?? {};
		return [
			`${run.id}: ${t("starWidth")} ${said(starWidth, 2)} px`,
			`${t("framesUsed")} ${t("ofFrames", said(framesUsed, 0), said(framesTotal, 0))}`,
			`${t("selected")} ${selected == null ? t("notThere") : candidateName(t, selected)}`,
			`${t("pccResidual")} ${said(pccResidual, 3)}`,
			`${t("pccStars")} ${said(pccStars, 0)}`,
			`${t("phasesTogether")} ${seconds === null ? t("notThere") : t("duration", seconds)}`,
		].join(", ");
	});
	const list = (changes ?? [])
		.slice(0, SOME)
		.map(({ key, before, after }) => `${key}: ${before ?? t("notSet")} → ${after ?? t("notSet")}`);
	const more = (changes?.length ?? 0) - list.length;
	const names = runs.map(({ run }) => run.id).join(", ");
	const text = [
		a("textComparison", names),
		...lines,
		...(list.length > 0 ? [a("textConfigs"), ...list] : []),
		...(more > 0 ? [a("textMore", more)] : []),
	].join("\n");
	return (
		<AskAi subject={{ kind: "run", run: { id: newer.id, dir: newer.dir } }} text={text} title={t("comparison")} />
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
