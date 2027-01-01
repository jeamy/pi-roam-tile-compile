// The texts of drawing on a preview and of its histogram, a catalog of their own.
import { tileCompilePlugin } from "../plugin.ts";

export const drawMessages = tileCompilePlugin.messages(
	{
		en: {
			tools: "Draw on the picture",
			look: "Move",
			area: "Exclusion area",
			place: "Sample point",
			layer: "Areas and points on the picture",
			keys: "Arrow keys move the cross or the selected point, Enter sets or selects, Delete deletes, Escape deselects.",
			undo: "Undo",
			close: "Close area",
			deleteCorner: "Delete corner",
			deleteArea: "Delete area",
			deletePlace: "Delete point",
			deleteAreas: "Delete all areas",
			deletePlaces: "Delete all points",
			drawn: (areas: number, places: number) =>
				`${areas} ${areas === 1 ? "exclusion area" : "exclusion areas"}, ${places} ${places === 1 ? "own sample point" : "own sample points"}`,
			hintArea:
				"Each press on the picture sets a corner. A press on the first corner closes the area. Corners can be dragged.",
			hintPlace: "A press on the picture sets a sample point. Points can be dragged.",
			hintOpen: (corners: number) =>
				`Open area with ${corners} ${corners === 1 ? "corner" : "corners"}: it counts once it is closed, from 3 corners on.`,
			cornerAt: (corner: number, of: number, x: string, y: string) => `Corner ${corner} of ${of}: x ${x}, y ${y}`,
			placeAt: (place: number, of: number, x: string, y: string) => `Point ${place} of ${of}: x ${x}, y ${y}`,
			areaPicked: (area: number, of: number) => `Area ${area} of ${of} selected`,
			full: "Not taken: the list would be longer than a value of the config may be here (4000 characters).",
			covered: (count: number) =>
				count === 1
					? "1 sample point lies in an exclusion area and isn't used."
					: `${count} sample points lie in an exclusion area and aren't used.`,
			effect:
				"No background is sampled in an exclusion area; the model still applies to the whole picture. Own sample points are added to those chosen automatically.",

			histogram: (view: string) => `Histogram: ${view}`,
			histogramOf: (view: string) => `Frequency of the brightness values of red, green and blue, ${view}`,
			channel: "Channel",
			black: "Black (0)",
			median: "Median",
			white: "White (255)",
			histogramNote:
				"Counted in the preview picture with its 256 steps, heights logarithmic. Areas without data count as black.",
			histogramNone: "The picture can't be counted in this browser.",
		},
		de: {
			tools: "Auf dem Bild zeichnen",
			look: "Bewegen",
			area: "Ausschlussfläche",
			place: "Messpunkt",
			layer: "Flächen und Punkte auf dem Bild",
			keys: "Pfeiltasten bewegen das Kreuz oder den gewählten Punkt, Enter setzt oder wählt, Entf löscht, Escape hebt die Auswahl auf.",
			undo: "Rückgängig",
			close: "Fläche schließen",
			deleteCorner: "Ecke löschen",
			deleteArea: "Fläche löschen",
			deletePlace: "Punkt löschen",
			deleteAreas: "Alle Flächen löschen",
			deletePlaces: "Alle Punkte löschen",
			drawn: (areas: number, places: number) =>
				`${areas} ${areas === 1 ? "Ausschlussfläche" : "Ausschlussflächen"}, ${places} ${places === 1 ? "eigener Messpunkt" : "eigene Messpunkte"}`,
			hintArea:
				"Jeder Druck auf das Bild setzt eine Ecke. Ein Druck auf die erste Ecke schließt die Fläche. Ecken lassen sich ziehen.",
			hintPlace: "Ein Druck auf das Bild setzt einen Messpunkt. Punkte lassen sich ziehen.",
			hintOpen: (corners: number) =>
				`Offene Fläche mit ${corners} ${corners === 1 ? "Ecke" : "Ecken"}: Sie zählt erst, wenn sie geschlossen ist, ab 3 Ecken.`,
			cornerAt: (corner: number, of: number, x: string, y: string) => `Ecke ${corner} von ${of}: x ${x}, y ${y}`,
			placeAt: (place: number, of: number, x: string, y: string) => `Punkt ${place} von ${of}: x ${x}, y ${y}`,
			areaPicked: (area: number, of: number) => `Fläche ${area} von ${of} gewählt`,
			full: "Nicht übernommen: Die Liste würde länger, als ein Wert der Config hier sein darf (4000 Zeichen).",
			covered: (count: number) =>
				count === 1
					? "1 Messpunkt liegt in einer Ausschlussfläche und wird nicht verwendet."
					: `${count} Messpunkte liegen in einer Ausschlussfläche und werden nicht verwendet.`,
			effect:
				"In einer Ausschlussfläche wird kein Hintergrund gemessen; das Modell gilt weiter für das ganze Bild. Eigene Messpunkte kommen zu den selbsttätig gewählten hinzu.",

			histogram: (view: string) => `Histogramm: ${view}`,
			histogramOf: (view: string) => `Häufigkeit der Helligkeitswerte von Rot, Grün und Blau, ${view}`,
			channel: "Kanal",
			black: "Schwarz (0)",
			median: "Median",
			white: "Weiß (255)",
			histogramNote:
				"Gezählt im Vorschaubild mit seinen 256 Stufen, Höhen logarithmisch. Flächen ohne Daten zählen als Schwarz.",
			histogramNone: "Das Bild lässt sich in diesem Browser nicht auszählen.",
		},
	},
	"preview-draw",
);
