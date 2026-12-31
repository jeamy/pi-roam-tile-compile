// A made-up config for the made-up backend: a schema with a few parameters under names the situations use, a file with
// comments, a preset and help texts. Every description is invented.
import { createHash } from "node:crypto";

export const SCHEMA = {
	properties: {
		data: {
			properties: {
				color_mode: { type: "string", enum: ["OSC", "MONO"], default: "OSC", description: "An invented mode." },
				bayer_pattern: { type: "string", default: "auto", description: "An invented pattern." },
			},
		},
		registration: {
			properties: {
				star_topk: { type: "integer", minimum: 3, default: 150, description: "An invented number of stars." },
				transform_model: { type: "string", enum: ["similarity", "affine"], default: "similarity" },
				reject_cc_min_abs: { type: "number", minimum: 0, maximum: 1, default: 0.25 },
				allow_rotation: { type: "boolean", default: false },
				clamp: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2, default: [-3, 3] },
			},
		},
		bge: {
			properties: {
				method: { type: "string", enum: ["none", "classic", "autobge", "auto"], default: "none" },
				sample_quantile: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 1, default: 0.2 },
				autobge: { properties: { patch_size: { type: "integer", minimum: 1, default: 25 } } },
			},
		},
		pcc: { properties: { k_max: { type: "number", exclusiveMinimum: 0, default: 3.2 } } },
		reconstruction: {
			properties: {
				drizzle: { properties: { min_clip_contributors: { type: "integer", minimum: 1, default: 5 } } },
			},
		},
		calibration: {
			properties: {
				use_bias: { type: "boolean", default: false },
				use_dark: { type: "boolean", default: false },
				use_flat: { type: "boolean", default: false },
				bias_dir: { type: "string", default: "" },
				darks_dir: { type: "string", default: "" },
				flats_dir: { type: "string", default: "" },
				bias_master: { type: "string", default: "" },
				dark_master: { type: "string", default: "" },
				flat_master: { type: "string", default: "" },
				bias_use_master: { type: "boolean", default: false },
				dark_use_master: { type: "boolean", default: false },
				flat_use_master: { type: "boolean", default: false },
				dark_scale: { type: "boolean", default: false },
				dark_auto_select: { type: "boolean", default: true },
				dark_match_use_temp: { type: "boolean", default: false },
				dark_match_exposure_tolerance_percent: { type: "number", minimum: 0, default: 5 },
				dark_match_temp_tolerance_c: { type: "number", minimum: 0, default: 2 },
			},
		},
	},
};

/** With the parameters of the last phase, for resuming a run from there. */
export const RESUME_SCHEMA = {
	properties: {
		...SCHEMA.properties,
		bge: {
			properties: {
				...SCHEMA.properties.bge.properties,
				autobge: {
					properties: {
						patch_size: { type: "integer", minimum: 3, maximum: 101, default: 35 },
						poly_degree: { type: "integer", minimum: 1, maximum: 6, default: 2 },
						rbf_smooth: { type: "number", minimum: 0, maximum: 10, default: 2 },
						exclusion_polygons: { type: "array", default: [] },
						user_sample_points: { type: "array", default: [] },
					},
				},
			},
		},
		astrometry: {
			properties: {
				astap_bin: { type: "string", default: "" },
				astap_data_dir: { type: "string", default: "" },
			},
		},
		hypermetric_stretch: {
			properties: {
				enabled: { type: "boolean", default: true },
				target_bg: { type: "number", minimum: 0, maximum: 1, default: 0.1 },
				output_rgb: { type: "string", default: "stacked_rgb_hms.fits" },
				mode: { type: "string", enum: ["ready_to_use", "scientific"], default: "ready_to_use" },
				protect_b: { type: "number", minimum: 0, default: 6 },
				local_contrast: { properties: { strength: { type: "number", minimum: 0, maximum: 3, default: 0.6 } } },
			},
		},
	},
};

/** With what the colour calibration's tool takes besides. */
export const TOOLS_SCHEMA = {
	properties: {
		...RESUME_SCHEMA.properties,
		pcc: {
			properties: {
				...SCHEMA.properties.pcc.properties,
				source: { type: "string", enum: ["auto", "siril", "vizier_gaia", "vizier_apass"], default: "auto" },
				siril_catalog_dir: { type: "string", default: "" },
				min_stars: { type: "integer", minimum: 3, default: 10 },
				sigma_clip: { type: "number", exclusiveMinimum: 0, default: 2.5 },
				highlight_knee: { type: "number", default: 0.85 },
			},
		},
	},
};

/** What the runner takes where the file says nothing: another value than the schema's in one place. */
export const DEFAULTS = { config: { pcc: { k_max: 3.5 } } };

export const CONFIG = `# An invented config
data:
  color_mode: OSC
registration:
  # the invented stars
  star_topk: 80   # few
  transform_model: affine
  reject_cc_min_abs: 2.5e-1
  legacy_key: 7
bge: { method: auto }
calibration:
  use_dark: false
  dark_master: ""
`;

export const PRESET = `# An invented preset
registration:
  star_topk: 200
  reject_cc_min_abs: 0.25
bge:
  method: autobge
  gone_key: 1
`;

export const HELP = {
	"param.registration.star_topk.label": "Invented stars",
	"param.registration.star_topk.short_help": "How many `invented` stars.",
	"param.registration.star_topk.explain": "A long **invented** text.\n\n<img src=x onerror=alert(1)>",
	"param.bge.method.label": "Invented background",
	"ui.other": "not a parameter",
};

export const sha = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
