// How the parameters are found: the few worth a look each time, groups by the first part of their path, a search over
// everything said about them, and those the chosen background method doesn't use.
import type { HelpText } from "../contract.ts";
import type { Param } from "./catalog.ts";

/** Those the small tile shows. One the backend doesn't have is left out. */
export const KEY_PARAMS: readonly string[] = [
	"registration.star_topk",
	"registration.reject_cc_min_abs",
	"bge.method",
	"pcc.k_max",
	"hypermetric_stretch.target_bg",
	"calibration.sensor_pattern.enabled",
];

export const groupOf = (path: string): string => path.split(".")[0]!;

/** The parameters `query` is in: each of its words in the name, the path, the help or the schema's description. */
export function search(
	params: readonly Param[],
	help: Readonly<Record<string, HelpText>>,
	query: string,
): readonly Param[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	const scored = params.flatMap((param) => {
		const text = help[param.path];
		const name = `${text?.label ?? ""} ${param.path}`.toLowerCase();
		const all = `${name} ${text?.short ?? ""} ${text?.detail ?? ""} ${param.description}`.toLowerCase();
		if (!words.every((word) => all.includes(word))) return [];
		return [{ param, named: words.every((word) => name.includes(word)) }];
	});
	// What is called so comes before what only mentions it.
	return [...scored.filter(({ named }) => named), ...scored.filter(({ named }) => !named)].map(({ param }) => param);
}

/** Parameters of the grid model alone; everything below `bge.autobge` is the other method's. */
const CLASSIC = [
	...["bge.fit.", "bge.grid.", "bge.mask.", "bge.autotune."],
	...["bge.sample_quantile", "bge.sample_estimator", "bge.min_sample_bg_value", "bge.min_tiles_per_cell"],
	...[
		"bge.min_valid_sample_fraction_for_apply",
		"bge.min_valid_samples_for_apply",
		"bge.tile_weight_lambda_structure",
	],
];

/** Whether `path` matters with the background method `method`, as tile_compile's own web page sorts them. */
export function isUsed(path: string, method: string): boolean {
	if (path.startsWith("bge.autobge.")) return method === "autobge";
	return method !== "autobge" || !CLASSIC.some((prefix) => path.startsWith(prefix));
}
