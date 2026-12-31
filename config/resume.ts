// Where a finished run can be entered again, and from where on a changed value has an effect. The table is of what
// tile_compile's runner reads in each phase, not of what it lets pass: it accepts changes to `registration` or
// `calibration` too, and then reuses the results made with the old values.
//
// References are to tile_compile at f943179f: `forward` is `tile_compile_cpp/apps/runner_forward_drizzle.cpp`,
// `downstream` is `apps/runner_downstream.cpp`, `scope` is `web_backend_cpp/src/services/pi/pi_resume_scope.cpp`.

/** The phases a run can be resumed from, the earliest first (`scope`, `resume_phases_latest_first`). */
export const ENTRIES = [
	"GLOBAL_QUALITY",
	"FORWARD_DRIZZLE",
	"ASTROMETRY",
	"BGE",
	"PCC",
	"HYPERMETRIC_STRETCH",
] as const;
export type Entry = (typeof ENTRIES)[number];
export const isEntry = (phase: string): phase is Entry => ENTRIES.some((entry) => entry === phase);
export const isEarlier = (a: Entry, b: Entry): boolean => ENTRIES.indexOf(a) < ENTRIES.indexOf(b);

/** Why a change needs a new run: resuming reuses what it would change, or the backend refuses it. */
export type Useless = "noEffect" | "notAllowed";
export type Effect = { readonly from: Entry } | { readonly useless: Useless };

/** A parameter's value as JSON before and after all changes, undefined where nobody knows it. */
export type Values = (path: string) => { readonly before: string | undefined; readonly after: string | undefined };

type Rule = {
	/** A parameter's path, or a section with `.*`. The first rule that fits counts. */
	readonly path: string;
	readonly from: Entry | ((values: Values) => Entry);
	/** Where the runner reads it. */
	readonly read: string;
};

const POST_PCC = '"post_pcc"';

/** Whether the config has the chroma denoising run (`downstream:1547-1550`). */
const chromaRuns = (values: Values, side: "before" | "after"): boolean => {
	const mode = values("chroma_denoise.mode")[side];
	return mode === '"auto"' || (mode !== '"off"' && values("chroma_denoise.enabled")[side] === "true");
};
/**
 * Whether switching it on needs what the luma pass changed, which the run before didn't keep: it keeps it only for the
 * stretch's parameters or where the chroma denoising already asks for it. Only a run through the background phase does.
 */
const lacksDelta = (values: Values): boolean =>
	!chromaRuns(values, "before") &&
	chromaRuns(values, "after") &&
	values("luma_denoise.enabled").after === "true" &&
	values("chroma_denoise.excess_from_pre_denoise").after !== "false" &&
	values("hypermetric_stretch.params_from_pre_denoise").before !== "true";

