// The colour calibration's values: the backend's tool takes most of the config's `pcc.*` and one switch of its own. What is
// shown is what is sent: each value goes along, also where it is the config's.
import type { Param } from "../config/catalog.ts";

/** The parameters the tool takes, by their names in its call. `source` and the catalog's folder are among them. */
const TAKEN = [
	...["source", "siril_catalog_dir", "mag_limit", "mag_bright_limit", "min_stars", "sigma_clip", "radii_mode"],
	...["aperture_fwhm_mult", "annulus_inner_fwhm_mult", "annulus_outer_fwhm_mult", "min_aperture_px"],
	...["aperture_radius_px", "annulus_inner_px", "annulus_outer_px", "background_model"],
	...["max_condition_number", "max_residual_rms", "chroma_strength", "k_max"],
];
/** A switch of the tool alone: the config has none (`photometric_color_cal.hpp`). */
export const ATTENUATION: Param = {
	...{ path: "pcc.apply_attenuation", type: "boolean", fallback: "false", choices: [], min: null, max: null },
	...{ above: false, below: false, pattern: "", minItems: null, maxItems: null, itemsAreNumbers: false },
	description: "",
};

export const pccParams = (all: ReadonlyMap<string, Param>): Param[] => [
	...TAKEN.flatMap((name) => all.get(`pcc.${name}`) ?? []),
	ATTENUATION,
];

/** What is sent for `values`, as JSON by path. */
export function pccBody(values: Readonly<Record<string, string>>): Record<string, unknown> {
	const { "pcc.siril_catalog_dir": folder, ...others } = values;
	const taken = Object.entries(others).map(([path, json]) => [path.slice("pcc.".length), JSON.parse(json)]);
	const named = folder === undefined ? "" : String(JSON.parse(folder));
	// Named, the folder has to be there; without a name the backend takes its own.
	return { ...Object.fromEntries(taken), ...(named === "" ? {} : { catalog_dir: named }) };
}
