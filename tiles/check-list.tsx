// The checks as people read them: what was measured, the limit it is held against, where both are from.
import { Button } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import { type Check, type CheckId, candidateOf, failedPhases, type Held, LIMITS } from "../checks.ts";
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
	readonly onFrames: () => void;
	readonly onPhases: () => void;
};

/** The parameter a press on the colour calibration's check opens. */
const PCC_PARAM = "pcc.max_residual_rms";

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
		pcc: byPath.has(PCC_PARAM) && (
			<Button density="compact" hierarchy="secondary" onClick={() => open(PCC_PARAM)}>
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
				const { title, text } = wordsOf(t, id, props);
				return (
					<li data-check={id} data-level={level} key={id}>
						<i aria-hidden="true" />
						<div>
							<h4>
								{title} <span className={styles.level}>{t(LEVELS[level])}</span>
							</h4>
							{text !== "" && <p>{text}</p>}
							{level !== "none" && more[id]}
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
							{held.length === 0 && <NotYet />}
							{held.map((one) => (
								<p data-beyond={one.beyond && level === "check" ? "" : undefined} key={one.name}>
									<b>{heldText(t, one)}</b>
									<span className={shared.quiet}>{limitText(t, one)}</span>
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

const LEVELS = { check: "levelCheck", ok: "levelOk", none: "levelNone" } as const;

const heldText = (t: Words, { name, value, unit }: Held) => `${t("heldName", name)}: ${amount(t, unit, value)}`;

function limitText(t: Words, { name, unit, limit, side, from }: Held): string {
	const text = amount(t, unit, limit);
	// Beyond it, Raw stays: nothing is wrong with that.
	if (name === "candidateRatio") return t("limitCandidate", text);
	return t(side === "atMost" ? "limitAtMost" : "limitAtLeast", text, from);
}

function amount(t: Words, unit: Held["unit"], value: number): string {
	if (unit === "percent") return `${t("number", value * 100, value < 0.001 ? 3 : 2)} %`;
	return t("number", value, unit === "stars" || unit === "phases" ? 0 : 3);
}

function wordsOf(t: Words, id: CheckId, { measures, phases, against }: Shown): { title: string; text: string } {
	const { frameStats: frames } = measures;
	const number = (value: number | null, digits: number) =>
		value === null ? t("notMeasured") : t("number", value, digits);
	switch (id) {
		case "lost": {
			if (frames === null) return { title: t("checkLostNone"), text: "" };
			const range = lostRange(frames.groups);
			const lost = frames.total - frames.used;
			return {
				title: t("checkLost", lost, frames.total, range),
				text: lost === 0 ? "" : reasonsWords(t, frames.groups, measures.limits.positionResidual),
			};
		}
		case "medians": {
			if (frames === null || frames.used === frames.total) return { title: t("checkMediansNone"), text: "" };
			const pair = ({ lost, used }: { readonly lost: number | null; readonly used: number | null }) =>
				`${number(lost, 2)} / ${number(used, 2)}`;
			return { title: t("checkMedians", pair(frames.fwhm), pair(frames.background)), text: "" };
		}
		case "pcc": {
			const { pccStars, pccMatched, pccResidual } = measures;
			if (pccStars === null && pccResidual === null) return { title: "PCC", text: "" };
			const before = against.run?.measures ?? null;
			return {
				title: t(
					"checkPcc",
					number(pccStars, 0),
					pccMatched === null ? null : number(pccMatched, 0),
					number(pccResidual, 3),
				),
				text:
					before === null || before.pccResidual === null
						? ""
						: t("checkPccAgainst", number(before.pccStars, 0), number(before.pccResidual, 3)),
			};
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
			const limit = t("number", LIMITS.blurredPx, 1);
			const blurred = frames?.blurred ?? null;
			return { title: t("checkBlurred", limit, blurred === null ? null : t("number", blurred.frames, 0)), text: "" };
		}
		case "phases": {
			const failed = failedPhases(phases).map(({ name }) => name);
			return { title: t("checkPhases", failed.length, phases.length), text: failed.join(", ") };
		}
	}
}