export const RULES: readonly Rule[] = [
	{
		path: "hypermetric_stretch.enabled",
		// An entry at the stretch is refused while it is off; PCC then ends without it.
		from: (values) => (values("hypermetric_stretch.enabled").after === "true" ? "HYPERMETRIC_STRETCH" : "PCC"),
		read: "downstream:1691, 2176",
	},
	{ path: "hypermetric_stretch.require_successful_pcc", from: "PCC", read: "downstream:1821, 1834" },
	// The state before denoising is kept only by a run through the denoising phases that was asked for it.
	{ path: "hypermetric_stretch.params_from_pre_denoise", from: "BGE", read: "downstream:1096, 1104, 1565-1630" },
	{ path: "hypermetric_stretch.*", from: "HYPERMETRIC_STRETCH", read: "downstream:1371-1480" },
	{ path: "annotation.*", from: "HYPERMETRIC_STRETCH", read: "downstream:1224-1358, 1397" },
	{ path: "pcc.*", from: "PCC", read: "downstream:1841-2160" },
	{ path: "chroma_denoise.excess_from_pre_denoise", from: "BGE", read: "downstream:1104, 1565-1630" },
	{
		path: "chroma_denoise.*",
		// The pass before the background is in the BGE result, which an entry at PCC reuses (`downstream:1790-1802`).
		from: (values) => {
			const { before, after } = values("chroma_denoise.apply_stage");
			return before === POST_PCC && after === POST_PCC && !lacksDelta(values) ? "PCC" : "BGE";
		},
		read: "downstream:1103-1105, 1554, 1606, 2045, 2058",
	},
	{ path: "luma_denoise.*", from: "BGE", read: "downstream:1576-1590" },
	{ path: "bge.*", from: "BGE", read: "downstream:846-1060" },
	{ path: "astrometry.*", from: "ASTROMETRY", read: "downstream:547-580, 1522" },
	{ path: "global_metrics.adaptive_weights", from: "GLOBAL_QUALITY", read: "forward:149" },
	{ path: "global_metrics.weight_exponent_scale", from: "GLOBAL_QUALITY", read: "forward:150" },
	{ path: "global_metrics.noise_variance_weighting", from: "GLOBAL_QUALITY", read: "forward:151" },
	{ path: "global_metrics.weights.*", from: "GLOBAL_QUALITY", read: "forward:142-147" },
	{ path: "global_metrics.clamp", from: "GLOBAL_QUALITY", read: "forward:148" },
	// These change how a phase computes, not what: they count from the last phase that reads them.
	{ path: "runtime_limits.hard_abort_hours", from: "HYPERMETRIC_STRETCH", read: "forward:1772" },
	{ path: "runtime_limits.parallel_workers", from: "BGE", read: "downstream:876" },
	{ path: "runtime_limits.memory_budget", from: "FORWARD_DRIZZLE", read: "forward:550" },
	{ path: "runtime_limits.acceleration_backend", from: "FORWARD_DRIZZLE", read: "forward:853, 876" },
];

/** Sections every entry refuses a change of (`scope`: in none of the sets). */
const REFUSED = new Set(["reconstruction"]);

const fits = (rule: string, path: string) => (rule.endsWith(".*") ? path.startsWith(rule.slice(0, -1)) : path === rule);

/** From where on a change at `path` has an effect. What no rule knows needs a new run. */
export function effectOf(path: string, values: Values): Effect {
	const rule = RULES.find((one) => fits(one.path, path));
	if (rule !== undefined) return { from: typeof rule.from === "string" ? rule.from : rule.from(values) };
	return { useless: REFUSED.has(path.split(".")[0]!) ? "notAllowed" : "noEffect" };
}

/** The latest phase from which on all of `effects` count, undefined without any. */
export function latestEntry(effects: readonly Effect[]): Entry | undefined {
	const from = effects.flatMap((effect) => ("from" in effect ? [effect.from] : []));
	return from.length === 0 ? undefined : from.reduce((a, b) => (isEarlier(b, a) ? b : a));
}

/** What runs from FORWARD_DRIZZLE on (`forward:818-1625`); a later entry begins later (`downstream:1521-1660`). */
const COURSE = [
	...["GLOBAL_QUALITY", "FORWARD_DRIZZLE", "MULTIBAND", "STACKING", "ASTROMETRY"],
	...["BGE", "PCC", "HYPERMETRIC_STRETCH"],
];
/** What the new config leaves out of a resume. */
export type Without = { readonly stretchOff?: boolean; readonly withoutBge?: boolean };

/** The phases that run again when a run is resumed from `entry`. */
export const rerunFrom = (entry: Entry, { stretchOff = false }: Without = {}): readonly string[] =>
	// downstream:2176: the stretch and its annotation are left out, and the old picture stays.
	COURSE.slice(COURSE.indexOf(entry)).filter((phase) => !(stretchOff && phase === "HYPERMETRIC_STRETCH"));

