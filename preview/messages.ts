// The texts of the previews, a catalog of their own.
import { tileCompilePlugin } from "../plugin.ts";

export const previewMessages = tileCompilePlugin.messages(
	{
		en: {
			open: "Preview",
			openOf: (phase: string) => `Preview of ${phase}`,
			title: (kind: string): string => (kind === "bge" ? "Preview: background extraction" : "Preview: stretch"),
			parameters: "Parameters",
			parametersNote: "Values tried here change neither draft nor run. Compared with this run's own config.yaml.",
			compute: "Compute preview",
			computing: "The backend computes the preview.",
			waiting: "Another preview is computed first.",
			again: "Compute again",
			live: "Each further change is computed by itself.",
			notLive: "While a run is computed, each preview is computed on a press alone.",
			beside: "A run is being computed. A preview shares processor and memory with it.",
			own: "This run is being computed and its files change. A preview is possible after its end.",
			who: "Computing a preview is for an Admin of this Pi. The last one computed is shown to everyone.",
			none: "No preview computed yet.",
			older: "The run has a newer result since this preview was computed.",
			others: "The picture is of other values than those set here.",
			failed: (kind: string, words: string): string => {
				if (words !== "") return `Refused by the backend: ${words}`;
				if (kind === "away") return "No answer from the backend.";
				if (kind === "old") return "Not computed: another request at this table took its place. Compute again.";
				if (kind === "notShown") return "The table shows another run by now.";
				if (kind === "own") return "This run is being computed.";
				if (kind === "beside") return "Another run is being computed.";
				return "The backend's answer can't be used.";
			},
			without: (why: string): string =>
				why === "off"
					? "hypermetric_stretch.enabled is off: the run doesn't stretch the picture."
					: "The preview computes AutoBGE alone. With this bge.method the run takes another way, so there is no preview.",

			views: "Picture shown",
			before: "Before",
			after: "After",
			split: "Split",
			model: "Background model",
			splitAt: "Position of the split",
			points: "Show sampled places",
			alt: (view: string, run: string) => `${view}, ${run}`,
			beforeIs: (kind: string): string =>
				kind === "bge" ? "Before: without background extraction" : "Before: with the values of the run",

			measures: "Measurements",
			channel: "Channel",
			samples: "Samples",
			rms: "RMS residual",
			flat: "Flatness",
			slope: "Slope",
			fromTo: (from: string, to: string) => `${from} → ${to}`,
			used: "Model",
			modelUsed: "applied",
			modelRejected: (why: string) => `not applied: ${why}`,
			notApplied: (why: string) => `Background not subtracted${why === "" ? "" : `: ${why}`}`,
			fact: (key: string): string =>
				(
					({
						profile: "Sensor profile",
						profileSource: "Source of the profile",
						logD: "log D",
						anchor: "Anchor",
						starPressure: "Star pressure",
						blackClip: "Clipped to black",
						whiteClip: "Clipped to white",
						paramsSource: "Parameters from",
						source: "Input",
						scale: "Size of the preview",
					}) as Record<string, string>
				)[key] ?? key,
			took: (time: string) => `Computed in ${time}`,

			limits: "Differences from the run",
			limit: (code: string, kind: string): string => {
				if (code === "size") {
					return kind === "bge"
						? "The preview computes a picture of at most 1600 px. patch_size, border_margin and downsample_scale apply to that size there, so model and result can differ from the run."
						: "The preview computes a picture of at most 1600 px. Derived values can differ slightly from the run.";
				}
				if (code === "auto")
					return "bge.method auto: the run first checks for a gradient and masks extended objects. The preview always computes AutoBGE.";
				if (code === "denoise") return "The denoising before the background extraction is not part of the preview.";
				return "color_cast_correction is not part of the preview.";
			},
			beyond: (name: string, least: number, most: number) =>
				`The preview takes ${name} only between ${least} and ${most}; the run takes more. It refuses a value outside.`,
			writes: "The preview writes nothing into the run's folder.",

			take: "Take into the draft",
			taken: "Taken into the draft.",
			takenDefault: (paths: string) =>
				`${paths}: matches the default, so the draft keeps no change. The resume is given it as chosen.`,
			takenShared: (paths: string) =>
				`${paths}: already in the shared config, so the draft keeps no change. The resume is given it as chosen.`,
			nothingToTake: "No values set that the draft doesn't have.",
			toResume: (phase: string) => `Go to resume from ${phase}`,
		},
		de: {
			open: "Vorschau",
			openOf: (phase: string) => `Vorschau zu ${phase}`,
			title: (kind: string): string => (kind === "bge" ? "Vorschau: Hintergrundabzug" : "Vorschau: Stretch"),
			parameters: "Parameter",
			parametersNote:
				"Hier erprobte Werte ändern weder Entwurf noch Lauf. Verglichen mit der config.yaml dieses Laufs.",
			compute: "Vorschau berechnen",
			computing: "Das Backend berechnet die Vorschau.",
			waiting: "Zuerst wird eine andere Vorschau berechnet.",
			again: "Neu berechnen",
			live: "Jede weitere Änderung wird selbsttätig berechnet.",
			notLive: "Solange ein Lauf rechnet, wird jede Vorschau nur auf Knopfdruck berechnet.",
			beside: "Ein Lauf wird gerade berechnet. Eine Vorschau teilt sich Prozessor und Speicher damit.",
			own: "Dieser Lauf wird gerade berechnet, seine Dateien ändern sich. Eine Vorschau ist nach seinem Ende möglich.",
			who: "Eine Vorschau berechnen darf ein Admin dieses Pi. Die zuletzt berechnete sehen alle.",
			none: "Noch keine Vorschau berechnet.",
			older: "Seit dieser Vorschau hat der Lauf ein neueres Ergebnis.",
			others: "Das Bild gehört zu anderen Werten als den hier eingestellten.",
			failed: (kind: string, words: string): string => {
				if (words !== "") return `Vom Backend abgelehnt: ${words}`;
				if (kind === "away") return "Keine Antwort vom Backend.";
				if (kind === "old")
					return "Nicht berechnet: Eine andere Anfrage an diesem Tisch kam an ihre Stelle. Neu berechnen.";
				if (kind === "notShown") return "Der Tisch zeigt inzwischen einen anderen Lauf.";
				if (kind === "own") return "Dieser Lauf wird gerade berechnet.";
				if (kind === "beside") return "Ein anderer Lauf wird gerade berechnet.";
				return "Die Antwort des Backends ist nicht verwendbar.";
			},
			without: (why: string): string =>
				why === "off"
					? "hypermetric_stretch.enabled ist aus: Der Lauf streckt das Bild nicht."
					: "Die Vorschau berechnet nur AutoBGE. Mit diesem bge.method nimmt der Lauf einen anderen Weg, daher gibt es keine Vorschau.",

			views: "Gezeigtes Bild",
			before: "Vorher",
			after: "Nachher",
			split: "Geteilt",
			model: "Hintergrundmodell",
			splitAt: "Lage der Teilung",
			points: "Messstellen zeigen",
			alt: (view: string, run: string) => `${view}, ${run}`,
			beforeIs: (kind: string): string =>
				kind === "bge" ? "Vorher: ohne Hintergrundabzug" : "Vorher: mit den Werten des Laufs",

			measures: "Messwerte",
			channel: "Kanal",
			samples: "Messstellen",
			rms: "RMS-Rest",
			flat: "Ebenheit",
			slope: "Steigung",
			fromTo: (from: string, to: string) => `${from} → ${to}`,
			used: "Modell",
			modelUsed: "angewendet",
			modelRejected: (why: string) => `nicht angewendet: ${why}`,
			notApplied: (why: string) => `Hintergrund nicht abgezogen${why === "" ? "" : `: ${why}`}`,
			fact: (key: string): string =>
				(
					({
						profile: "Sensorprofil",
						profileSource: "Herkunft des Profils",
						logD: "log D",
						anchor: "Ankerwert",
						starPressure: "Sterndruck",
						blackClip: "Auf Schwarz begrenzt",
						whiteClip: "Auf Weiß begrenzt",
						paramsSource: "Parameter aus",
						source: "Eingabe",
						scale: "Größe der Vorschau",
					}) as Record<string, string>
				)[key] ?? key,
			took: (time: string) => `Berechnet in ${time}`,

			limits: "Abweichungen vom Lauf",
			limit: (code: string, kind: string): string => {
				if (code === "size") {
					return kind === "bge"
						? "Die Vorschau berechnet ein Bild mit höchstens 1600 px. patch_size, border_margin und downsample_scale gelten dort für diese Größe; Modell und Ergebnis können deshalb vom Lauf abweichen."
						: "Die Vorschau berechnet ein Bild mit höchstens 1600 px. Abgeleitete Werte können geringfügig vom Lauf abweichen.";
				}
				if (code === "auto")
					return "bge.method auto: Der Lauf prüft zuerst auf einen Gradienten und maskiert ausgedehnte Objekte. Die Vorschau berechnet immer AutoBGE.";
				if (code === "denoise") return "Die Rauschminderung vor dem Hintergrundabzug ist nicht Teil der Vorschau.";
				return "color_cast_correction ist nicht Teil der Vorschau.";
			},
			beyond: (name: string, least: number, most: number) =>
				`Die Vorschau nimmt ${name} nur zwischen ${least} und ${most}; der Lauf erlaubt mehr. Einen Wert außerhalb lehnt sie ab.`,
			writes: "Die Vorschau schreibt nichts in den Ordner des Laufs.",

			take: "In den Entwurf übernehmen",
			taken: "In den Entwurf übernommen.",
			takenDefault: (paths: string) =>
				`${paths}: entspricht der Vorgabe, der Entwurf behält dafür keine Änderung. Dem Fortsetzen wird der Wert als gewählt übergeben.`,
			takenShared: (paths: string) =>
				`${paths}: steht schon in der gemeinsamen Config, der Entwurf behält dafür keine Änderung. Dem Fortsetzen wird der Wert als gewählt übergeben.`,
			nothingToTake: "Keine Werte eingestellt, die der Entwurf nicht schon hat.",
			toResume: (phase: string) => `Weiter zum Fortsetzen ab ${phase}`,
		},
	},
	"preview",
);
