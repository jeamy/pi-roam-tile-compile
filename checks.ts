// The checks of a run: fixed rules that hold a measured value against a limit. Each says where its limit is from, and
// none says why a value is as it is. No clock, no page, no backend: the same measures always give the same answers.
import type { Candidate, Compared, Measures, Phase } from "./contract.ts";

/** The plugin's own limits. No file of a run holds them. */
export const LIMITS = {
	/** Share of the frames left out. */
	lostShare: 0.05,
	/** Median of the frames left out over the median of those used, for FWHM and background. */
	medianRatio: 1.5,
	/** Stars the colour calibration used. */
	pccStars: 10,
	/** PCC residual over the comparison run's. */
	pccRatio: 1.5,
	/** From this FWHM on, in px, a frame that was used counts as blurred. */
	blurredPx: 8,
	/** Share of the used frames' weight (`g_eff`) that blurred ones hold. */
	blurredShare: 0.01,
	/** Phases with an error. */
	failedPhases: 0,
} as const;

/** `none`: there is nothing to hold against a limit. */
export type Level = "check" | "ok" | "none";

export type CheckId = "lost" | "medians" | "pcc" | "candidate" | "blurred" | "phases";

/** A value held against its limit. `from`: the plugin's own limit, the run's config, or the comparison run. */
export type Held = {
	readonly name:
		| "lostShare"
		| "fwhmRatio"
		| "backgroundRatio"
		| "pccStars"
		| "pccResidual"
		| "pccRatio"
		| "candidateRatio"
		| "blurredShare"
		| "failedPhases";
	readonly value: number;
	readonly unit: "percent" | "ratio" | "stars" | "number" | "phases";
	readonly limit: number;
	readonly side: "atMost" | "atLeast";
	readonly from: "plugin" | "config";
	readonly beyond: boolean;
};

export type Check = {
	readonly id: CheckId;
	readonly level: Level;
	readonly held: readonly Held[];
	/** The files its values are from. */
	readonly sources: readonly string[];
};

const SAMPLING = "registration_sampling.json";
const REGISTRATION = "global_registration.json";
const METRICS = "global_metrics.json";
const DRIZZLE = "forward_drizzle.json";
const WEIGHTS = "source_quality_plan.json";
const EVENTS = "run_events.jsonl";
const CONFIG = "effective_config.json";

export type Checked = {
	readonly measures: Measures;
	readonly phases: readonly Phase[];
	/** The comparison run's measures. */
	readonly against: Compared["measures"];
};

/** The checks in a fixed order. */
export function checksOf({ measures, phases, against }: Checked): Check[] {
	return [
		lost(measures),
		medians(measures),
		pcc(measures, against),
		candidate(measures),
		blurred(measures),
		failed(phases),
	];
}

/** How many of `checks` have a value beyond its limit. */
export const beyondLimit = (checks: readonly Check[]): number => checks.filter(({ level }) => level === "check").length;

function atMost(
	name: Held["name"],
	value: number | null,
	unit: Held["unit"],
	limit: number | null,
	from: Held["from"] = "plugin",
): Held[] {
	if (value === null || limit === null) return [];
	return [{ name, value, unit, limit, side: "atMost", from, beyond: value > limit }];
}

function judged(id: CheckId, held: readonly Held[], sources: readonly string[]): Check {
	const level = held.length === 0 ? "none" : held.some(({ beyond }) => beyond) ? "check" : "ok";
	return { id, level, held, sources };
}

function lost({ frameStats: frames }: Measures): Check {
	const share = frames === null || frames.total === 0 ? null : (frames.total - frames.used) / frames.total;
	return judged("lost", atMost("lostShare", share, "percent", LIMITS.lostShare), [SAMPLING, REGISTRATION]);
}

function medians({ frameStats: frames }: Measures): Check {
	return judged(
		"medians",
		[
			...atMost("fwhmRatio", ratio(frames?.fwhm), "ratio", LIMITS.medianRatio),
			...atMost("backgroundRatio", ratio(frames?.background), "ratio", LIMITS.medianRatio),
		],
		[METRICS, SAMPLING],
	);
}

/** A background taken off by a dark can be 0 or less: then there is no ratio. */
function ratio(pair: { readonly lost: number | null; readonly used: number | null } | undefined): number | null {
	if (pair === undefined || pair.lost === null || pair.used === null || pair.lost <= 0 || pair.used <= 0) return null;
	return pair.lost / pair.used;
}

function pcc({ pccStars, pccResidual, limits }: Measures, against: Compared["measures"]): Check {
	const before = against?.pccResidual ?? null;
	const stars: Held[] =
		pccStars === null
			? []
			: [
					{
						...{ name: "pccStars", value: pccStars, unit: "stars", limit: LIMITS.pccStars },
						...{ side: "atLeast", from: "plugin", beyond: pccStars < LIMITS.pccStars },
					},
				];
	const residual = atMost("pccResidual", pccResidual, "number", limits.pccResidual, "config");
	return judged(
		"pcc",
		[
			...stars,
			...residual,
			...atMost(
				"pccRatio",
				pccResidual === null || before === null || before <= 0 ? null : pccResidual / before,
				"ratio",
				LIMITS.pccRatio,
			),
		],
		residual.length === 0 ? [EVENTS] : [EVENTS, CONFIG],
	);
}

export const candidateOf = ({ candidates }: Measures, name: string): Candidate | undefined =>
	candidates.find((one) => one.name === name);

/** Multiband's median FWHM over Raw's, null when one of them wasn't measured. */
export function candidateRatio(measures: Measures): number | null {
	const [raw, multiband] = ["drizzle_raw", "drizzle_multiband"].map(
		(name) => candidateOf(measures, name)?.fwhm ?? null,
	);
	return raw == null || multiband == null || raw <= 0 ? null : multiband / raw;
}

/**
 * The runner takes Multiband only when its FWHM is at most the config's share of Raw's, and all its other gates hold.
 * Worth a look is a choice this one limit alone doesn't give, and Uniform, which stands in when Raw was refused.
 */
function candidate(measures: Measures): Check {
	const { selected, limits } = measures;
	const held = atMost("candidateRatio", candidateRatio(measures), "ratio", limits.fwhmRatio, "config");
	const sources = [DRIZZLE, CONFIG];
	if (selected === "drizzle_uniform") return { id: "candidate", level: "check", held, sources };
	if (selected === null || held.length === 0) return { id: "candidate", level: "none", held, sources };
	const within = !held.some(({ beyond }) => beyond);
	return { id: "candidate", level: within === (selected === "drizzle_multiband") ? "ok" : "check", held, sources };
}

function blurred({ frameStats: frames }: Measures): Check {
	const share = frames?.blurred?.share ?? null;
	return judged("blurred", atMost("blurredShare", share, "percent", LIMITS.blurredShare), [
		WEIGHTS,
		METRICS,
		SAMPLING,
	]);
}

/** A phase that ended otherwise than well. One that waits, runs or was left out is none. */
export const failedPhases = (phases: readonly Phase[]): Phase[] =>
	phases.filter(({ status }) => !["ok", "done", "completed", "skipped", "pending", "running"].includes(status));

function failed(phases: readonly Phase[]): Check {
	const bad = failedPhases(phases).length;
	const open = phases.length === 0 || phases.some(({ status }) => status === "pending" || status === "running");
	// While phases are still to come, none with an error so far says nothing of the run.
	if (bad === 0 && open) return judged("phases", [], [EVENTS]);
	return judged("phases", atMost("failedPhases", bad, "phases", LIMITS.failedPhases), [EVENTS]);
}