const CHANNELS = "_[RGBL]\\.fit";
/** The files each phase writes anew, by the entry it belongs to. `<…>` is the value of a parameter, below `outputs/`. */
const WRITTEN: Readonly<Record<Entry, readonly string[]>> = {
	// forward:827
	GLOBAL_QUALITY: ["artifacts/source_quality_plan\\.json"],
	// forward:893, 1123-1173, 1288-1315, 1561; runner_forward_output.cpp:200-240
	FORWARD_DRIZZLE: [
		`outputs/(?:reconstructed|forward_drizzle_(?:raw|uniform|multiband))${CHANNELS}`,
		"outputs/(?:stacked|stacked_rgb|stacked_rgb_solve|canvas_mask|effective_support|common_overlap_mask)\\.fits",
		"artifacts/forward_drizzle(?:_geometry_profile)?\\.json",
		"artifacts/(?:reconstruction_multiband|effective_support_native)\\.fits",
		"artifacts/forward_downstream_inputs\\.json",
		"artifacts/forward_drizzle_v2/.*",
	],
	// downstream:286, 641
	ASTROMETRY: ["artifacts/stacked_rgb\\.wcs"],
	// downstream:709-711, 1027, 226-270, 408, 1625
	BGE: [
		"outputs/stacked_rgb_bge(?:_linear)?\\.fits",
		`outputs/post_stack_denoise_delta${CHANNELS}`,
		"artifacts/(?:bge|luma_denoise|chroma_denoise|support_maps)\\.json",
		"artifacts/protection_mask_(?:luma|chroma)_post_stack_linear\\.fits",
	],
	// downstream:2070-2122
	PCC: [
		`outputs/(?:pcc|pcc_predenoise)${CHANNELS}`,
		"outputs/stacked_rgb_pcc\\.fits",
		"artifacts/(?:image_quality|chroma_denoise)\\.json",
		"artifacts/protection_mask_chroma_post_pcc\\.fits",
	],
	// downstream:1457-1465, 1302, 1358; post_run_star_shape.cpp:248
	HYPERMETRIC_STRETCH: [`outputs/hms${CHANNELS}`, "artifacts/(?:annotation|support_maps)\\.json"],
};
/** What every resume writes anew, also with the stretch off (forward:1763-1832, post_run_star_shape.cpp). */
const ALWAYS = "artifacts/(?:downstream_state|forward_drizzle_checkpoint|pi_post_run_star_shape)\\.json";
/** An entry at PCC runs the passes before the background itself where there is no background phase (downstream:1786-1806). */
const WITHOUT_BGE = [
	`outputs/post_stack_denoise_delta${CHANNELS}`,
	"artifacts/luma_denoise\\.json",
	"artifacts/protection_mask_(?:luma|chroma)_post_stack_linear\\.fits",
];

/**
 * The files of `files` a resume from `entry` replaces. `named`: the files whose names the config gives, relative to
 * `outputs/`.
 */
export function replacedFrom(
	entry: Entry,
	files: readonly string[],
	named: readonly string[],
	{ stretchOff = false, withoutBge = false }: Without = {},
): string[] {
	const entries = ENTRIES.slice(ENTRIES.indexOf(entry)).filter(
		(one) => !(stretchOff && one === "HYPERMETRIC_STRETCH"),
	);
	const patterns = [
		ALWAYS,
		...entries.flatMap((one) => WRITTEN[one]),
		...(withoutBge && entry === "PCC" ? WITHOUT_BGE : []),
	];
	const written = new RegExp(`^(?:${patterns.join("|")})$`);
	// The names the config gives are the stretch's and its annotation's.
	const own = new Set(stretchOff ? [] : named.map((name) => `outputs/${name}`));
	return files.filter((file) => written.test(file) || own.has(file));
}

/** What an entry reads that a run may lack, one of each (`forward:1743-1753`). The backend's dry run doesn't look. */
export function inputsOf(entry: Entry): readonly (readonly string[])[] {
	if (isEarlier(entry, "ASTROMETRY")) return [];
	const stacked = ["outputs/stacked_rgb.fits", "outputs/stacked_rgb_solve.fits"];
	return entry === "HYPERMETRIC_STRETCH" ? [stacked, ["outputs/stacked_rgb_pcc.fits"]] : [stacked];
}
