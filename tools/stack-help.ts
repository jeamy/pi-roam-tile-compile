// What the raw stack's own parameters do, in this plugin's words: the backend has no help for them. Where the config has a
// parameter of the same path, the backend's text for that one is shown instead.
type Texts = Readonly<Record<string, string>>;

const EN: Texts = {
	lights_dir: "Folder with the raw frames to be stacked.",
	bias_dir: "Folder with bias frames. Used only while bias calibration is on.",
	darks_dir: "Folder with dark frames. Used only while dark calibration is on.",
	flats_dir: "Folder with flat frames. Used only while flat calibration is on.",
	darkflats_dir: "Folder with darks for the flats. Used only while flat calibration is on.",
	input_mode: "Kind of the frames: a colour camera's (cfa_osc) or monochrome ones. auto reads it from the headers.",
	raw_formats: "How raw files are read. There is one way.",
	bayer_pattern: "Bayer pattern of the camera, such as RGGB. auto reads it from the header.",
	cfa_mode: "How the colour filter array is processed. There is one way.",

	registration_reference: "Which frame the others are aligned to: the one with the best quality.",
	"calibration.darkflat_use_master": "Uses the master file for the flats' darks instead of their folder.",
	"calibration.darkflat_master": "Master file for the flats' darks.",
	"rejection.method": "How outliers are found among the values of a pixel over all frames.",
	"rejection.low": "Threshold for values that are too low, in standard deviations.",
	"rejection.high": "Threshold for values that are too high, in standard deviations.",
	"rejection.max_iters": "Largest number of passes of the outlier search.",
	"rejection.min_fraction": "Share of the frames that has to remain at each pixel.",
	"quality_filter.mode": "How strictly poor frames are left out before stacking. off keeps all of them.",
	"quality_filter.min_stars": "Fewest stars a frame has to show.",
	"quality_filter.max_fwhm_sigma":
		"Largest deviation of a frame's star width from the others, in standard deviations.",
	"quality_filter.max_eccentricity": "Largest eccentricity of the stars: 0 is round, 1 is a line.",
	"quality_filter.min_correlation": "Smallest correlation with the reference frame after alignment.",
	"quality_filter.manual_overrides":
		'Frames taken in or left out by hand, as JSON by file name or number: {"light_003.fits": false}.',
	"stacking.normalization": "How the frames' brightness is matched before they are combined.",
	"stacking.weighting": "Whether better frames count for more (quality) or all the same (uniform).",
	"stacking.cosmetic_correction": "Corrects hot and cold pixels in the stacked picture.",
	"stacking.cosmetic_correction_sigma": "Threshold for hot and cold pixels in the stack, in standard deviations.",
	"stacking.per_frame_cosmetic_correction": "Corrects hot and cold pixels in each frame before stacking.",
	"stacking.per_frame_cosmetic_correction_sigma":
		"Threshold for hot and cold pixels in a frame, in standard deviations.",
	"postprocess.astrometry": "Solves the stacked picture. PCC needs it.",
	"postprocess.bge": "Subtracts the background gradient.",
	"postprocess.pcc": "Calibrates the colours with catalog stars. Needs astrometry.",
	"postprocess.hypermetric_stretch": "Stretches the linear picture. Skipped when PCC did not succeed.",
	"tile.size_factor": "Size of the tiles the background is measured in, as a multiple of the star width.",
	"tile.min_size": "Smallest size of a tile, in pixels.",
	"tile.max_divisor": "Limits the size of a tile to this fraction of the picture's short edge.",
	"tile.overlap_fraction": "Share of a tile that overlaps its neighbours.",
};
const DE: Texts = {
	lights_dir: "Ordner mit den Rohbildern, die gestackt werden.",
	bias_dir: "Ordner mit Bias-Frames. Wird nur bei eingeschalteter Bias-Kalibrierung verwendet.",
	darks_dir: "Ordner mit Darks. Wird nur bei eingeschalteter Dark-Kalibrierung verwendet.",
	flats_dir: "Ordner mit Flats. Wird nur bei eingeschalteter Flat-Kalibrierung verwendet.",
	darkflats_dir: "Ordner mit Darks für die Flats. Wird nur bei eingeschalteter Flat-Kalibrierung verwendet.",
	input_mode: "Art der Bilder: Farbkamera (cfa_osc) oder monochrom. auto liest sie aus den Headern.",
	raw_formats: "Wie Rohdateien gelesen werden. Es gibt nur einen Weg.",
	bayer_pattern: "Bayer-Muster der Kamera, zum Beispiel RGGB. auto liest es aus dem Header.",
	cfa_mode: "Wie die Farbfiltermatrix verarbeitet wird. Es gibt nur einen Weg.",

	registration_reference: "An welchem Bild die übrigen ausgerichtet werden: an dem mit der besten Qualität.",
	"calibration.darkflat_use_master": "Verwendet für die Darks der Flats die Master-Datei statt des Ordners.",
	"calibration.darkflat_master": "Master-Datei für die Darks der Flats.",
	"rejection.method": "Wie unter den Werten eines Pixels über alle Bilder Ausreißer gefunden werden.",
	"rejection.low": "Schwelle für zu niedrige Werte, in Standardabweichungen.",
	"rejection.high": "Schwelle für zu hohe Werte, in Standardabweichungen.",
	"rejection.max_iters": "Größte Zahl der Durchgänge bei der Suche nach Ausreißern.",
	"rejection.min_fraction": "Anteil der Bilder, der an jedem Pixel übrig bleiben muss.",
	"quality_filter.mode": "Wie streng schlechte Bilder vor dem Stacken ausgelassen werden. off behält alle.",
	"quality_filter.min_stars": "Kleinste Zahl an Sternen, die ein Bild zeigen muss.",
	"quality_filter.max_fwhm_sigma":
		"Größte Abweichung der Sternbreite von den übrigen Bildern, in Standardabweichungen.",
	"quality_filter.max_eccentricity": "Größte Exzentrizität der Sterne: 0 ist rund, 1 ist ein Strich.",
	"quality_filter.min_correlation": "Kleinste Korrelation mit dem Referenzbild nach dem Ausrichten.",
	"quality_filter.manual_overrides":
		'Von Hand aufgenommene oder ausgelassene Bilder als JSON nach Dateiname oder Nummer: {"light_003.fits": false}.',
	"stacking.normalization": "Wie die Helligkeit der Bilder vor dem Zusammenführen angeglichen wird.",
	"stacking.weighting": "Ob bessere Bilder stärker zählen (quality) oder alle gleich (uniform).",
	"stacking.cosmetic_correction": "Korrigiert heiße und kalte Pixel im gestackten Bild.",
	"stacking.cosmetic_correction_sigma": "Schwelle für heiße und kalte Pixel im Stack, in Standardabweichungen.",
	"stacking.per_frame_cosmetic_correction": "Korrigiert heiße und kalte Pixel in jedem Bild vor dem Stacken.",
	"stacking.per_frame_cosmetic_correction_sigma":
		"Schwelle für heiße und kalte Pixel im Einzelbild, in Standardabweichungen.",
	"postprocess.astrometry": "Löst das gestackte Bild. PCC benötigt das.",
	"postprocess.bge": "Zieht den Hintergrundgradienten ab.",
	"postprocess.pcc": "Kalibriert die Farben mit Katalogsternen. Benötigt die Astrometrie.",
	"postprocess.hypermetric_stretch": "Streckt das lineare Bild. Entfällt, wenn PCC nicht gelungen ist.",
	"tile.size_factor": "Größe der Kacheln für die Hintergrundmessung, als Vielfaches der Sternbreite.",
	"tile.min_size": "Kleinste Kachelgröße in Pixeln.",
	"tile.max_divisor": "Begrenzt die Größe einer Kachel auf diesen Bruchteil der kurzen Bildkante.",
	"tile.overlap_fraction": "Anteil einer Kachel, der sich mit den Nachbarn überlappt.",
};

export const stackHelp = (language: "en" | "de", path: string): string => {
	const texts = language === "de" ? DE : EN;
	return Object.hasOwn(texts, path) ? texts[path]! : "";
};
