// The checks as people read them: what was measured, the limit it is held against, where both are from.
import { Button } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import { useAiWords } from "../ai/state.tsx";
import { AskAi } from "../ai/tile.tsx";
import {
	atCeiling,
	brokenOffPhases,
	type Check,
	type CheckId,
	candidateOf,
	FWHM_CEILING,
	failedPhases,
	type Held,
	LIMIT_PARAMS,
	LIMITS,
} from "../checks.ts";
import type { Against, Measures, Phase } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { candidateName, useWords, type Words } from "../words.ts";
import { Chart } from "./chart.tsx";
import { NotYet } from "./parts.tsx";
import { lostRange, reasonsWords } from "./reasons.ts";
import styles from "./statistics.module.css";
import shared from "./tiles.module.css";

type Shown = {
	readonly checks: readonly Check[];
	readonly measures: Measures;
	readonly phases: readonly Phase[];
	readonly against: Against;
	/** The run was stopped, and that is proven. */
	readonly stopped: boolean;
	readonly onFrames: () => void;
	readonly onPhases: () => void;
};

export function CheckList(props: Shown) {
	const t = useWords();
	const { byPath, open } = useDesk();
	const { checks, measures, onFrames, onPhases } = props;
	const more: Partial<Record<CheckId, ReactNode>> = {
		lost: (
			<Button density="compact" hierarchy="secondary" onClick={onFrames}>
				{t("openFrames")}
			</Button>
		),
		pcc: byPath.has(LIMIT_PARAMS.pccStars) && (
			<Button density="compact" hierarchy="secondary" onClick={() => open(LIMIT_PARAMS.pccStars)}>
				{t("openPcc")}
			</Button>
		),
		phases: (
			<Button density="compact" hierarchy="secondary" onClick={onPhases}>
				{t("openPhases")}
			</Button>
		),
	};
	return (
		<ul className={styles.checks}>
			{checks.map((check) => {
				const { id, level, held, sources } = check;
				const { positionResidual } = measures.limits;
				const { title, text } = wordsOf(t, id, props);
				return (
					<li data-check={id} data-level={level} key={id}>
						<i aria-hidden="true" />
						<div>
							<h4>
								{title} <span className={styles.level}>{t(levelWord(check))}</span>
							</h4>
							{text !== "" && <p>{text}</p>}
							{id === "lost" && level !== "none" && positionResidual !== null && (
								<p className={shared.quiet}>{t("positionLimit", t("number", positionResidual, 3))}</p>
							)}
							{level !== "none" && more[id]}
							{level !== "none" && <AskCheck check={check} measures={measures} text={text} title={title} />}
						</div>
						<div className={styles.held}>
							{id === "lost" && measures.fwhm !== null && (
								<>
									<Chart
										height={54}
										look="run"
										name={t("fwhmPerFrame")}
										px
										series={measures.fwhm}
										width={300}
									/>
									<span className={shared.quiet}>{t("fwhmPerFrame")}</span>
								</>
							)}
							{held.length === 0 && text === "" && <NotYet />}
							{held.map((one) => (
								<p data-beyond={one.beyond && level === "check" ? "" : undefined} key={one.name}>
									<b>{heldText(t, one)}</b>
									<span className={shared.quiet}>{limitText(t, one, measures)}</span>
								</p>
							))}
							<p className={shared.quiet}>{t("source", sources.join(", "))}</p>
						</div>
					</li>
				);
			})}
		</ul>
	);
}

/** The value, its limit and where both are from go along as words: the backend has no reference for a check. */
function AskCheck(props: {
	readonly check: Check;
	readonly measures: Measures;
	readonly title: string;
	readonly text: string;
}) {
	const { check, measures, title, text } = props;
	const t = useWords();
	const a = useAiWords();
	const { id, dir } = measures.run;
	const lines = [
		a("textCheck", title, id),
		text,
		...check.held.map((one) => `${heldText(t, one)}. ${limitText(t, one, measures)}`),
		t("source", check.sources.join(", ")),
	];
	return <AskAi subject={{ kind: "run", run: { id, dir } }} text={lines.filter(Boolean).join("\n")} title={title} />;
}

function levelWord({ id, level, held }: Check) {
	if (level === "none" && held.length > 0) return "limitUnknown";
	// Its value may well be beyond the threshold: that is when Raw stays.
	return id === "candidate" && level === "ok" ? "levelFollows" : LEVELS[level];
}
const LEVELS = { check: "levelCheck", ok: "levelOk", none: "levelNone" } as const;

const heldText = (t: Words, { name, value, unit }: Held) => `${t("heldName", name)}: ${amount(t, unit, value)}`;

