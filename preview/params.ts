// Which parameters the backend's two previews compute with, and where they fall short of the run itself. From
// tile_compile at f943179f: `web_backend_cpp/src/services/bge_preview_service.cpp` and `hme_preview_service.cpp`.
import type { PreviewKind } from "./model.ts";

type Limits = readonly [least: number, most: number];

const BGE = "bge.autobge.";
const HMS = "hypermetric_stretch.";
/** The parameters by kind, in the order they show, with the bounds of the preview where it has some. */
const TAKEN: Readonly<Record<PreviewKind, Readonly<Record<string, Limits | null>>>> = {
	// `make_config`
	bge: {
		num_sample_points: [0, 3000],
		poly_degree: [1, 6],
		rbf_smooth: [0, 10],
		patch_size: [3, 101],
		downsample_scale: [1, 8],
		border_margin: [0, 250],
		bright_exclusion_fraction: [0.01, 0.99],
		patch_estimator: null,
		stretch_mode: null,
		stretch_target_median: [0.01, 0.99],
		gradient_descent_max_iters: [1, 500],
		normalize_between_stages: null,
		apply_guards: null,
		mono_mode: null,
		random_seed: null,
	},
	// `create_hme_preview`
	hms: {
		target_bg: [0.05, 0.5],
		mode: null,
		log_d_mode: null,
		fixed_log_d: [0, 7],
		protect_b: [0.1, 15],
		convergence_power: [1, 10],
		highlight_ceiling_percentile: [90, 100],
		linear_expansion: [0, 1],
		shadow_convergence: [0, 3],
		color_grip: [0, 1],
		fixed_color_strategy: [-1, 1],
		sensor_profile: null,
		fallback_profile: null,
		adaptive_anchor: null,
		params_from_pre_denoise: null,
		"local_contrast.enabled": null,
		"local_contrast.strength": [0, 3],
		"local_contrast.radius_px": [1, 256],
		"local_contrast.local_noise_shrink": null,
		"local_contrast.detail_noise_k": [0.1, 10],
		"local_contrast.protect_highlights": null,
	},
};
/** Lists of points and areas on the picture: they are taken from the config as they are. */
const DRAWN = ["exclusion_polygons", "user_sample_points"] as const;

const prefixOf = (kind: PreviewKind) => (kind === "bge" ? BGE : HMS);
/** The parameters a preview can be tried with. `bge.method` decides whether there is one at all. */
export const pathsOf = (kind: PreviewKind): readonly string[] => [
	...(kind === "bge" ? ["bge.method"] : []),
	...Object.keys(TAKEN[kind]).map((key) => `${prefixOf(kind)}${key}`),
];
/** All the preview reads of a config. */
export const readsOf = (kind: PreviewKind): readonly string[] =>
	kind === "bge" ? [...pathsOf(kind), ...DRAWN.map((key) => `${BGE}${key}`)] : pathsOf(kind);

/** The preview's own bounds of a number, undefined where it has none. */
export function boundsOf(kind: PreviewKind, path: string): Limits | undefined {
	const key = path.startsWith(prefixOf(kind)) ? path.slice(prefixOf(kind).length) : "";
	return Object.hasOwn(TAKEN[kind], key) ? (TAKEN[kind][key] ?? undefined) : undefined;
}

/** The values beyond what the preview takes, which the run may well take. */
export function beyondOf(kind: PreviewKind, value: (path: string) => string | undefined) {
	return pathsOf(kind).flatMap((path) => {
		const bounds = boundsOf(kind, path);
		const json = value(path);
		if (bounds === undefined || json === undefined || isWithin(bounds, Number(JSON.parse(json)))) return [];
		return [{ path, name: path.split(".").at(-1)!, least: bounds[0], most: bounds[1] }];
	});
}
export const isWithin = ([least, most]: Limits, value: number): boolean => value >= least && value <= most;

/** The preview a parameter shows its effect in, undefined for one that has none there. */
export function previewOf(path: string): PreviewKind | undefined {
	return (["bge", "hms"] as const).find((kind) => pathsOf(kind).includes(path));
}

/** The body the backend takes, of values as JSON by path. */
export function bodyOf(kind: PreviewKind, values: Readonly<Record<string, string>>): Record<string, unknown> {
	const params: Record<string, unknown> = {};
	const put = (keys: readonly string[], value: unknown) => {
		let at = params;
		for (const key of keys.slice(0, -1)) {
			at[key] ??= {};
			at = at[key] as Record<string, unknown>;
		}
		at[keys.at(-1)!] = value;
	};
	for (const key of Object.keys(TAKEN[kind])) {
		const json = values[`${prefixOf(kind)}${key}`];
		if (json !== undefined) put(key.split("."), JSON.parse(json));
	}
	if (kind === "hms") return { params };
	const list = (key: (typeof DRAWN)[number]): unknown => pairs(JSON.parse(values[`${BGE}${key}`] ?? "[]") ?? []);
	return { params, exclusion_polygons: list("exclusion_polygons"), manual_sample_points: list("user_sample_points") };
}

/**
 * A point the config writes as `{x, y}` as the pair `[x, y]`: the runner takes both, the preview the pair alone, and it
 * skips a place written the other way without a word.
 */
function pairs(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(pairs);
	if (typeof value !== "object" || value === null || !("x" in value) || !("y" in value)) return value;
	return [value.x, value.y];
}

/** Why there is nothing to look at with these values: the run wouldn't take this way. */
export type Without = "method" | "off";
export function withoutPreview(kind: PreviewKind, value: (path: string) => string | undefined): Without | undefined {
	if (kind === "hms") return value("hypermetric_stretch.enabled") === "false" ? "off" : undefined;
	return ['"autobge"', '"auto"'].includes(value("bge.method") ?? "") ? undefined : "method";
}

/** What the run does and the preview doesn't, with these values. `size` always: it computes a smaller picture. */
export type Short = "size" | "auto" | "denoise" | "colorCast";
export function shortOf(kind: PreviewKind, value: (path: string) => string | undefined): Short[] {
	if (kind === "hms") {
		return [
			"size",
			...(value("hypermetric_stretch.color_cast_correction.enabled") === "true" ? ["colorCast" as const] : []),
		];
	}
	// Luma and the first chroma pass come before the background in the run.
	const mode = value("chroma_denoise.mode");
	const chroma = mode === '"auto"' || (mode !== '"off"' && value("chroma_denoise.enabled") === "true");
	const early = chroma && value("chroma_denoise.apply_stage") === '"post_stack_linear"';
	const denoises = value("luma_denoise.enabled") === "true" || early;
	return [
		"size",
		...(value("bge.method") === '"auto"' ? ["auto" as const] : []),
		...(denoises ? ["denoise" as const] : []),
	];
}
