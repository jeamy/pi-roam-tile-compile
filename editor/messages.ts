// The live editor's texts, a catalog of their own.
import { tileCompilePlugin } from "../plugin.ts";

type Named = Readonly<Record<string, string>>;
type Both = Readonly<Record<"en" | "de", Named>>;

const commands: Both = {
	en: {
		brightness: "Brightness",
		contrast: "Contrast",
		blackPoint: "Black point",
		levels: "Levels",
		curves: "Curves",
		shadowRecovery: "Recover shadows",
		highlightRecovery: "Recover highlights",
		threshold: "Black and white point",
		saturation: "Saturation",
		vibrance: "Vibrance",
		temperature: "Colour temperature",
		colorBalance: "Colour balance",
		removeGreen: "Remove green",
		removePurple: "Remove purple",
		starDesaturation: "Desaturate stars",
		denoise: "Reduce noise",
		chromaDenoise: "Reduce colour noise",
		bilateral: "Smooth, keeping edges",
		banding: "Reduce banding",
		sharpen: "Sharpen",
		localContrast: "Local contrast",
		clahe: "Local contrast (CLAHE)",
		dehaze: "Remove haze",
		crop: "Crop",
		invert: "Invert",
	},
	de: {
		brightness: "Helligkeit",
		contrast: "Kontrast",
		blackPoint: "Schwarzpunkt",
		levels: "Tonwerte",
		curves: "Kurven",
		shadowRecovery: "Schatten retten",
		highlightRecovery: "Lichter retten",
		threshold: "Schwarz- und Weißpunkt",
		saturation: "Sättigung",
		vibrance: "Vibrance",
		temperature: "Farbtemperatur",
		colorBalance: "Farbbalance",
		removeGreen: "Grün entfernen",
		removePurple: "Purpur entfernen",
		starDesaturation: "Sterne entsättigen",
		denoise: "Entrauschen",
		chromaDenoise: "Farbrauschen verringern",
		bilateral: "Glätten mit Kantenschutz",
		banding: "Banding verringern",
		sharpen: "Schärfen",
		localContrast: "Lokaler Kontrast",
		clahe: "Lokaler Kontrast (CLAHE)",
		dehaze: "Dunst entfernen",
		crop: "Zuschneiden",
		invert: "Invertieren",
	},
};

/** What a command does, as the backend's code has it. */
const about: Both = {
	en: {
		brightness: "Raises or lowers the dark, middle and bright quarters of the values apart from each other.",
		contrast: "Spreads the values around the middle (0.5), or draws them together.",
		blackPoint: "Subtracts this value and scales so that white stays white. What lies below it is lost.",
		levels: "Cuts at black and white, stretches what is between, and bends it by gamma.",
		curves: "Maps each value by a curve. A channel with a curve of its own doesn't take the one for all.",
		shadowRecovery: "Makes brighter: most at black, fading out towards white.",
		highlightRecovery: "Makes darker: most at white, fading out towards black.",
		threshold: "Cuts at two values and stretches what is between.",
		saturation: "Scales the saturation of all colours alike.",
		vibrance: "Adds saturation: the more a colour has already, the less it gets.",
		temperature: "Above 0 more red and less blue, below 0 the other way round.",
		colorBalance: "Scales each channel.",
		removeGreen: "Takes green back wherever it exceeds the average of the other two channels.",
		removePurple: "Takes the saturation from purple hues (250° to 330°).",
		starDesaturation: "Takes the saturation from pixels brighter than 0.7.",
		denoise: "Smooths brightness by wavelets, stars and edges protected; colour too unless it is switched off.",
		chromaDenoise: "Evens out coloured speckles. The brightness channel isn't touched.",
		bilateral: "Averages neighbours that are alike. A large neighbourhood takes long.",
		banding: "Softens stripes by a blur that is mixed in. Fine detail softens with them.",
		sharpen: "Adds what a blur takes away.",
		localContrast: "Adds what a blur takes away, over a wider radius, within 0 to 1.",
		clahe: "Evens out the values tile by tile, each channel by itself: colours may shift.",
		dehaze: "Raises the contrast against a wide blur (15 px).",
		crop: "Cuts out the frame, turned if you like. The frame stays inside the picture; a turned one gets smaller for that where needed.",
		invert: "Turns bright into dark.",
	},
	de: {
		brightness: "Hebt oder senkt dunkle, mittlere und helle Werte getrennt voneinander.",
		contrast: "Spreizt die Werte um die Mitte (0,5) oder zieht sie zusammen.",
		blackPoint: "Zieht diesen Wert ab und skaliert so, dass Weiß weiß bleibt. Was darunter liegt, geht verloren.",
		levels: "Schneidet bei Schwarz und Weiß ab, streckt den Bereich dazwischen und biegt ihn mit Gamma.",
		curves: "Bildet jeden Wert über eine Kurve ab. Ein Kanal mit eigener Kurve nimmt die gemeinsame nicht.",
		shadowRecovery: "Macht heller: am meisten bei Schwarz, zu Weiß hin auslaufend.",
		highlightRecovery: "Macht dunkler: am meisten bei Weiß, zu Schwarz hin auslaufend.",
		threshold: "Schneidet bei zwei Werten ab und streckt den Bereich dazwischen.",
		saturation: "Skaliert die Sättigung aller Farben gleich.",
		vibrance: "Erhöht die Sättigung: Je mehr eine Farbe schon hat, desto weniger kommt dazu.",
		temperature: "Über 0 mehr Rot und weniger Blau, unter 0 umgekehrt.",
		colorBalance: "Skaliert jeden Kanal.",
		removeGreen: "Nimmt Grün zurück, wo es über dem Durchschnitt der beiden anderen Kanäle liegt.",
		removePurple: "Nimmt purpurnen Farbtönen (250° bis 330°) die Sättigung.",
		starDesaturation: "Nimmt Pixeln über 0,7 Helligkeit die Sättigung.",
		denoise: "Glättet die Helligkeit mit Wavelets, Sterne und Kanten geschützt; ohne Haken unten auch die Farbe.",
		chromaDenoise: "Gleicht farbige Flecken aus. Der Helligkeitskanal wird nicht angefasst.",
		bilateral: "Mittelt ähnliche Nachbarn. Eine große Nachbarschaft dauert lange.",
		banding: "Schwächt Streifen durch beigemischte Unschärfe. Feine Details werden mit weicher.",
		sharpen: "Addiert, was ein Weichzeichner wegnimmt.",
		localContrast: "Addiert, was ein Weichzeichner wegnimmt, über einen größeren Radius, innerhalb von 0 bis 1.",
		clahe: "Gleicht die Werte kachelweise aus, jeden Kanal für sich: Farben können sich verschieben.",
		dehaze: "Hebt den Kontrast gegen eine breite Unschärfe (15 px).",
		crop: "Schneidet den Rahmen aus, auf Wunsch gedreht. Der Rahmen bleibt im Bild; ein gedrehter wird dafür bei Bedarf kleiner.",
		invert: "Macht aus Hell Dunkel.",
	},
};

