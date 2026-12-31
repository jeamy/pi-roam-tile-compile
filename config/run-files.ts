// Which files of a run's folder a run makes itself, by the names the runner and the backend write. What isn't here may be
// someone's own, and is named before it is deleted with the run: a name too few asks for one look more, no harm.

const JSONS = [
	...["acceleration_context", "annotation", "artifacts_manifest", "bge", "chroma_denoise", "config_migration"],
	...["cosmetic_correction", "dark_scale", "downstream_state", "effective_config", "forward_common_overlap"],
	...[
		"forward_downstream_inputs",
		"forward_drizzle",
		"forward_drizzle_checkpoint",
		"forward_drizzle_geometry_profile",
	],
	...["global_metrics", "global_registration", "image_quality", "luma_denoise", "normalization", "path_check"],
	...["photometric_scale", "pi_outcome_recorded", "pi_post_run_star_shape", "pi_run_provenance", "pi_run_quality"],
	...["registration_sampling", "run_provenance", "run_start_config_claim", "sampling_geometry", "sensor_pattern"],
	...["source_quality_plan", "static_defect_map", "stats", "support_maps", "tile_grid", "validation"],
];
const OWN = new RegExp(
	`^(?:${[
		"config\\.yaml",
		"\\.config\\.yaml\\.pending",
		"\\.run_start_config_claim\\.lock",
		"(?:logs/)?(?:run_)?events\\.jsonl",
		`artifacts/(?:${JSONS.join("|")})\\.json`,
		"artifacts/\\.run_start_config_claim\\.json\\.pending",
		"artifacts/(?:events\\.jsonl|report\\.html|stacked_rgb\\.wcs|static_defect_map\\.bin)",
		"artifacts/config_revisions/(?:index\\.json|run_cfg_[\\dTZ]+(?:_\\d+)?\\.yaml)",
		"artifacts/(?:effective_support_native|reconstruction_multiband)\\.fits",
		"artifacts/sampling_geometry_\\w+_mask\\.fits",
		"artifacts/sensor_pattern_seg\\d+\\.fits",
		"artifacts/protection_mask_\\w+\\.fits",
		"artifacts/forward_drizzle_geometry/(?:current\\.json|generation-[\\da-f-]+/(?:manifest\\.json|v\\d+_f\\d+\\.(?:leaves|rows)))",
		"artifacts/forward_drizzle_v2/(?:current\\.json|\\w+-\\d+-\\d+/(?:(?:checkpoint|commit|plan)\\.json|band-\\d+(?:\\.profiles)?\\.bin))",
		"artifacts/preprocess/preprocessing_registration\\.json",
		"artifacts/preprocessing_report\\.(?:html|json|md)",
		"cache/normalized_frames/(?:\\d+\\.raw|normalized_source_manifest\\.json)",
		"cache/source_quality_maps/(?:metadata|source_quality_metrics-v\\d+)\\.json",
		"cache/source_quality_maps/\\w+/source_quality_\\w+\\.bin",
		"outputs/calibrated/cal_\\d+\\.(?:fit|ini)",
		"outputs/(?:forward_drizzle_(?:raw|uniform|multiband)|hms|pcc|pcc_predenoise|post_stack_denoise_delta|reconstructed)_[RGBL]\\.fit",
		"outputs/(?:canvas_mask|common_overlap_mask|effective_support)\\.fits",
		"outputs/stacked(?:_rgb(?:_(?:bge|bge_linear|hms|pcc|solve))?)?\\.fits",
	].join("|")})$`,
);

/** Those of `paths` a run doesn't make itself. `named`: the outputs whose names its config gives, below `outputs/`. */
export function foreignAmong(paths: readonly string[], named: readonly string[]): string[] {
	const own = new Set(named.map((name) => `outputs/${name}`));
	return paths.filter((path) => !OWN.test(path) && !own.has(path));
}
