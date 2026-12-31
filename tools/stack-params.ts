// The raw stack's parameters. The backend tells their paths by group and the values it starts from, no types, no bounds and
// no help. Where the config has a parameter of the same path, that one's type and bounds count; the rest stands here, from
// tile_compile at f943179f (`src/preprocessing/contract.cpp`, `apps/runner_preprocess.cpp`).
import { type Fields, isFields, listOf, textOf } from "../backend/parse.ts";
import type { Param } from "../config/catalog.ts";

export type StackGroup = { readonly id: string; readonly paths: readonly string[] };
export type StackList = {
	readonly groups: readonly StackGroup[];
	readonly params: readonly Param[];
	/** Named by the backend, read by nobody: they aren't offered. */
	readonly ignored: readonly string[];
};

/** The runner reads these from no config, or never uses them. */
const IGNORED: ReadonlySet<string> = new Set([
	...["mono_mode", "hypermetric_stretch.require_successful_pcc"],
	...["report.detailed", "report.formats", "tile.star_min_count", "tile.star_soft_count"],
	"hypermetric_stretch.color_strategy",
]);

const words = (...choices: string[]) => ({
	type: "string" as const,
	choices: choices.map((one) => JSON.stringify(one)),
});
const whole = (min: number) => ({ type: "integer" as const, min });
const from = (min: number, max: number | null = null) => ({ type: "number" as const, min, max });
const over = (min: number) => ({ type: "number" as const, min, above: true });
const SHARE = from(0, 1);

const RULES: Readonly<Record<string, Partial<Param>>> = {
	input_mode: words("auto", "cfa_osc", "mono"),
	raw_formats: words("tile_compile"),
	cfa_mode: words("tile_compile"),

	registration_reference: words("best_quality"),
	"rejection.method": words("sigma", "median", "winsor"),
	"rejection.low": over(0),
	"rejection.high": over(0),
	"rejection.max_iters": whole(1),
	"rejection.min_fraction": SHARE,
	"quality_filter.mode": words("auto", "strict", "relaxed", "off"),
	"quality_filter.min_stars": whole(0),
	"quality_filter.max_fwhm_sigma": over(0),
	"quality_filter.max_eccentricity": SHARE,
	"quality_filter.min_correlation": SHARE,
	"quality_filter.manual_overrides": { type: "other" },
	"stacking.normalization": words("addscale", "background", "median", "none"),
	"stacking.weighting": words("quality", "uniform"),
	"stacking.cosmetic_correction_sigma": over(0),
	"stacking.per_frame_cosmetic_correction_sigma": over(0),
	"calibration.dark_match_exposure_tolerance_percent": from(0),
	"calibration.dark_match_temp_tolerance_c": from(0),
	"tile.size_factor": whole(1),
	"tile.min_size": whole(1),
	"tile.max_divisor": whole(1),
	"tile.overlap_fraction": from(0, 0.5),
	"hypermetric_stretch.mode": words("ready_to_use", "scientific"),
	"hypermetric_stretch.target_bg": from(0.05, 0.5),
	"hypermetric_stretch.protect_b": from(0.1),
	"hypermetric_stretch.convergence_power": from(1, 10),
	"hypermetric_stretch.log_d_mode": words("auto", "fixed"),
	"hypermetric_stretch.fixed_log_d": from(0, 7),
	"hypermetric_stretch.fixed_color_strategy": from(-1, 1),
	"hypermetric_stretch.color_grip": SHARE,
	"hypermetric_stretch.shadow_convergence": from(0),
	"hypermetric_stretch.linear_expansion": SHARE,
	"runtime_limits.parallel_workers": whole(1),
	"runtime_limits.memory_budget": whole(1),
	"runtime_limits.acceleration_backend": words(
		...["auto", "cpu", "opencv_cuda", "opencv_opencl", "opencl", "cuda", "metal"],
	),
};
/** The backend starts from no background extraction of its own. Told none, the runner takes the config's defaults but for these. */
const BACKGROUND: Readonly<Record<string, string>> = {
	"bge.method": '"classic"',
	"bge.min_valid_samples_for_apply": "16",
	"bge.min_valid_sample_fraction_for_apply": "0.1",
	"bge.grid.N_g": "32",
};

