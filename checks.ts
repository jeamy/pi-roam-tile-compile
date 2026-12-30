// The checks of a run: fixed rules that hold a measured value against a limit. Each says where its limit is from, and
// none says why a value is as it is. No clock, no page, no backend: the same measures always give the same answers.
import type { Candidate, Measures, Phase } from "./contract.ts";

/** The plugin's own limits, all of them: no file of a run holds them. The README's table names them too. */
export const LIMITS = {
	/** Share of the frames left out. */
	lostShare: 0.1,
	/**
	 * A used frame counts as blurred above this many times the median FWHM of the run's used frames, or above
	 * `FWHM_UNSURE` where that is less.
	 */
	blurredTimes: 1.5,
	/** Share of the used frames' weight (`g_eff`) that blurred ones hold. */
	blurredShare: 0.01,
	/** Phases with an error or broken off, of a stopped run those with an error alone. */
	failedPhases: 0,
} as const;

/**
 * The widest a star can be measured, in px. The runner takes the second moments of a cut-out of 21 x 21 px around it as
 * the FWHM of a Gaussian: one filled evenly, without a star's profile, gives this much. A value close to it is no width.
 */
const WINDOW_PX = 21;
export const FWHM_CEILING = 2 * Math.sqrt(2 * Math.LN2) * Math.sqrt((WINDOW_PX ** 2 - 1) / 12);
/** From here on a measured FWHM counts as at that ceiling. */
export const FWHM_UNSURE = 0.95 * FWHM_CEILING;
export const atCeiling = (fwhm: number | null | undefined): boolean => fwhm != null && fwhm >= FWHM_UNSURE;

/** The parameters whose defaults are limits: the defaults are the backend's, read as it has them now. */
export const LIMIT_PARAMS = { pccStars: "pcc.min_stars", pccResidual: "pcc.max_residual_rms" } as const;
/** Their values, null when the backend doesn't tell them. */
export type Defaults = { readonly [K in keyof typeof LIMIT_PARAMS]: number | null };
export const NO_DEFAULTS: Defaults = { pccStars: null, pccResidual: null };

/** `none`: there is nothing to hold against a limit, or no limit. */
export type Level = "check" | "ok" | "none";

export type CheckId = "lost" | "fwhm" | "pcc" | "candidate" | "blurred" | "phases";

