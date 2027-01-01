// What each phase does in a few words, beside the name the backend has for it.
const NAMES: Readonly<Record<string, readonly [en: string, de: string]>> = {
	SCAN_INPUT: ["Reading the frames", "Frames lesen"],
	CHANNEL_SPLIT: ["Parting the colours", "Farbkanäle trennen"],
	NORMALIZATION: ["Evening out the brightness", "Helligkeit abgleichen"],
	REGISTRATION: ["Aligning by the stars", "An den Sternen ausrichten"],
	NORMALIZED_CACHE: ["Writing the prepared frames", "Vorbereitete Frames speichern"],
	SAMPLING_GEOMETRY: ["Choosing the pixel grid", "Pixelraster festlegen"],
	COMMON_OVERLAP: ["Finding the shared field", "Gemeinsames Bildfeld suchen"],
	SOURCE_QUALITY_MAPS: ["Rating each part of a frame", "Güte je Bildstelle messen"],
	GLOBAL_QUALITY: ["Rating each frame", "Güte je Frame messen"],
	FORWARD_DRIZZLE: ["Combining the frames", "Frames zum Bild vereinen"],
	MULTIBAND: ["Blending coarse and fine", "Grobes und Feines mischen"],
	STACKING: ["Stacking", "Stapeln"],
	ASTROMETRY: ["Finding the place in the sky", "Ort am Himmel bestimmen"],
	BGE: ["Taking off the sky's glow", "Himmelshintergrund abziehen"],
	PCC: ["Setting the colours by stars", "Farben an Sternen eichen"],
	HYPERMETRIC_STRETCH: ["Stretching the brightness", "Helligkeit strecken"],
};

/** `""` for a phase nobody put into words yet. */
export const phaseLabel = (language: string, name: string): string =>
	Object.hasOwn(NAMES, name) ? NAMES[name]![language === "de" ? 1 : 0] : "";