const PLAIN: Omit<Param, "path" | "type" | "fallback"> = {
	...{ choices: [], min: null, max: null, above: false, below: false, pattern: "" },
	...{ minItems: null, maxItems: null, itemsAreNumbers: false, description: "" },
};

/** The value at `path` in the backend's config, undefined when it has none. */
function valueAt(config: Fields, path: string): unknown {
	let at: unknown = config;
	for (const key of path.split(".")) at = isFields(at) && Object.hasOwn(at, key) ? at[key] : undefined;
	return at;
}
function typeOf(value: unknown): Param["type"] {
	if (Array.isArray(value)) return "array";
	return typeof value === "boolean" || typeof value === "number" || typeof value === "string"
		? (typeof value as "boolean" | "number" | "string")
		: "other";
}

/** The parameters in the backend's groups, each in the first that names it. */
export function stackParams(answer: Fields, known: ReadonlyMap<string, Param>): StackList {
	const config = isFields(answer.config) ? answer.config : {};
	const params = new Map<string, Param>();
	const ignored: string[] = [];
	const groups = listOf(answer.groups).flatMap((item): StackGroup[] => {
		if (!isFields(item)) return [];
		const paths = listOf(item.paths)
			.map((path) => textOf(path, 300))
			.filter((path) => /^[A-Za-z_][\w.]*$/.test(path) && !params.has(path) && !path.includes("__proto__"));
		const taken = paths.filter((path) => {
			if (IGNORED.has(path)) {
				ignored.push(path);
				return false;
			}
			const value = valueAt(config, path);
			const same = known.get(path);
			const rule = RULES[path];
			if (value === undefined && same === undefined && rule === undefined) return false;
			const told = value === undefined ? undefined : JSON.stringify(value);
			const fallback = told ?? BACKGROUND[path] ?? same?.fallback ?? "{}";
			params.set(path, {
				...{ ...PLAIN, type: typeOf(value), ...same, ...rule },
				...{ path, fallback: rule?.type === "other" && fallback === "null" ? "{}" : fallback },
			});
			return true;
		});
		return taken.length === 0 ? [] : [{ id: textOf(item.id, 80), paths: taken }];
	});
	return { groups, params: [...params.values()], ignored };
}

type Config = { [key: string]: unknown };
function put(config: Config, path: string, value: unknown): void {
	const keys = path.split(".");
	let at = config;
	for (const key of keys.slice(0, -1)) {
		if (!isFields(at[key])) at[key] = {};
		at = at[key] as Config;
	}
	at[keys.at(-1)!] = value;
}

const KINDS = [
	{
		use: "calibration.use_bias",
		files: ["bias_dir", "calibration.bias_master"],
		master: ["calibration.bias_use_master"],
	},
	{
		use: "calibration.use_dark",
		files: ["darks_dir", "calibration.dark_master"],
		master: ["calibration.dark_use_master"],
	},
	{
		use: "calibration.use_flat",
		files: ["flats_dir", "calibration.flat_master", "darkflats_dir", "calibration.darkflat_master"],
		master: ["calibration.flat_use_master", "calibration.darkflat_use_master"],
	},
] as const;
/** Each kind's folder, its master, and the switch between the two. */
const SOURCES = [
	["bias_dir", "calibration.bias_master", "calibration.bias_use_master"],
	["darks_dir", "calibration.dark_master", "calibration.dark_use_master"],
	["flats_dir", "calibration.flat_master", "calibration.flat_use_master"],
	["darkflats_dir", "calibration.darkflat_master", "calibration.darkflat_use_master"],
] as const;

/**
 * The config a raw stack is started with, over what the backend starts from, and what is to be known of it. The runner
 * calibrates with whatever folder is named, whether its switch is on or not, and takes a master before any folder: so what
 * a switch leaves out isn't named.
 */
