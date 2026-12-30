// Values for a kind of picture. The table is the one of tile_compile's own web page (its situation assistant), released
// by tile_compile's author under the MIT license for this plugin. The release covers this table alone: tile_compile's
// help texts and code are under its own license and stay out of this repository.
//
// A path the backend's schema doesn't have (any more) is left out where the values are used.

export type Situation = { readonly id: SituationId; readonly values: Readonly<Record<string, string>> };
export type SituationId =
	| "altaz"
	| "rotation"
	| "brightStars"
	| "fewFrames"
	| "gradient"
	| "dithered"
	| "lowSignal"
	| "wideField";

/** As typed: each is read and checked like a value from a person. */
export const SITUATIONS: readonly Situation[] = [
	{
		id: "altaz",
		values: {
			"registration.allow_rotation": "true",
			"registration.transform_model": "affine",
			"registration.star_topk": "180",
			"registration.reject_shift_px_min": "120",
			"registration.reject_shift_median_multiplier": "5.0",
		},
	},
	{
		id: "rotation",
		values: {
			"registration.engine": "robust_phase_ecc",
			"registration.allow_rotation": "true",
			"registration.transform_model": "affine",
			"registration.star_inlier_tol_px": "4.0",
			"registration.reject_cc_min_abs": "0.25",
		},
	},
	{
		id: "brightStars",
		values: {
			"pcc.mag_bright_limit": "6.0",
			"pcc.k_max": "2.4",
			"pcc.sigma_clip": "2.7",
			"bge.mask.star_dilate_px": "6",
		},
	},
	{ id: "fewFrames", values: { "reconstruction.drizzle.min_clip_contributors": "3" } },
	{
		id: "gradient",
		values: {
			"bge.method": "autobge",
			"bge.fit.method": "rbf",
			"bge.fit.rbf_lambda": "1e-2",
			"bge.sample_estimator": "quantile",
			"bge.sample_quantile": "0.15",
			"bge.structure_thresh_percentile": "0.8",
		},
	},
	{
		id: "dithered",
		values: { "registration.reject_shift_px_min": "50", "registration.star_inlier_tol_px": "5.0" },
	},
	{
		id: "lowSignal",
		values: {
			"registration.reject_cc_min_abs": "0.15",
			"registration.star_topk": "250",
			"reconstruction.quality.pyramid.snr_weight": "1.5",
		},
	},
	{
		id: "wideField",
		values: {
			"registration.transform_model": "affine",
			"registration.star_topk": "300",
			"bge.method": "autobge",
		},
	},
];

/** Below this many frames the backend's own web page calls them few. */
export const FEW_FRAMES = 50;