/** A value held against its limit. */
export type Held = {
	readonly name:
		| "lostShare"
		| "fwhmMedian"
		| "pccStars"
		| "pccResidual"
		| "candidateRatio"
		| "blurredShare"
		| "failedPhases"
		| "erredPhases";
	readonly value: number;
	readonly unit: "px" | "percent" | "ratio" | "stars" | "number" | "phases";
	/** Null when it could not be read. */
	readonly limit: number | null;
	readonly side: "atMost" | "atLeast";
	/** The plugin's own limit, one of the run's config, or the backend's default of a parameter. */
	readonly from: "plugin" | "config" | "default";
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

const DEFAULTS = "/api/config/defaults";

export type Checked = {
	readonly measures: Measures;
	readonly phases: readonly Phase[];
	readonly defaults: Defaults;
	/** Someone stopped the run, and that is proven: what it broke off is no fault. */
	readonly stopped?: boolean;
};

/** The checks in a fixed order. */
export function checksOf({ measures, phases, defaults, stopped = false }: Checked): Check[] {
	return [
		lost(measures),
		...ceiling(measures),
		pcc(measures, defaults),
		candidate(measures),
		blurred(measures),
		failed(phases, stopped),
	];
}

/** How many of `checks` have a value beyond its limit. */
export const beyondLimit = (checks: readonly Check[]): number => checks.filter(({ level }) => level === "check").length;

type Limit = Pick<Held, "limit" | "side" | "from">;
const plugin = (limit: number): Limit => ({ limit, side: "atMost", from: "plugin" });

/** `value` held against `limit`, nothing when there is no value. */
function hold(name: Held["name"], unit: Held["unit"], value: number | null, { limit, side, from }: Limit): Held[] {
	if (value === null) return [];
	const beyond = limit !== null && (side === "atMost" ? value > limit : value < limit);
	return [{ name, value, unit, limit, side, from, beyond }];
}

function judged(id: CheckId, held: readonly Held[], sources: readonly string[]): Check {
	if (held.some(({ beyond }) => beyond)) return { id, level: "check", held, sources };
	const whole = held.length > 0 && held.every(({ limit }) => limit !== null);
	return { id, level: whole ? "ok" : "none", held, sources };
}

function lost({ frameStats: frames }: Measures): Check {
	const share = frames === null || frames.total === 0 ? null : (frames.total - frames.used) / frames.total;
	const sources = [SAMPLING, REGISTRATION, METRICS, CONFIG];
	return judged("lost", hold("lostShare", "percent", share, plugin(LIMITS.lostShare)), sources);
}

/** Only there when the used frames' median says nothing of their stars. */
function ceiling({ frameStats }: Measures): Check[] {
	const median = frameStats?.fwhm.used ?? null;
	if (!atCeiling(median)) return [];
	const held = hold("fwhmMedian", "px", median, plugin(FWHM_UNSURE)).map((one) => ({ ...one, beyond: true }));
	return [judged("fwhm", held, [METRICS, SAMPLING])];
}

function pcc({ pccStars, pccResidual }: Measures, defaults: Defaults): Check {
	return judged(
		"pcc",
		[
			...hold("pccStars", "stars", pccStars, { limit: defaults.pccStars, side: "atLeast", from: "default" }),
			...hold("pccResidual", "number", pccResidual, {
				limit: defaults.pccResidual,
				side: "atMost",
				from: "default",
			}),
		],
		[EVENTS, DEFAULTS, CONFIG],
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
	const held =
		limits.fwhmRatio === null
			? []
			: hold("candidateRatio", "ratio", candidateRatio(measures), {
					limit: limits.fwhmRatio,
					side: "atMost",
					from: "config",
				});
	const sources = [DRIZZLE, CONFIG];
	if (selected === "drizzle_uniform") return { id: "candidate", level: "check", held, sources };
	if (selected === null || held.length === 0) return { id: "candidate", level: "none", held, sources };
	const within = !held.some(({ beyond }) => beyond);
	return { id: "candidate", level: within === (selected === "drizzle_multiband") ? "ok" : "check", held, sources };
}

function blurred({ frameStats: frames }: Measures): Check {
	const share = frames?.blurred?.share ?? null;
	return judged("blurred", hold("blurredShare", "percent", share, plugin(LIMITS.blurredShare)), [
		WEIGHTS,
		METRICS,
		SAMPLING,
	]);
}

/** A phase that ended otherwise than well. One that waits, runs or was left out is none. */
export const failedPhases = (phases: readonly Phase[]): Phase[] =>
	phases.filter(({ status }) => !["ok", "done", "completed", "skipped", "pending", "running"].includes(status));

/** Of them, those a stop broke off. */
export const brokenOffPhases = (phases: readonly Phase[]): Phase[] =>
	phases.filter(({ status }) => status === "aborted");

function failed(phases: readonly Phase[], stopped: boolean): Check {
	if (stopped) {
		const erred = failedPhases(phases).length - brokenOffPhases(phases).length;
		return judged("phases", hold("erredPhases", "phases", erred, plugin(LIMITS.failedPhases)), [EVENTS]);
	}
	const bad = failedPhases(phases).length;
	const open = phases.length === 0 || phases.some(({ status }) => status === "pending" || status === "running");
	// While phases are still to come, none with an error so far says nothing of the run.
	if (bad === 0 && open) return judged("phases", [], [EVENTS]);
	return judged("phases", hold("failedPhases", "phases", bad, plugin(LIMITS.failedPhases)), [EVENTS]);
}
