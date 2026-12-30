// Whether a dark fits the lights: exposure, gain and sensor temperature, each within its tolerance.

export type Range = { readonly low: number; readonly high: number };
export type Tolerances = {
	/** `calibration.dark_match_exposure_tolerance_percent` */
	readonly exposurePercent: number;
	/** `calibration.dark_match_temp_tolerance_c`, in °C */
	readonly temperature: number;
};
/** The backend's defaults, for one whose schema lacks the two parameters. */
export const TOLERANCES: Tolerances = { exposurePercent: 5, temperature: 2 };
/** The backend matches gains within this. */
export const GAIN_TOLERANCE = 0.25;

/** Whether every value of `lights` is at most `tolerance` from `dark`. */
export function fitsWithin(lights: Range, dark: number, tolerance: number): boolean {
	// Rounding alone is no difference.
	const most = tolerance + 1e-9;
	return Math.abs(lights.low - dark) <= most && Math.abs(lights.high - dark) <= most;
}

/** The exposure's tolerance in seconds: a share of the lights' exposure. */
export const exposureTolerance = ({ low, high }: Range, percent: number): number =>
	(Math.abs(low + high) / 2) * (percent / 100);