export function stackConfig(
	base: Fields,
	list: StackList,
	set: Readonly<Record<string, string>>,
): { readonly config: Fields; readonly unused: readonly string[] } {
	const config = structuredClone(base) as Config;
	const at = (path: string): unknown =>
		JSON.parse(set[path] ?? list.params.find((param) => param.path === path)?.fallback ?? "null");
	// One value of the background extraction makes the runner read all of them from here.
	const withBackground = Object.keys(set).some((path) => path.startsWith("bge."));
	for (const { path } of list.params) {
		if (path.startsWith("bge.") ? withBackground : path in set) put(config, path, at(path));
	}
	const unused = new Set<string>();
	const leaveOut = (path: string) => {
		if (at(path) !== "" && at(path) !== null) unused.add(path);
		put(config, path, "");
	};
	for (const { use, files, master } of KINDS) {
		if (at(use) === true) continue;
		for (const path of files) leaveOut(path);
		for (const path of master) put(config, path, false);
	}
	for (const [folder, master, usesMaster] of SOURCES) leaveOut(at(usesMaster) === true ? folder : master);
	return { config, unused: [...unused] };
}

/** What the runner itself calls its pictures: the stretched one would take the place of one of them. */
const OWN_NAMES: ReadonlySet<string> = new Set([
	...["stacked_linear.fits", "stacked_rgb.fits", "stacked_rgb_bge.fits", "stacked_rgb_pcc.fits"],
	...["canvas_mask.fits", "common_overlap_mask.fits", "hms_r.fit", "hms_g.fit", "hms_b.fit"],
]);

/** What the backend or the runner would refuse, or would do elsewhere than in the new folder. */
export function stackObstacles(config: Fields): readonly { readonly code: string; readonly what: string }[] {
	const text = (path: string) => textOf(valueAt(config, path), 4096);
	const on = (path: string) => valueAt(config, path) === true;
	const found: { code: string; what: string }[] = [];
	for (const [kind, folder, master] of [
		["bias", "bias_dir", "bias"],
		["dark", "darks_dir", "dark"],
		["flat", "flats_dir", "flat"],
	] as const) {
		if (!on(`calibration.use_${kind}`)) continue;
		const needed = on(`calibration.${master}_use_master`) ? `calibration.${master}_master` : folder;
		if (text(needed) === "") found.push({ code: "noCalibration", what: needed });
	}
	if (on("calibration.darkflat_use_master") && text("calibration.darkflat_master") === "") {
		found.push({ code: "noCalibration", what: "calibration.darkflat_master" });
	}
	if (on("postprocess.pcc") && !on("postprocess.astrometry")) found.push({ code: "pccNeedsAstrometry", what: "" });
	// An older runner follows a path here, out of the run's folder; since tile_compile 63a3d1e7 the backend refuses it.
	const output = text("hypermetric_stretch.output_rgb");
	if (!/^[^\\/:]+\.(fits?|fts)$/i.test(output)) found.push({ code: "noPlainName", what: output });
	else if (OWN_NAMES.has(output.toLowerCase())) found.push({ code: "takenName", what: output });
	return found;
}

/** The paths of the lights and of all that calibrates them. */
export const INPUT_PATHS: readonly string[] = ["lights_dir", ...KINDS.flatMap(({ files }) => files)];
/** The folders and files a config names for the lights and the calibration. */
export function stackInputs(config: Fields): readonly string[] {
	return INPUT_PATHS.map((path) => textOf(valueAt(config, path), 4096)).filter(Boolean);
}

/** A run's name as the backend writes it (`preprocessing_routes.cpp`). */
export function folderName(name: string): string {
	const plain = name.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^_+|_+$/g, "");
	return /^\.*$/.test(plain) ? "raw_stack" : plain;
}
/** The first name nobody has: `name_20301231`, then with a number behind it. */
export function freeName(name: string, day: Date, taken: ReadonlySet<string>): string {
	const two = (n: number) => String(n).padStart(2, "0");
	const first = `${folderName(name)}_${day.getFullYear()}${two(day.getMonth() + 1)}${two(day.getDate())}`;
	let free = first;
	for (let n = 2; taken.has(free); n += 1) free = `${first}_${n}`;
	return free;
}
