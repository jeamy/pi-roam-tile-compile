// The backend's runs: a press on one shows it on the table, a tick takes it into the comparison.

import { Button, Tooltip } from "@earendil-works/elanor-react";
import { type Choice, type Monitor, type Run, type RunRef, sameRun } from "../contract.ts";
import type { Ending } from "../protocol.ts";
import { dayTime, statusWord, toneOf, useWords } from "../words.ts";
import { EndingBrief, endingLine, statusWith, useProtocolWords } from "./ending.tsx";
import { OriginMark } from "./origin.tsx";
import { Path } from "./path.tsx";
import styles from "./tiles.module.css";

/** How many runs the small tile lists. */
const FEW = 6;

export type Choosing = {
	readonly watch: (run: RunRef | null) => void;
	readonly compare: (run: RunRef, on: boolean) => void;
};

export function Runs(props: {
	readonly runs: readonly Run[];
	readonly choice: Choice;
	readonly endings: readonly Ending[];
	readonly monitor: Monitor | null;
	/** Undefined for a reader: the choice is everyone's. */
	readonly choosing: Choosing | undefined;
	readonly large: boolean;
	readonly onAll: () => void;
	readonly onCompare: () => void;
}) {
	const { runs, endings, choice, monitor, choosing, large, onAll, onCompare } = props;
	const [t, p] = [useWords(), useProtocolWords()];
	const listed = large ? runs : runs.slice(0, FEW);
	const more = runs.length - listed.length;
	return (
		<>
			<ul className={styles.runs}>
				{listed.map((run) => {
					const { id, dir, name, modified, result, origin } = run;
					const shown = sameRun(monitor?.run ?? null, run);
					const compared = choice.compared.some((one) => sameRun(one, run));
					const ending = endings.find((one) => sameRun(one.run, run));
					const status = statusWith(run.status, ending);
					const why = ending && endingLine(p, t, ending);
					// The ending comes after the list, and takes the place of the time: no row may move under a press.
					const words = (
						<>
							<b>{name}</b>
							<OriginMark origin={origin} />
							<span className={styles.runTime}>
								{ending === undefined ? dayTime(modified) : <EndingBrief ending={ending} />}
							</span>
							{/* One that ended well has one: small, only the others say so. */}
							{result === true && (large || run.status !== "completed") && (
								<span className={styles.quiet} data-has-result="">
									{t("hasResult")}
								</span>
							)}
							{large && (
								<span className={styles.quiet}>
									<Path of={dir} />
								</span>
							)}
							{choosing === undefined && <span className={styles.hidden}>{why}</span>}
						</>
					);
					return (
						<li data-run={id} data-shown={shown ? "" : undefined} key={JSON.stringify([id, dir])}>
							<label className={styles.tick}>
								<input
									aria-label={t("inComparison", name)}
									checked={compared}
									disabled={choosing === undefined}
									onChange={(event) => choosing?.compare({ id, dir }, event.currentTarget.checked)}
									type="checkbox"
								/>
							</label>
							<Tooltip.Root disabled={why === undefined}>
								<Tooltip.Trigger
									render={
										choosing === undefined ? (
											// By keys too: nothing else in the row tells a reader why the run ended.
											<span className={styles.runWords} tabIndex={why === undefined ? undefined : 0} />
										) : (
											<button
												aria-label={[
													t("showRun", name),
													dayTime(modified),
													why,
													result === true && t("hasResult"),
												]
													.filter(Boolean)
													.join(", ")}
												aria-pressed={shown}
												className={styles.runWords}
												onClick={() => choosing.watch({ id, dir })}
												type="button"
											/>
										)
									}
								>
									{words}
								</Tooltip.Trigger>
								<Tooltip.Portal>
									<Tooltip.Positioner>
										<Tooltip.Popup data-run-why="">{why}</Tooltip.Popup>
									</Tooltip.Positioner>
								</Tooltip.Portal>
							</Tooltip.Root>
							<span className={styles.runState}>
								{shown && <span className={styles.quiet}>{t("shown")}</span>}
								<span data-tone={toneOf(status)}>{statusWord(t, status)}</span>
							</span>
						</li>
					);
				})}
			</ul>
			{more > 0 && (
				<Button density="compact" hierarchy="tertiary" onClick={onAll}>
					{t("moreRuns", more)}
				</Button>
			)}
			<p className={styles.quiet}>{choice.compared.length < 2 ? t("compareHint") : null}</p>
			{choice.watched === null && <p className={styles.quiet}>{t("followsNewest")}</p>}
			<div className={styles.actions}>
				{choice.compared.length === 2 && (
					<Button data-compare-runs="" hierarchy="secondary" onClick={onCompare}>
						{t("compareChosen")}
					</Button>
				)}
				{choice.watched !== null && choosing !== undefined && (
					<Button hierarchy="secondary" onClick={() => choosing.watch(null)}>
						{t("followNewest")}
					</Button>
				)}
			</div>
		</>
	);
}