const fields: Both = {
	en: {
		midtones: "Midtones",
		shadows: "Shadows",
		highlights: "Highlights",
		amount: "Amount",
		strength: "Strength",
		black: "Black",
		white: "White",
		gamma: "Gamma",
		black_point: "Black point",
		white_point: "White point",
		red: "Red",
		green: "Green",
		blue: "Blue",
		luminance: "Brightness only",
		protect: "Protection of stars and edges",
		mode: "Reach",
		d: "Neighbourhood in px",
		sigma_color: "Difference of values, 0 to 255",
		sigma_space: "Distance in px",
		sigma: "Blur in px",
		radius: "Radius in px",
		cliplimit: "Limit of the contrast",
		tilesize: "Tiles per side",
		soft: "up to 29 px",
		strong: "up to 65 px",
		x: "Left in px",
		y: "Top in px",
		w: "Width in px",
		h: "Height in px",
		angle: "Angle in °",
	},
	de: {
		midtones: "Mitten",
		shadows: "Schatten",
		highlights: "Lichter",
		amount: "Betrag",
		strength: "Stärke",
		black: "Schwarz",
		white: "Weiß",
		gamma: "Gamma",
		black_point: "Schwarzpunkt",
		white_point: "Weißpunkt",
		red: "Rot",
		green: "Grün",
		blue: "Blau",
		luminance: "Nur Helligkeit",
		protect: "Schutz von Sternen und Kanten",
		mode: "Reichweite",
		d: "Nachbarschaft in px",
		sigma_color: "Werteabstand, 0 bis 255",
		sigma_space: "Entfernung in px",
		sigma: "Unschärfe in px",
		radius: "Radius in px",
		cliplimit: "Grenze des Kontrasts",
		tilesize: "Kacheln je Seite",
		soft: "bis 29 px",
		strong: "bis 65 px",
		x: "Links in px",
		y: "Oben in px",
		w: "Breite in px",
		h: "Höhe in px",
		angle: "Winkel in °",
	},
};
const groups: Both = {
	en: { light: "Tonal values", color: "Colour", noise: "Noise", detail: "Detail", shape: "Picture" },
	de: { light: "Tonwerte", color: "Farbe", noise: "Rauschen", detail: "Details", shape: "Bild" },
};
const busy: Both = {
	en: {
		open: "The backend reads the picture.",
		resume: "The backend is asked for the picture.",
		apply: "The backend computes the step.",
		undo: "The step is taken back.",
		redo: "The step is done again.",
		reset: "The picture goes back to the result.",
		reuse: "The steps are applied.",
		restart: "The steps are repeated on the new result.",
		takeTheirs: "The other steps are read.",
		takeMine: "The table's steps are applied.",
		applyPreset: "The preset is applied.",
		savePreset: "The preset is saved.",
		export: "The file is written.",
		suggest: "The backend derives values from the picture.",
		close: "Editing ends.",
	},
	de: {
		open: "Das Backend liest das Bild.",
		resume: "Das Bild wird beim Backend erfragt.",
		apply: "Das Backend rechnet den Schritt.",
		undo: "Der Schritt wird zurückgenommen.",
		redo: "Der Schritt wird wiederholt.",
		reset: "Das Bild geht auf das Laufergebnis zurück.",
		reuse: "Die Schritte werden angewendet.",
		restart: "Die Schritte werden am neuen Ergebnis wiederholt.",
		takeTheirs: "Die anderen Schritte werden gelesen.",
		takeMine: "Die Schritte des Tisches werden angewendet.",
		applyPreset: "Das Preset wird angewendet.",
		savePreset: "Das Preset wird gespeichert.",
		export: "Die Datei wird geschrieben.",
		suggest: "Das Backend leitet Werte aus dem Bild ab.",
		close: "Die Bearbeitung wird beendet.",
	},
};

