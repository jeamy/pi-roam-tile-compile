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
		ai: "The AI applies a step.",
		remove: "The step is taken back.",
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
		ai: "Die KI wendet einen Schritt an.",
		remove: "Der Schritt wird zurückgenommen.",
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
			pausedHint: (n: number) =>
				`Your ${n === 1 ? "step is" : `${n} steps are`} remembered. Go on editing to see the picture with ${n === 1 ? "it" : "them"}.`,
			conflict: "steps differ",
			picture: (run: string, steps: string) => `Edited picture of ${run}, ${steps}`,
			open: "Edit the result",
			openOf: (run: string) => `Edit the result of ${run}`,
			reopen: "Go on editing",
			elsewhere: (device: string) =>
				`Being edited elsewhere${device === "" ? "" : ` (${device})`}. It is shown here as it changes.`,
			takeOver: "Go on editing here",
			openLarge: "Open the editor",
			noResult: "The run shown has no result picture yet.",
			notBegun: "This is the result of the run. Editing it leaves the run's own files as they are.",
			who: "Only an Admin of this Pi may edit pictures. You can look at them here.",
			writes:
				"The run's result files are never changed. Each step is saved in a copy beside them, outputs/live_edit.fits. When editing ends, tile_compile may learn from the steps.",
			loadsRun: "A run is being computed. Each step here slows it down a little.",
			computes: "This run is being computed. Once it has finished, you can edit its picture.",
			computesOpen:
				"Until the run has finished, no step can be applied. Then you choose whether to go on with the new picture.",
			memory: (size: string, most: number) =>
				`The picture and its steps take about ${size} of memory. A picture of this size can have ${most} steps. “End editing” frees the memory.`,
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
				"“Repeat the steps” and “Start over” edit the run's current result. The earlier picture isn't deleted: the backend renames its file in outputs/. Steps that aren't in the picture opened are remembered here.",
			oldCopies: (count: number, size: string) => `Earlier pictures kept in outputs/: ${count} (${size}).`,
			copyInUse: "in use",
			deleteCopy: "Delete",
			deleteCopyTitle: (file: string) => `Delete ${file}?`,
			deleteCopyText: "This earlier picture is gone for good. The run's results stay.",
			file: (file: string, byName: boolean) =>
				`Edited file: ${file}${byName ? " (by its name; nothing in the run names its result)" : ""}`,
			otherFile: (file: string) => `The run monitor shows another one: ${file}`,

			undo: "Undo",
			redo: "Redo",
			reset: "Back to the result",
			resetAsk: "Take all steps back? They are remembered below the list, so that you can apply them again.",
			resetNow: "Take all back",
			cancel: "Cancel",
			close: "End editing",
			current: "Edited",
			before: "One step before",
			original: "Unedited",
			compare: "Picture shown",
			both: "Before / after",
			earlier: "Before",
			later: "After",
			holdHint: "Hold the picture to see it unedited.",
			noBefore:
				"There is no before and after: the run has another result now than the one these steps were made on.",
			resultHint: (n: number) =>
				`This is the result of the run, still without your ${n === 1 ? "step" : `${n} steps`}. ${n === 1 ? "It is" : "They are"} remembered and back with “Go on editing”.`,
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

			computingAt: (percent: number) => `being computed, ${percent} %`,
			computingHint: "This run is being computed. Its picture comes here by itself.",
			previousResult: "Previous result, being computed anew",
			resultThere: "result there",
			without: "No result",
			reading: "The run is being read.",
			otherEdit: (run: string, n: number) => `Edit of ${run}, ${n === 1 ? "1 step" : `${n} steps`}`,
			otherOpen: "Show this run and open it",
			newResult: "New picture",
			rerun: (time: string, label: string, phase: string, isHere: boolean) =>
				`This run was computed anew ${time === "" ? "" : `at ${time} `}${phase === "" ? "" : `from ${label === "" ? phase : `“${label}” (${phase})`} on`}${isHere ? ", started from here" : ""}.`.replace(
					" .",
					".",
				),
			freshStart: "Begin with the new picture without steps",
			stay: "Stay with the picture as it is",
			more: "More about this",
			newSame: "The picture here is still the one before.",
			unclearShort: "result unclear",
			unclearResult:
				"It isn't clear which picture is the result: the last computation of this run broke off. Resume the run to its end, then its picture comes here.",
			restart: (n: number) => `Take my ${n === 1 ? "step" : `${n} steps`} over to the new picture`,
			unknownCopy:
				"This picture was edited before, without a list of its steps. You see the edited picture, not the run's result.",
			unknownSteps:
				"These steps were made elsewhere. They may belong to an earlier result of the run. If you begin from the result, they are remembered.",
			fromResult: "Begin from the result",
			aside: (run: string, n: number) => `Remembered steps of ${run} (${n})`,
			asideForeign: (run: string, n: number) => `Remembered steps of ${run}, made elsewhere (${n})`,
			reuse: "Apply here",
			drop: "Delete",
			conflictSaid:
				"Someone else edited this picture meanwhile, in another window or in tile_compile's own page. Nothing was overwritten. Choose which steps count.",
			theirs: "Steps from elsewhere",
			mine: "Steps from here",
			takeTheirs: "Go on with the steps from elsewhere",
			takeTheirsKeeps: "The steps of this page are remembered.",
			takeMine: "Go on with the steps from here",
			takeMineLoses: "The other steps are replaced. They are remembered here.",
			none: "none",

			trouble: (kind: string, words: string) => {
				const more = words === "" ? "" : ` ${words}`;
				if (kind === "away") return "The backend doesn't answer. Your steps are remembered.";
				if (kind === "unclear")
					return "The answer was lost, so it isn't known whether the step was carried out. Going on tells; your steps are remembered.";
				if (kind === "gone") return "The backend no longer has the picture in memory. Your steps are remembered.";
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
					return `The backend could not save the last steps.${more} The picture stays open there and your steps are remembered. Try again once the backend can write.`;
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
				if (kind === "computing") return "The run is being computed. Nothing was sent; your steps are remembered.";
				if (kind === "unclearResult")
					return "The backend no longer has the picture, and a resume of the run broke off since. Your steps are remembered until a resume has finished.";
				if (kind === "maybeComputing")
					return "A resume or a deletion of the run is under way or got no answer, so it isn't known what happens to it. Nothing was sent; your steps are remembered. A resume can be looked into in its view.";
				if (kind === "toolWrites")
					return "One of the tools writes this picture or its working copy, or may still. Nothing was sent; your steps are remembered.";
				if (kind === "replaced")
					return "The run was computed anew, and the backend no longer has the earlier picture. Your steps are remembered and can be applied to the new result.";
				if (kind === "notShown")
					return "The backend no longer has the picture in memory. Choose the run among the runs to go on; your steps are remembered.";
				if (kind === "otherFolder") return `The backend knows another folder for a run of this id.${more}`;
				if (kind === "aiUndid")
					return "The AI had taken back steps of people. They are applied again, and what it did in their place is gone.";
				if (kind === "notSaved")
					return `The step is applied, but the backend could not save it.${more} Your steps are remembered. Each further step makes the backend save all of them.`;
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
			pictureShare: "Height of the picture",
			byAi: "AI",
			remove: "Take back",
			removeOf: (step: string) => `Take back ${step}`,
			askAi: "Ask the AI",
			named: (command: string) => `The AI suggests the command “${command}” and leaves the values to you.`,
			openNamed: "Open the command",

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
			pausedHint: (n: number) =>
				`${n === 1 ? "Dein Schritt ist" : `Deine ${n} Schritte sind`} gemerkt. Mit „Weiter bearbeiten“ siehst du das Bild damit.`,
			conflict: "Schritte weichen ab",
			picture: (run: string, steps: string) => `Bearbeitetes Bild von ${run}, ${steps}`,
			open: "Ergebnis bearbeiten",
			openOf: (run: string) => `Ergebnis von ${run} bearbeiten`,
			reopen: "Weiter bearbeiten",
			elsewhere: (device: string) =>
				`Wird gerade woanders bearbeitet${device === "" ? "" : ` (${device})`}. Hier ist jede Änderung zu sehen.`,
			takeOver: "Hier weiterbearbeiten",
			openLarge: "Editor öffnen",
			noResult: "Der gezeigte Lauf hat noch kein Ergebnisbild.",
			notBegun: "Das ist das Ergebnis des Laufs. Beim Bearbeiten bleiben die Dateien des Laufs unverändert.",
			who: "Bilder bearbeiten darf nur ein Admin dieses Pi. Ansehen kannst du sie hier.",
			writes:
				"Die Ergebnisdateien des Laufs werden nie verändert. Jeder Schritt wird in einer Kopie daneben gespeichert, outputs/live_edit.fits. Beim Beenden kann tile_compile aus den Schritten lernen.",
			loadsRun: "Gerade rechnet ein Lauf. Jeder Schritt hier bremst ihn etwas.",
			computes: "Dieser Lauf wird gerade gerechnet. Sobald er fertig ist, kannst du sein Bild bearbeiten.",
			computesOpen:
				"Bis der Lauf fertig ist, lässt sich kein Schritt anwenden. Danach wählst du, ob du mit dem neuen Bild weitermachst.",
			memory: (size: string, most: number) =>
				`Bild und Schritte belegen etwa ${size} Arbeitsspeicher. Bei dieser Bildgröße gehen höchstens ${most} Schritte. „Bearbeitung beenden“ gibt den Speicher frei.`,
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
				"„Schritte wiederholen“ und „Von vorn beginnen“ bearbeiten das aktuelle Ergebnis des Laufs. Das frühere Bild wird nicht gelöscht: Das Backend benennt seine Datei in outputs/ um. Schritte, die nicht im geöffneten Bild stecken, bleiben hier gemerkt.",
			oldCopies: (count: number, size: string) => `Aufbewahrte frühere Bilder in outputs/: ${count} (${size}).`,
			copyInUse: "in Benutzung",
			deleteCopy: "Löschen",
			deleteCopyTitle: (file: string) => `${file} löschen?`,
			deleteCopyText: "Dieses frühere Bild ist dann endgültig weg. Die Ergebnisse des Laufs bleiben.",
			file: (file: string, byName: boolean) =>
				`Bearbeitete Datei: ${file}${byName ? " (nach ihrem Namen; im Lauf steht nicht, welche das Ergebnis ist)" : ""}`,
			otherFile: (file: string) => `Der Run-Monitor zeigt eine andere: ${file}`,

			undo: "Rückgängig",
			redo: "Wiederholen",
			reset: "Zurück zum Laufergebnis",
			resetAsk: "Alle Schritte zurücknehmen? Sie bleiben unter der Liste gemerkt und lassen sich wieder anwenden.",
			resetNow: "Alle zurücknehmen",
			cancel: "Abbrechen",
			close: "Bearbeitung beenden",
			current: "Bearbeitet",
			before: "Schritt davor",
			original: "Unbearbeitet",
			compare: "Gezeigtes Bild",
			both: "Vorher / Nachher",
			earlier: "Vorher",
			later: "Nachher",
			holdHint: "Bild gedrückt halten zeigt es unbearbeitet.",
			noBefore:
				"Vorher und Nachher gibt es hier nicht: Der Lauf hat inzwischen ein anderes Ergebnis als das, auf dem diese Schritte beruhen.",
			resultHint: (n: number) =>
				`Das ist das Ergebnis des Laufs, noch ohne ${n === 1 ? "deinen Schritt. Er ist" : `deine ${n} Schritte. Sie sind`} gemerkt und mit „Weiter bearbeiten“ wieder da.`,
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

			computingAt: (percent: number) => `wird berechnet, ${percent} %`,
			computingHint: "Dieser Lauf wird gerade berechnet. Sein Bild erscheint hier von selbst.",
			previousResult: "Vorheriges Ergebnis, wird neu berechnet",
			resultThere: "Ergebnis vorhanden",
			without: "Kein Ergebnis",
			reading: "Der Lauf wird gelesen.",
			otherEdit: (run: string, n: number) => `Bearbeitung von ${run}, ${n === 1 ? "1 Schritt" : `${n} Schritte`}`,
			otherOpen: "Diesen Lauf zeigen und öffnen",
			newResult: "Neues Bild",
			rerun: (time: string, label: string, phase: string, isHere: boolean) =>
				`Dieser Lauf wurde ${isHere ? "von hier aus " : ""}${time === "" ? "" : `um ${time} `}${phase === "" ? "" : `ab ${label === "" ? phase : `„${label}“ (${phase})`} `}neu gerechnet.`,
			freshStart: "Mit dem neuen Bild ohne Schritte beginnen",
			stay: "Beim bisherigen Bild bleiben",
			more: "Mehr dazu",
			newSame: "Dieses Bild hier ist noch das davor.",
			unclearShort: "Ergebnis unklar",
			unclearResult:
				"Unklar, welches Bild das Ergebnis ist: Die letzte Berechnung dieses Laufs brach ab. Setze den Lauf bis zum Ende fort, dann erscheint sein Bild hier.",
			restart: (n: number) => `${n === 1 ? "Meinen Schritt" : `Meine ${n} Schritte`} auf das neue Bild übernehmen`,
			unknownCopy:
				"Dieses Bild wurde früher bearbeitet, ohne dass die Schritte notiert sind. Du siehst das bearbeitete Bild, nicht das Ergebnis des Laufs.",
			unknownSteps:
				"Diese Schritte wurden anderswo gemacht. Sie können zu einem früheren Ergebnis des Laufs gehören. Beginnst du mit dem Ergebnis neu, bleiben sie gemerkt.",
			fromResult: "Vom Laufergebnis beginnen",
			aside: (run: string, n: number) => `Gemerkte Schritte von ${run} (${n})`,
			asideForeign: (run: string, n: number) => `Gemerkte Schritte von ${run}, anderswo gemacht (${n})`,
			reuse: "Hier anwenden",
			drop: "Löschen",
			conflictSaid:
				"Jemand hat dieses Bild inzwischen anderswo bearbeitet, in einem anderen Fenster oder in der Oberfläche von tile_compile. Überschrieben wurde nichts. Wähle, welche Schritte gelten.",
			theirs: "Schritte von anderswo",
			mine: "Schritte von hier",
			takeTheirs: "Mit den Schritten von anderswo weitermachen",
			takeTheirsKeeps: "Die Schritte von hier bleiben gemerkt.",
			takeMine: "Mit den Schritten von hier weitermachen",
			takeMineLoses: "Die anderen Schritte werden ersetzt. Sie bleiben hier gemerkt.",
			none: "keine",

			trouble: (kind: string, words: string) => {
				const more = words === "" ? "" : ` ${words}`;
				if (kind === "away") return "Das Backend antwortet nicht. Deine Schritte sind gemerkt.";
				if (kind === "unclear")
					return "Die Antwort ging verloren. Ob der Schritt ausgeführt wurde, ist nicht bekannt und zeigt sich beim Weiterarbeiten. Deine Schritte sind gemerkt.";
				if (kind === "gone") return "Das Backend hat das Bild nicht mehr im Speicher. Deine Schritte sind gemerkt.";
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
					return `Das Backend konnte die letzten Schritte nicht speichern.${more} Das Bild bleibt dort geöffnet, deine Schritte bleiben gemerkt. Erneut versuchen, sobald das Backend schreiben kann.`;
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
					return "Der Lauf wird gerade gerechnet. Es wurde nichts gesendet; deine Schritte bleiben gemerkt.";
				if (kind === "unclearResult")
					return "Das Backend hat das Bild nicht mehr, und seither brach eine Fortsetzung des Laufs ab. Deine Schritte bleiben gemerkt, bis eine Fortsetzung abgeschlossen ist.";
				if (kind === "maybeComputing")
					return "Eine Fortsetzung oder Löschung des Laufs ist unterwegs oder blieb ohne Antwort; was mit ihm geschieht, ist ungeklärt. Es wurde nichts gesendet; deine Schritte bleiben gemerkt. Eine Fortsetzung lässt sich in ihrer Ansicht klären.";
				if (kind === "toolWrites")
					return "Eines der Werkzeuge schreibt dieses Bild oder seine Arbeitskopie, oder tut es womöglich noch. Es wurde nichts gesendet; deine Schritte bleiben gemerkt.";
				if (kind === "replaced")
					return "Der Lauf wurde neu gerechnet, und das Backend hat das frühere Bild nicht mehr. Deine Schritte bleiben gemerkt und lassen sich auf das neue Ergebnis anwenden.";
				if (kind === "notShown")
					return "Das Backend hat das Bild nicht mehr im Speicher. Wähle den Lauf unter den Läufen, um weiterzumachen; deine Schritte bleiben gemerkt.";
				if (kind === "otherFolder")
					return `Das Backend kennt für einen Lauf dieser Kennung einen anderen Ordner.${more}`;
				if (kind === "aiUndid")
					return "Die KI hatte Schritte von Personen zurückgenommen. Sie sind wieder angewendet, und was die KI stattdessen getan hatte, ist weg.";
				if (kind === "notSaved")
					return `Der Schritt ist angewendet, das Backend konnte ihn aber nicht speichern.${more} Deine Schritte bleiben gemerkt. Mit jedem weiteren Schritt speichert das Backend wieder alle.`;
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
			pictureShare: "Höhe des Bildes",
			byAi: "KI",
			remove: "Zurücknehmen",
			removeOf: (step: string) => `${step} zurücknehmen`,
			askAi: "KI fragen",
			named: (command: string) => `Die KI schlägt den Befehl „${command}“ vor und überlässt dir die Werte.`,
			openNamed: "Befehl öffnen",

			wire: "Bild",
			wireNone: "Noch kein Ergebnis.",
			wireWhy: "Ein neues Ergebnis wird im Editor angeboten. Offene Schritte bleiben.",
		},
	},
	"editor",
);