function limitText(t: Words, { name, unit, limit, side, from }: Held, { limits }: Measures): string {
	// The run's own value of the parameter: what stopped the runner, or would have.
	const own = name === "pccStars" || name === "pccResidual" ? limits[name] : null;
	const run = own === null ? "" : ` ${t(name === "pccStars" ? "runMinimum" : "runStops", amount(t, unit, own))}`;
	if (limit === null) return `${t("limitUnknown")}.${run}`;
	const text = amount(t, unit, limit);
	// Beyond it, Raw stays: nothing is wrong with that.
	if (name === "candidateRatio") return t("limitCandidate", text);
	const param = name === "pccStars" || name === "pccResidual" ? LIMIT_PARAMS[name] : "";
	return `${t(side === "atMost" ? "limitAtMost" : "limitAtLeast", text, from, param)}.${run}`;
}

function amount(t: Words, unit: Held["unit"], value: number): string {
	if (unit === "px") return t("px", t("number", value, 2));
	if (unit === "percent") return `${t("number", value * 100, value < 0.001 ? 3 : 2)} %`;
	return t("number", value, unit === "stars" || unit === "phases" ? 0 : 3);
}

function wordsOf(
	t: Words,
	id: CheckId,
	{ measures, phases, against, stopped }: Shown,
): { title: string; text: string } {
	const { frameStats: frames } = measures;
	const number = (value: number | null, digits: number) =>
		value === null ? t("notMeasured") : t("number", value, digits);
	switch (id) {
		case "lost": {
			if (frames === null) return { title: t("checkLostNone"), text: "" };
			const range = lostRange(frames.groups);
			const lost = frames.total - frames.used;
			const width = (value: number | null) => {
				if (value === null) return t("notMeasured");
				const px = t("px", t("number", value, 2));
				return atCeiling(value) ? `${px} (${t("atCeiling")})` : px;
			};
			const { fwhm, background } = frames;
			const why = [
				reasonsWords(t, frames.groups, measures.limits.positionResidual),
				t(
					"checkMedians",
					`${width(fwhm.lost)} / ${width(fwhm.used)}`,
					`${number(background.lost, 2)} / ${number(background.used, 2)}`,
				),
			];
			return { title: t("checkLost", lost, frames.total, range), text: lost === 0 ? "" : why.join(" ") };
		}
		case "fwhm":
			return { title: t("checkFwhm"), text: t("ceilingWhy", t("number", FWHM_CEILING, 1)) };
		case "pcc": {
			const { pccStars, pccClipped, pccResidual } = measures;
			if (pccStars === null && pccResidual === null) return { title: "PCC", text: "" };
			const stars = (value: number | null) => (value === null ? t("notThere") : t("number", value, 0));
			const before = against.run?.measures ?? null;
			const text = [
				pccClipped === null ? "" : t("checkPccClipped", stars(pccClipped)),
				before === null || before.pccResidual === null
					? ""
					: t("checkPccAgainst", stars(before.pccStars), number(before.pccResidual, 3)),
			];
			return { title: t("checkPcc", stars(pccStars), number(pccResidual, 3)), text: text.filter(Boolean).join(" ") };
		}
		case "candidate": {
			if (measures.selected === null) return { title: t("selection"), text: "" };
			const [raw, multiband] = ["drizzle_raw", "drizzle_multiband"].map(
				(name) => candidateOf(measures, name)?.fwhm ?? null,
			);
			const px = (value: number | null | undefined) =>
				value == null ? t("notMeasured") : t("px", t("number", value, 2));
			return {
				title: `${t("selection")}: ${candidateName(t, measures.selected)}`,
				text: [
					t("checkCandidate", px(multiband), px(raw)),
					measures.reason === null ? "" : `${t("runnerSays")}: ${measures.reason}`,
				]
					.filter(Boolean)
					.join(" "),
			};
		}
		case "blurred": {
			const blurred = frames?.blurred ?? null;
			if (blurred === null) {
				return { title: t("checkBlurredNone"), text: atCeiling(frames?.fwhm.used) ? t("blurredCeiling") : "" };
			}
			const { limit, frames: count } = blurred;
			return {
				title: t("checkBlurred", t("number", limit, 2), t("number", count, 0)),
				text: t(
					"checkBlurredHow",
					t("number", LIMITS.blurredTimes, 2),
					number(frames?.fwhm.used ?? null, 2),
					atCeiling(limit) ? t("number", limit, 2) : undefined,
				),
			};
		}
		case "phases": {
			const failed = failedPhases(phases).map(({ name }) => name);
			if (stopped) {
				const off = brokenOffPhases(phases).map(({ name }) => name);
				const erred = failed.filter((name) => !off.includes(name));
				return {
					title: t("checkPhasesStopped", erred.length, phases.length),
					text: [
						erred.length === 0 ? "" : `${erred.join(", ")}.`,
						off.length === 0 ? "" : t("checkPhasesOff", off.join(", ")),
					]
						.filter(Boolean)
						.join(" "),
				};
			}
			return { title: t("checkPhases", failed.length, phases.length), text: failed.join(", ") };
		}
	}
}