export const editorMessages = tileCompilePlugin.messages(
	{
		en: {
			command: (id: string) => commands.en[id] ?? id,
			about: (id: string) => about.en[id] ?? "",
			field: (key: string) => fields.en[key] ?? key,
			group: (id: string) => groups.en[id] ?? id,
			busy: (kind: string) => busy.en[kind] ?? "The backend is asked.",
			stepsCount: (n: number) => (n === 0 ? "unedited" : n === 1 ? "1 step" : `${n} steps`),
			closed: "not begun",
			paused: (n: number) => (n === 1 ? "1 step, paused" : `${n} steps, paused`),
			conflict: "steps differ",
			picture: (run: string, steps: string) => `Edited picture of ${run}, ${steps}`,
			open: "Edit the result",
			openOf: (run: string) => `Edit the result of ${run}`,
			reopen: "Go on editing",
			openLarge: "Open the editor",
			noResult: "The run shown has no result picture yet.",
			notBegun: "The result isn't being edited. The run's result files stay as they are.",
			who: "Editing is for an Admin of this Pi: each step writes a working copy into the run's folder.",
			writes:
				"Each step writes the working copy outputs/live_edit.fits in the run's folder and the backend's list of steps. The run's result files stay as they are. The backend may use the steps to learn when editing ends.",
			loadsRun: "A run is in progress. The backend's computing slows it down.",
			computes: "This run is being computed. Its result can be edited once it has ended.",
			computesOpen:
				"This run is being computed. The picture here shows the result before it; what comes out is offered once the run has ended. Until then no step is applied.",
			goOnWith: (run: string) => `To go on with ${run}, choose it among the runs.`,
			memory: (size: string, most: number) =>
				`The backend holds about ${size} for the picture and its steps. At this picture size ${most} steps are possible, so that it stays at some 4 GB. “End editing” frees it.`,
			askOpen: (size: string, beside: boolean) =>
				`${beside ? "A run is being computed. " : ""}The backend reads the picture into memory: about ${size}, and more with each step.${beside ? " That slows the run down, and if memory runs short the system may end the run or the backend." : ""}`,
			askFiles: (files: string) =>
				`The backend doesn't say which file it takes as the result. Here it may be one of: ${files}. A grey picture is that of a single colour channel; end editing then.`,
			openSure: "Begin anyway",
			left: (run: string, size: string, why: string, words: string) => {
				const reason =
					why === "unwritten"
						? `It could not save the last steps, so it didn't end it (${words}).`
						: why === "unanswered"
							? "It didn't confirm the end."
							: "Ending it would write its steps over those saved since, so it stays.";
				const later = why === "others" ? "" : " It is tried again as the next picture is opened.";
				return `The backend still holds about ${size} for an earlier session of ${run}. ${reason}${later} The memory is also freed when a picture is opened there after 30 minutes, or when the backend is started anew.`;
			},
			choice: (reason: string, steps: number, whole: boolean): string => {
				const why =
					reason === "source_changed"
						? "This run has a newer result than the one edited last time."
						: reason === "copy_and_steps_differ"
							? "The list of steps doesn't lead to the picture that was saved."
							: reason === "other_folder"
								? "The list of steps is from another folder, whose run has the same id."
								: "The backend has a picture from an earlier edit, without a note of its result.";
				const count = steps === 0 ? "" : ` The list has ${steps === 1 ? "1 step" : `${steps} steps`}.`;
				return `${why}${count}${steps > 0 && !whole ? " It is incomplete: repeating it wouldn't give the same picture." : ""}`;
			},
			choiceFailed: (step: number, words: string) => `Repeating the list fails at step ${step}: ${words}`,
			choose: (way: string): string =>
				way === "rebuild" ? "Repeat the steps" : way === "keep" ? "Open the earlier picture" : "Start over",
			choiceKept:
				"“Repeat the steps” and “Start over” edit the run's current result. The earlier picture isn't deleted: the backend renames its file in outputs/. Steps that aren't in the picture opened are set aside at this table.",
			oldCopies: (count: number, size: string) =>
				`Earlier pictures kept in outputs/: ${count} (${size}). They can be deleted in the live editor of tile_compile's own page.`,
			file: (file: string, byName: boolean) =>
				`Edited file: ${file}${byName ? " (by its name; nothing in the run names its result)" : ""}`,
			otherFile: (file: string) => `The run monitor shows another one: ${file}`,

			undo: "Undo",
			redo: "Redo",
			reset: "Back to the result",
			resetAsk: "Take all steps back? They are kept aside at the table.",
			resetNow: "Take all back",
			cancel: "Cancel",
			close: "End editing",
			current: "Edited",
			before: "One step before",
			original: "Unedited",
			compare: "Picture shown",
			split: "Split",
			splitLine: "Dividing line",
			splitAt: (left: string, right: string, share: number) => `${left} ${share} %, ${right} ${100 - share} %`,
			notAlike: "The two pictures differ in size, so they can't be laid over each other.",
			viewer: "Picture: arrow keys move it, plus and minus zoom, 0 fits it in",
			zoomIn: "Zoom in",
			zoomOut: "Zoom out",
			fit: "Fit in",
			zoom: (share: string) => `${share} %`,

			commands: "Commands",
			preview: "Preview",
			previewing: "The backend computes the preview.",
			previewOf: "Preview, not applied yet",
			apply: "Apply",
			suggest: "Values from the picture",
			nothingToDo: "These values change nothing.",
			steps: "Steps",
			noSteps: "No steps yet.",
			again: "Once more",
			againOf: (name: string) => `Apply ${name} once more`,
			most: (n: string) => `More than ${n} steps aren't possible: the backend keeps a picture for each.`,

			channel: "Channel",
			channelAll: "All",
			channelR: "Red",
			channelG: "Green",
			channelB: "Blue",
			curveHint: "Press on the curve to add a point, drag it, or move it by arrow keys. Delete removes it.",
			curvePoint: (n: number) => `Point ${n}`,
			curveAt: (x: string, y: string) => `from ${x} to ${y}`,
			addPoint: "Add a point",
			removePoint: "Remove the point",
			sameAsAll: "As for all",
			cropHint: "Drag the frame, its corners and sides, or the handle above it to turn it.",
			cropFrame: "Frame of the crop",
			cropCorner: "Size of the frame",
			cropTurn: "Turn the frame",

			newResult: "There is a new result.",
			newOf: (run: string) => `The run monitor shows ${run}, which has a result.`,
			newSame: "This run was computed once more. What is edited here is its result from before.",
			unclearShort: "result unclear",
			unclearResult:
				"Result unclear: a resume of the run broke off. Its files may be of two computations. Once a resume has finished, its result is offered here.",
			editNew: "Edit this result instead",
			editNewKeeps: "The steps here stay aside at the table.",
			restart: "Repeat the steps on the new result",
			unknownCopy:
				"The run has a working copy without steps, which may be of an earlier result or edited elsewhere. The picture is that copy.",
			unknownSteps:
				"The backend had steps for this run that this table didn't make. They may be of an earlier result, and the picture then too. Beginning from the result keeps them aside.",
			fromResult: "Begin from the result",
			aside: (run: string, n: number) =>
				n === 1 ? `1 step kept aside, from ${run}` : `${n} steps kept aside, from ${run}`,
			asideForeign: (run: string, n: number) =>
				n === 1
					? `1 step replaced here, made by another page or table, from ${run}`
					: `${n} steps replaced here, made by another page or table, from ${run}`,
			reuse: "Apply them to this picture",
			drop: "Discard",
			conflictSaid:
				"The backend has saved other steps for this run than this table: someone edited it in tile_compile's own page or at another table. Nothing was written over.",
			theirs: "Steps at the backend",
			mine: "Steps of this table",
			takeTheirs: "Go on from the backend's steps",
			takeTheirsKeeps: "This table's steps are kept aside.",
			takeMine: "Apply this table's steps instead",
			takeMineLoses: "The backend's steps are replaced, and kept aside at this table.",
			none: "none",

			trouble: (kind: string, words: string) => {
				const more = words === "" ? "" : ` ${words}`;
				if (kind === "away") return "The backend doesn't answer. The steps are kept at the table.";
				if (kind === "unclear")
					return "The answer was lost, so it isn't known whether the step was carried out. Going on tells; the steps are kept at the table.";
				if (kind === "gone")
					return "The backend no longer has the picture in memory. The steps are kept at the table.";
				if (kind === "noResult") return "The run shown has no result picture.";
				if (kind === "unreadable")
					return `The backend can't read the picture. Where the run has a working copy, outputs/live_edit.fits, it may be damaged, for example by a full disk; moved out of the run's folder it is made anew from the steps.${more}`;
				if (kind === "slow")
					return "The backend is still computing the picture. Nothing is lost; try again in a few minutes.";
				if (kind === "noMemory")
					return `The backend can't open another picture: steps it couldn't write to disk take up its memory (runs: ${words}). Free disk space there first.`;
				if (kind === "unsavedElsewhere")
					return `The backend has this run open a second time: an edit with ${words} steps, some of which aren't on its disk yet.`;
				if (kind === "ambiguous")
					return `Nothing opened: more than one file could be the result (${words}). After a resume that broke off, resume the run to its end.`;
				if (kind === "missing")
					return `Nothing opened: the run names a result that its folder doesn't have (${words}).`;
				if (kind === "unwritten")
					return `The backend could not save the last steps.${more} The picture stays open there and the steps are kept at the table. Try again once the backend can write.`;
				if (kind === "resultChanged")
					return "The result file was replaced while this picture was being edited. “Back to the result” fetches the new one.";
				if (kind === "choose")
					return "The backend has a picture from an earlier edit that may not fit the current result. Once editing is opened, the table asks which one to go on from.";
				if (kind === "rebuilt") {
					const why =
						words === "missing"
							? "outputs/live_edit.fits was gone."
							: words === "interrupted"
								? "outputs/live_edit.fits lacked the last steps, as writing it broke off."
								: "outputs/live_edit.fits was damaged.";
					return `${why} The backend repeated the steps and wrote the file once more.`;
				}
				if (kind === "computing")
					return "The run is being computed. Nothing was sent; the steps are kept at the table.";
				if (kind === "unclearResult")
					return "The backend no longer has the picture, and a resume of the run broke off since. The steps are kept at the table until a resume has finished.";
				if (kind === "maybeComputing")
					return "A resume or a deletion of the run is under way or got no answer, so it isn't known what happens to it. Nothing was sent; the steps are kept at the table. A resume can be looked into in its view.";
				if (kind === "toolWrites")
					return "One of the tools writes this picture or its working copy, or may still. Nothing was sent; the steps are kept at the table.";
				if (kind === "replaced")
					return "The run was computed anew, and the backend no longer has the earlier picture. The steps are kept at the table and can be applied to the new result.";
				if (kind === "notShown")
					return "The backend no longer has the picture in memory. Choose the run among the runs to go on; the steps are kept at the table.";
				if (kind === "otherFolder") return `The backend knows another folder for a run of this id.${more}`;
				if (kind === "notSaved")
					return `The step is applied, but the backend could not save it.${more} The steps are kept at the table. Each further step makes the backend save all of them.`;
				return `The backend refused it.${more}`;
			},

			presets: "Presets",
			presetChoose: "Choose a preset",
			presetApply: "Apply",
			presetItem: (name: string, n: number) => `${name} (${n === 1 ? "1 step" : `${n} steps`})`,
			presetHint: "Presets belong to the whole backend. Its steps are only named once it is applied.",
			presetName: "Name of a new preset",
			presetSave: "Save the steps as a preset",
			presetFile: (file: string) => `File: ${file}`,
			presetTaken: (file: string) => `${file} is there already. Its steps would be replaced.`,
			presetReplace: "Replace it",
			presetSaved: (file: string) => `Saved: ${file}.`,
			presetGone: "The name is no longer taken. Save again.",
			export: "Export",
			exportHint: "PNG with 8 bits a channel, FITS with floating-point values. Both go into the run's folder.",
			exportAsk: (file: string) => `The picture will be written to ${file}.`,
			exportTaken: (file: string) => `${file} is there already and would be replaced.`,
			exportNow: "Write the file",
			exportReplace: "Replace the file",
			exported: (file: string) => `Written: ${file}`,
			exportChanged: "The file came or went meanwhile. Look again.",
			moved: "The picture has changed meanwhile. Look again.",

			wire: "Picture",
			wireNone: "No result yet.",
			wireWhy: "A new result is offered in the editor. Steps under way stay.",
		},
		de: {
			command: (id: string) => commands.de[id] ?? id,
			about: (id: string) => about.de[id] ?? "",
			field: (key: string) => fields.de[key] ?? key,
			group: (id: string) => groups.de[id] ?? id,
			busy: (kind: string) => busy.de[kind] ?? "Das Backend wird gefragt.",
			stepsCount: (n: number) => (n === 0 ? "unbearbeitet" : n === 1 ? "1 Schritt" : `${n} Schritte`),
			closed: "nicht begonnen",
			paused: (n: number) => (n === 1 ? "1 Schritt, pausiert" : `${n} Schritte, pausiert`),
			conflict: "Schritte weichen ab",
			picture: (run: string, steps: string) => `Bearbeitetes Bild von ${run}, ${steps}`,
			open: "Ergebnis bearbeiten",
			openOf: (run: string) => `Ergebnis von ${run} bearbeiten`,
			reopen: "Weiter bearbeiten",
			openLarge: "Editor öffnen",
			noResult: "Der gezeigte Lauf hat noch kein Ergebnisbild.",
			notBegun: "Das Ergebnis wird nicht bearbeitet. Die Ergebnisdateien des Laufs bleiben unverändert.",
			who: "Bearbeiten darf ein Admin dieses Pi: Jeder Schritt schreibt eine Arbeitskopie in den Laufordner.",
			writes:
				"Jeder Schritt schreibt die Arbeitskopie outputs/live_edit.fits im Laufordner und die Schrittliste des Backends. Die Ergebnisdateien des Laufs bleiben unverändert. Beim Beenden kann das Backend die Schritte zum Lernen verwenden.",
			loadsRun: "Gerade rechnet ein Lauf. Das Rechnen des Backends bremst ihn.",
			computes: "Dieser Lauf wird gerade gerechnet. Sein Ergebnis lässt sich bearbeiten, sobald er beendet ist.",
			computesOpen:
				"Dieser Lauf wird gerade gerechnet. Das Bild hier zeigt das Ergebnis davor; das neue wird angeboten, sobald der Lauf beendet ist. Bis dahin wird kein Schritt angewendet.",
			goOnWith: (run: string) => `Um mit ${run} weiterzumachen, wähle ihn unter den Läufen.`,
			memory: (size: string, most: number) =>
				`Das Backend hält für Bild und Schritte etwa ${size} im Speicher. Bei dieser Bildgröße sind ${most} Schritte möglich, damit es bei rund 4 GB bleibt. „Bearbeitung beenden“ gibt ihn frei.`,
			askOpen: (size: string, beside: boolean) =>
				`${beside ? "Gerade rechnet ein Lauf. " : ""}Das Backend liest das Bild in den Speicher: etwa ${size}, mit jedem Schritt mehr.${beside ? " Das bremst den Lauf, und bei knappem Speicher kann das System den Lauf oder das Backend beenden." : ""}`,
			askFiles: (files: string) =>
				`Das Backend sagt nicht, welche Datei es als Ergebnis nimmt. Hier kann es eine von diesen sein: ${files}. Ein graues Bild ist das eines einzelnen Farbkanals; dann die Bearbeitung beenden.`,
			openSure: "Trotzdem beginnen",
			left: (run: string, size: string, why: string, words: string) => {
				const reason =
					why === "unwritten"
						? `Die letzten Schritte ließen sich dort nicht speichern, deshalb wurde sie nicht beendet (${words}).`
						: why === "unanswered"
							? "Ihr Ende wurde nicht bestätigt."
							: "Sie zu beenden würde ihre Schritte über die seither gespeicherten schreiben, deshalb bleibt sie.";
				const later = why === "others" ? "" : " Beim Öffnen des nächsten Bildes wird es erneut versucht.";
				return `Das Backend hält noch etwa ${size} für eine frühere Sitzung von ${run}. ${reason}${later} Frei wird der Speicher auch, wenn dort nach 30 Minuten wieder ein Bild geöffnet wird oder das Backend neu startet.`;
			},
			choice: (reason: string, steps: number, whole: boolean): string => {
				const why =
					reason === "source_changed"
						? "Dieser Lauf hat ein neueres Ergebnis als das zuletzt bearbeitete."
						: reason === "copy_and_steps_differ"
							? "Die Schrittliste führt nicht zu dem Bild, das gespeichert wurde."
							: reason === "other_folder"
								? "Die Schrittliste stammt aus einem anderen Ordner, dessen Lauf genauso heißt."
								: "Das Backend hat ein Bild aus einer früheren Bearbeitung, ohne Angabe zum Ergebnis.";
				const count = steps === 0 ? "" : ` Die Liste hat ${steps === 1 ? "1 Schritt" : `${steps} Schritte`}.`;
				return `${why}${count}${steps > 0 && !whole ? " Sie ist unvollständig: Wiederholt ergäbe sie ein anderes Bild." : ""}`;
			},
			choiceFailed: (step: number, words: string) =>
				`Das Wiederholen der Liste scheitert an Schritt ${step}: ${words}`,
			choose: (way: string): string =>
				way === "rebuild" ? "Schritte wiederholen" : way === "keep" ? "Früheres Bild öffnen" : "Von vorn beginnen",
			choiceKept:
				"„Schritte wiederholen“ und „Von vorn beginnen“ bearbeiten das aktuelle Ergebnis des Laufs. Das frühere Bild wird nicht gelöscht: Das Backend benennt seine Datei in outputs/ um. Schritte, die nicht im geöffneten Bild stecken, werden an diesem Tisch beiseitegelegt.",
			oldCopies: (count: number, size: string) =>
				`Aufbewahrte frühere Bilder in outputs/: ${count} (${size}). Löschen lassen sie sich im Live-Editor der Oberfläche von tile_compile.`,
			file: (file: string, byName: boolean) =>
				`Bearbeitete Datei: ${file}${byName ? " (nach ihrem Namen; im Lauf steht nicht, welche das Ergebnis ist)" : ""}`,
			otherFile: (file: string) => `Der Run-Monitor zeigt eine andere: ${file}`,

			undo: "Rückgängig",
			redo: "Wiederholen",
			reset: "Zurück zum Laufergebnis",
			resetAsk: "Alle Schritte zurücknehmen? Sie bleiben am Tisch beiseitegelegt.",
			resetNow: "Alle zurücknehmen",
			cancel: "Abbrechen",
			close: "Bearbeitung beenden",
			current: "Bearbeitet",
			before: "Schritt davor",
			original: "Unbearbeitet",
			compare: "Gezeigtes Bild",
			split: "Geteilt",
			splitLine: "Trennlinie",
			splitAt: (left: string, right: string, share: number) => `${left} ${share} %, ${right} ${100 - share} %`,
			notAlike: "Die beiden Bilder sind verschieden groß und lassen sich deshalb nicht übereinanderlegen.",
			viewer: "Bild: Pfeiltasten verschieben, Plus und Minus zoomen, 0 passt ein",
			zoomIn: "Vergrößern",
			zoomOut: "Verkleinern",
			fit: "Einpassen",
			zoom: (share: string) => `${share} %`,

			commands: "Befehle",
			preview: "Vorschau",
			previewing: "Das Backend rechnet die Vorschau.",
			previewOf: "Vorschau, noch nicht angewendet",
			apply: "Anwenden",
			suggest: "Werte aus dem Bild",
			nothingToDo: "Diese Werte ändern nichts.",
			steps: "Schritte",
			noSteps: "Noch keine Schritte.",
			again: "Noch einmal",
			againOf: (name: string) => `${name} noch einmal anwenden`,
			most: (n: string) => `Mehr als ${n} Schritte gehen nicht: Das Backend hält für jeden ein Bild im Speicher.`,

			channel: "Kanal",
			channelAll: "Alle",
			channelR: "Rot",
			channelG: "Grün",
			channelB: "Blau",
			curveHint:
				"Ein Druck auf die Fläche setzt einen Punkt. Ziehen oder Pfeiltasten verschieben ihn, Entf löscht ihn.",
			curvePoint: (n: number) => `Punkt ${n}`,
			curveAt: (x: string, y: string) => `von ${x} auf ${y}`,
			addPoint: "Punkt hinzufügen",
			removePoint: "Punkt löschen",
			sameAsAll: "Wie Alle",
			cropHint: "Rahmen, Ecken und Seiten ziehen; der Griff darüber dreht ihn.",
			cropFrame: "Rahmen des Zuschnitts",
			cropCorner: "Größe des Rahmens",
			cropTurn: "Rahmen drehen",

			newResult: "Ein neues Ergebnis liegt vor.",
			newOf: (run: string) => `Der Run-Monitor zeigt ${run} mit einem Ergebnis.`,
			newSame: "Dieser Lauf wurde noch einmal gerechnet. Bearbeitet wird hier sein Ergebnis von davor.",
			unclearShort: "Ergebnis unklar",
			unclearResult:
				"Ergebnis unklar: Eine Fortsetzung des Laufs brach ab. Seine Dateien können aus zwei Berechnungen stammen. Sobald eine Fortsetzung abgeschlossen ist, wird ihr Ergebnis hier angeboten.",
			editNew: "Stattdessen dieses Ergebnis bearbeiten",
			editNewKeeps: "Die Schritte hier bleiben am Tisch beiseitegelegt.",
			restart: "Schritte am neuen Ergebnis wiederholen",
			unknownCopy:
				"Der Lauf hat eine Arbeitskopie ohne Schritte. Sie kann von einem früheren Ergebnis stammen oder anderswo bearbeitet sein. Das Bild zeigt diese Kopie.",
			unknownSteps:
				"Das Backend hatte für diesen Lauf Schritte, die nicht von diesem Tisch stammen. Sie können zu einem früheren Ergebnis gehören, das Bild dann auch. Ein Neubeginn mit dem Ergebnis legt sie beiseite.",
			fromResult: "Vom Laufergebnis beginnen",
			aside: (run: string, n: number) =>
				n === 1 ? `1 Schritt beiseitegelegt, von ${run}` : `${n} Schritte beiseitegelegt, von ${run}`,
			asideForeign: (run: string, n: number) =>
				n === 1
					? `1 hier ersetzter Schritt von einer anderen Seite oder einem anderen Tisch, aus ${run}`
					: `${n} hier ersetzte Schritte von einer anderen Seite oder einem anderen Tisch, aus ${run}`,
			reuse: "Auf dieses Bild anwenden",
			drop: "Verwerfen",
			conflictSaid:
				"Das Backend hat für diesen Lauf andere Schritte gespeichert als dieser Tisch: Jemand hat ihn in der bestehenden Oberfläche oder an einem anderen Tisch bearbeitet. Überschrieben wurde nichts.",
			theirs: "Schritte beim Backend",
			mine: "Schritte dieses Tisches",
			takeTheirs: "Mit den Schritten des Backends weiterarbeiten",
			takeTheirsKeeps: "Die Schritte dieses Tisches bleiben beiseitegelegt.",
			takeMine: "Stattdessen die Schritte dieses Tisches anwenden",
			takeMineLoses: "Die Schritte des Backends werden ersetzt und an diesem Tisch beiseitegelegt.",
			none: "keine",

			trouble: (kind: string, words: string) => {
				const more = words === "" ? "" : ` ${words}`;
				if (kind === "away") return "Das Backend antwortet nicht. Die Schritte sind am Tisch gespeichert.";
				if (kind === "unclear")
					return "Die Antwort ging verloren. Ob der Schritt ausgeführt wurde, ist nicht bekannt und zeigt sich beim Weiterarbeiten. Die Schritte sind am Tisch gespeichert.";
				if (kind === "gone")
					return "Das Backend hat das Bild nicht mehr im Speicher. Die Schritte sind am Tisch gespeichert.";
				if (kind === "noResult") return "Der gezeigte Lauf hat kein Ergebnisbild.";
				if (kind === "unreadable")
					return `Das Backend kann das Bild nicht lesen. Gibt es im Lauf eine Arbeitskopie, outputs/live_edit.fits, kann sie beschädigt sein, etwa durch eine volle Platte. Aus dem Laufordner verschoben, wird sie aus den Schritten neu erstellt.${more}`;
				if (kind === "slow")
					return "Das Backend rechnet noch an dem Bild. Nichts ist verloren; in einigen Minuten erneut versuchen.";
				if (kind === "noMemory")
					return `Das Backend kann kein weiteres Bild öffnen: Schritte, die es nicht auf die Platte schreiben konnte, belegen seinen Speicher (Läufe: ${words}). Zuerst dort Plattenplatz freigeben.`;
				if (kind === "unsavedElsewhere")
					return `Das Backend hat diesen Lauf ein zweites Mal geöffnet: eine Bearbeitung mit ${words} Schritten, von denen einige noch nicht auf der Platte stehen.`;
				if (kind === "ambiguous")
					return `Nichts geöffnet: Mehr als eine Datei kommt als Ergebnis infrage (${words}). Nach einer abgebrochenen Fortsetzung den Lauf bis zum Ende fortsetzen.`;
				if (kind === "missing")
					return `Nichts geöffnet: Der Lauf nennt ein Ergebnis, das in seinem Ordner fehlt (${words}).`;
				if (kind === "unwritten")
					return `Das Backend konnte die letzten Schritte nicht speichern.${more} Das Bild bleibt dort geöffnet, die Schritte bleiben am Tisch erhalten. Erneut versuchen, sobald das Backend schreiben kann.`;
				if (kind === "resultChanged")
					return "Die Ergebnisdatei wurde ersetzt, während dieses Bild bearbeitet wurde. „Zurück zum Laufergebnis“ holt die neue.";
				if (kind === "choose")
					return "Das Backend hat ein Bild aus einer früheren Bearbeitung, das vielleicht nicht zum aktuellen Ergebnis passt. Beim Öffnen zum Bearbeiten fragt der Tisch, womit es weitergeht.";
				if (kind === "rebuilt") {
					const why =
						words === "missing"
							? "outputs/live_edit.fits fehlte."
							: words === "interrupted"
								? "In outputs/live_edit.fits fehlten die letzten Schritte, weil das Schreiben abbrach."
								: "outputs/live_edit.fits war beschädigt.";
					return `${why} Das Backend hat die Schritte wiederholt und die Datei noch einmal geschrieben.`;
				}
				if (kind === "computing")
					return "Der Lauf wird gerade gerechnet. Es wurde nichts gesendet; die Schritte bleiben am Tisch erhalten.";
				if (kind === "unclearResult")
					return "Das Backend hat das Bild nicht mehr, und seither brach eine Fortsetzung des Laufs ab. Die Schritte bleiben am Tisch, bis eine Fortsetzung abgeschlossen ist.";
				if (kind === "maybeComputing")
					return "Eine Fortsetzung oder Löschung des Laufs ist unterwegs oder blieb ohne Antwort; was mit ihm geschieht, ist ungeklärt. Es wurde nichts gesendet; die Schritte bleiben am Tisch erhalten. Eine Fortsetzung lässt sich in ihrer Ansicht klären.";
				if (kind === "toolWrites")
					return "Eines der Werkzeuge schreibt dieses Bild oder seine Arbeitskopie, oder tut es womöglich noch. Es wurde nichts gesendet; die Schritte bleiben am Tisch erhalten.";
				if (kind === "replaced")
					return "Der Lauf wurde neu gerechnet, und das Backend hat das frühere Bild nicht mehr. Die Schritte bleiben am Tisch erhalten und lassen sich auf das neue Ergebnis anwenden.";
				if (kind === "notShown")
					return "Das Backend hat das Bild nicht mehr im Speicher. Wähle den Lauf unter den Läufen, um weiterzumachen; die Schritte bleiben am Tisch erhalten.";
				if (kind === "otherFolder")
					return `Das Backend kennt für einen Lauf dieser Kennung einen anderen Ordner.${more}`;
				if (kind === "notSaved")
					return `Der Schritt ist angewendet, das Backend konnte ihn aber nicht speichern.${more} Die Schritte bleiben am Tisch erhalten. Mit jedem weiteren Schritt speichert das Backend wieder alle.`;
				return `Das Backend hat abgelehnt.${more}`;
			},

			presets: "Presets",
			presetChoose: "Preset wählen",
			presetApply: "Anwenden",
			presetItem: (name: string, n: number) => `${name} (${n === 1 ? "1 Schritt" : `${n} Schritte`})`,
			presetHint: "Presets gehören dem ganzen Backend. Welche Schritte es enthält, zeigt sich erst beim Anwenden.",
			presetName: "Name eines neuen Presets",
			presetSave: "Schritte als Preset speichern",
			presetFile: (file: string) => `Datei: ${file}`,
			presetTaken: (file: string) => `${file} gibt es schon. Die Schritte darin würden ersetzt.`,
			presetReplace: "Ersetzen",
			presetSaved: (file: string) => `Gespeichert: ${file}.`,
			presetGone: "Der Name ist inzwischen frei. Noch einmal speichern.",
			export: "Export",
			exportHint: "PNG mit 8 Bit je Kanal, FITS mit Gleitkommawerten. Beide landen im Laufordner.",
			exportAsk: (file: string) => `Das Bild wird nach ${file} geschrieben.`,
			exportTaken: (file: string) => `${file} gibt es schon und würde ersetzt.`,
			exportNow: "Datei schreiben",
			exportReplace: "Datei ersetzen",
			exported: (file: string) => `Geschrieben: ${file}`,
			exportChanged: "Die Datei ist inzwischen entstanden oder verschwunden. Bitte noch einmal ansehen.",
			moved: "Das Bild hat sich inzwischen geändert. Bitte noch einmal ansehen.",

			wire: "Bild",
			wireNone: "Noch kein Ergebnis.",
			wireWhy: "Ein neues Ergebnis wird im Editor angeboten. Offene Schritte bleiben.",
		},
	},
	"editor",
);
