// The run's phases with what each took and told as it ended, and the frames the registration left out.
import { AskAi } from "../ai/tile.tsx";
import { failedPhases } from "../checks.ts";
import type { Fact, FrameStats, Measures, Phase } from "../contract.ts";
import { candidateName, statusWord, useWords, type Words } from "../words.ts";
import { NotYet } from "./parts.tsx";
import { reasonsWords } from "./reasons.ts";
import styles from "./statistics.module.css";
import shared from "./tiles.module.css";

export function Pipeline({ measures, phases }: { readonly measures: Measures; readonly phases: readonly Phase[] }) {
	const t = useWords();
	const longest = Math.max(1, ...phases.map(({ seconds }) => seconds ?? 0));
	const failed = new Set(failedPhases(phases));
	const { run, frameStats: frames, outcomes } = measures;
	return (
		<>
			<section className={shared.panel}>
				<h3>{t("framesLeft")}</h3>
				{frames === null ? <NotYet /> : <Loss frames={frames} limit={measures.limits.positionResidual} />}
			</section>
			<section className={shared.panel}>
				<h3>{t("phasesResults")}</h3>
				{phases.length === 0 ? (
					<NotYet />
				) : (
					<ul className={styles.pipeline}>
						{phases.map((phase) => {
							const { name, seconds, status } = phase;
							const outcome = outcomes.find((one) => one.phase === name);
							const bad = failed.has(phase);
							const facts = factsWords(t, name, outcome?.facts ?? [], measures);
							const lost = name === "REGISTRATION" && frames !== null ? frames.total - frames.used : 0;
							const plain = status === "ok" || status === "done" || status === "completed";
							return (
								<li data-pipeline={name} key={name}>
									<code>{name}</code>
									<span aria-hidden="true" className={styles.bar}>
										{seconds !== null && <i style={{ inlineSize: `${(seconds / longest) * 100}%` }} />}
									</span>
									<span className={styles.duration}>
										{seconds !== null ? t("duration", seconds) : plain ? t("notMeasured") : ""}
									</span>
									<span className={styles.outcome}>
										{!plain && <span data-bad={bad ? "" : undefined}>{statusWord(t, status)}</span>}
										{bad && outcome !== undefined && outcome.text !== "" && <span>{outcome.text}</span>}
										{facts !== "" && <span>{facts}</span>}
										{lost > 0 && <span data-bad="">{t("framesLostWhy", lost)}</span>}
										{plain && facts === "" && lost === 0 && (
											<span className={shared.quiet}>
												{t(outcome === undefined ? "noOutcome" : "noFacts")}
											</span>
										)}
										<AskAi
											subject={{ kind: "phase", run: { id: run.id, dir: run.dir }, phase: name }}
											title={name}
										/>
									</span>
								</li>
							);
						})}
					</ul>
				)}
			</section>
		</>
	);
}

/** Of all frames, those used and those left out, with the reasons. */
function Loss(props: { readonly frames: FrameStats; readonly limit: Measures["limits"]["positionResidual"] }) {
	const { limit } = props;
	const { used, total, groups } = props.frames;
	const t = useWords();
	const lost = total - used;
	const predicted = groups.reduce((sum, { code, count }) => (code === "usedPredicted" ? sum + count : sum), 0);
	return (
		<>
			<div aria-hidden="true" className={styles.share}>
				<i style={{ inlineSize: `${(used / total) * 100}%` }} />
			</div>
			<p>
				{t("ofFrames", t("number", used, 0), t("number", total, 0))} {t("usedWord")}
				{lost > 0 && (
					<>
						; <i aria-hidden="true" className={styles.key} /> {lost} {t("lostWord")}
					</>
				)}
			</p>
			{lost > 0 && <p data-reasons="">{reasonsWords(t, groups, limit)}</p>}
			{lost > 0 && limit !== null && <p className={shared.quiet}>{t("positionLimit", t("number", limit, 3))}</p>}
			{predicted > 0 && <p className={shared.quiet}>{t("predictedUsed", predicted)}</p>}
		</>
	);
}

function factsWords(t: Words, phase: string, facts: readonly Fact[], { reference }: Measures): string {
	const words = facts.map(({ key, values }) =>
		t(
			"fact",
			key,
			values.map((value) => {
				if (typeof value === "boolean") return t(value ? "yes" : "no");
				// A size is no count: its digits stand together.
				if (key === "size") return String(value);
				if (typeof value === "number") return t("number", value, Math.abs(value) < 1 ? 4 : 2);
				return key === "candidate" ? candidateName(t, value) : value;
			}),
		),
	);
	if (phase === "REGISTRATION" && reference !== null) words.unshift(t("fact", "reference", [String(reference)]));
	return words.join(", ");
}
