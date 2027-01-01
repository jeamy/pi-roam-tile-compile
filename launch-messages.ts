// The texts of starting, reporting and deleting runs and of allowing folders, a catalog of their own.
import { UNSEEN, unseenOf } from "./busy-messages.ts";
import { tileCompilePlugin } from "./plugin.ts";

/** The backend's own checks (`scan_routes.cpp`). */
const rails: Readonly<Record<"en" | "de", Readonly<Record<string, string>>>> = {
	en: { scan: "scan", config: "config", bge_pcc: "BGE and PCC", calibration: "calibration" },
	de: { scan: "Scan", config: "Config", bge_pcc: "BGE und PCC", calibration: "Kalibrierung" },
};
const parts = (what: string) => what.split("|") as [string, string];

export const launchMessages = tileCompilePlugin.messages(
	{
		en: {
			start: "New run",
			title: "New run",
			who: "Starting runs is for an Admin of this Pi.",
			reading: "Folders, config and running jobs are read; the backend checks the config.",
			failed: "Not everything needed could be read. Nothing was started.",
			again: "Check again",

			what: "Lights",
			folder: "Folder",
			files: "FITS files",
			filesCount: (n: string) => `${n} FITS files`,
			filter: (name: string) => `Filter ${name}`,
			pattern: "Pattern",
			folderRun: (name: string) => `Folder ${name}`,
			folders: "Folders",
			foldersAll: (n: number) => `All ${n} as a queue, one after the other`,
			folderAlone: (name: string) => `${name} alone, as a run of its own`,
			filters: "Filters",
			filtersAll: (n: number) => `All ${n} as a queue, one after the other`,
			filterAlone: (name: string) => `${name} alone, as a run of its own`,
			mode: "Colour mode",
			scan: "Scan",
			scanCurrent: (frames: string, mode: string, time: string) => `${frames} frames, ${mode}, ${time}`,
			scanNone: "none of these folders",
			calibration: "Calibration",
			calibrationNone: "off",
			calibrationOf: (kind: string) => ({ bias: "Bias", dark: "Dark", flat: "Flat" })[kind] ?? kind,
			flatsEach: "each filter its own",
			target: "Output",
			runsDir: "Output folder",
			ownDir: "the backend's own",
			unknownDir: "the backend's own, not told",
			name: "Run name",
			nameOf: (name: string) => `${name}_<date>_<time>`,
			nameQueue: (name: string) => `${name}_<date>_<time>/<filter>`,
			space: "Free space",
			spaceUnknown: "not told by the backend",
			lightsOpen: "Edit the lights",

			config: "Config",
			configDraft: (n: number) => (n === 1 ? "With 1 open change" : `With ${n} open changes`),
			configText: (n: number) =>
				n === 1
					? "Config of the AI's card, 1 value other than saved"
					: `Config of the AI's card, ${n} values other than saved`,
			configCard: "Config of the AI's card",
			configWhole: "The whole text",
			configSaved: "Saved config without the open changes",
			configOnly: "Saved config. There are no open changes.",
			configNote:
				"The run gets a config.yaml of its own. The shared config isn't saved; open changes stay in the draft.",
			last: (run: string, time: string) => `Last run over this folder: ${run}, ${time}`,
			lastNone: "No earlier run over this folder is listed.",
			lastQueue: "Not compared for a queue.",
			lastSame: "No differing values.",
			lastCount: (n: number) => (n === 1 ? "1 differing value" : `${n} differing values`),

			checks: "Check",
			ready: "Check: start possible.",
			blocked: "Check: start not possible.",
			hints: "Hints",
			errors: "Errors",
			warnings: "Warnings",
			pathIssues: "Paths",
			others: (runs: string) =>
				`Computed now: ${runs}. Two runs don't share files, but processor, memory, GPU and disk; each takes its memory limit for itself.`,
			obstacle: (code: string, what: string): string => {
				switch (code) {
					case "allOff":
						return "Every row of the list is switched off.";
					case "noInput":
						return what === "" ? "No input folder." : `Filter ${what}: no folder.`;
					case "relative":
						return `No absolute path: ${what}`;
					case "denied":
						return `The backend can't or may not read this folder: ${what}`;
					case "missing":
						return `Folder not found: ${what}`;
					case "noFolder":
						return `Not a folder: ${what}`;
					case "noFiles":
						return `No FITS files: ${what}`;
					case "runsDirDenied":
						return `The backend can't or may not use this output folder: ${what}`;
					case "foreign":
						return "The config was saved elsewhere since the draft was begun. Resolve it in the parameters, or start with the saved config.";
					case "unwritable":
						return `The text of the config can't take the change: ${what}`;
					case "noText":
						return "The card's text is no config.";
					case "noConfig":
						return "The saved config can't be read.";
					case "invalid":
						return "The config has errors.";
					case "path":
						return `Path of the config not found: ${what}`;
					case "queueIds":
						return "The backend doesn't say that its runner can compute a queue: the current one ends at the first filter (FORWARD_RUN_INVALID_ID). Start the filters one by one, each as a run of its own.";
					case "queueRuns":
						return "A queue of this table is still running.";
					case "program":
						return `The run would use another program than the saved config names: ${what}`;
					case "filterName":
						return `Not usable as a filter's name: ${what}`;
					case "sameId":
						return `Two filters would get the same run name: ${what}`;
					case "flatMissing":
						return `Flats are on, and these filters have none of their own: ${what}. Set them at each filter in the lights: a folder, a master file or a pattern. Else every filter would be divided by the flats of all.`;
					case "flatNoSource":
						return `Filter ${what}: its flats have no folder or file. A pattern alone needs the flat folder of the calibration.`;
					case "noFlats":
						return `No flats found: ${what}`;
					case "flatOldBackend":
						return "This backend doesn't take flats per filter and would leave them out. It has to be updated.";
					case "flatRefused":
						return `The backend can't use the flats of filter ${what}. Check folder, file and pattern at the filter.`;
					case "targetExists":
						return `The queue would write into a folder that isn't its own: ${what}. Choose another run name.`;
					case "runExists":
						return `There is a run or folder of this name: ${what}. Nothing in it was changed. Choose another run name.`;
					case "severalInputs":
						return `A single run reads one folder, not several: ${what}. Choose one, or make a filter with a folder of its own for each.`;
					case "patternAlone":
						return `A single run takes all files of its folder, more than the pattern ${what}. The filter needs a folder of its own.`;
					default:
						return "A start or a resume was sent without an answer. Whether it began is being looked up.";
				}
			},
			hint: (code: string, what: string): string => {
				const [a, b] = parts(what);
				switch (code) {
					case "noScan":
						return "No finished scan of these folders at this table.";
					case "scanOther":
						return `The scan is outdated: it was of ${what}.`;
					case "scanStale":
						return `The scan is outdated: ${a} FITS files now, ${b} when scanned.`;
					case "scanErrors":
						return "The scan found errors.";
					case "modeDiffers":
						return `Colour mode: ${a} by the scan, ${b} in the config.`;
					case "fewFrames":
						return `${a} files, fewer than the minimum of ${b} for a scan.`;
					case "noSource":
						return `Calibration without a source: ${what}`;
					case "runsDirNew":
						return `Output folder doesn't exist, the backend creates it: ${what}`;
					case "runsDirUnlisted":
						return `The backend lists only runs in ${what}. This one will be missing in the list of runs.`;
					case "renamed":
						return `Name in the file system: ${what}`;
					case "sameFiles":
						return `Filter ${what} takes the same files as another one.`;
					case "sameFlats":
						return what === ""
							? "All filters are divided by the same flats. This backend can't take flats per filter."
							: `Filter ${what} is divided by the same flats as another one.`;
					case "flatsOff":
						return "Filters have flats of their own, but the flat calibration is switched off.";
					case "guardrail":
						return `The backend's own check isn't fulfilled: ${rails.en[what] ?? what} (its last scan and the saved config).`;
					default:
						return `Another job is running: ${what}`;
				}
			},

			go: "Start …",
			confirmTitle: "Start this run?",
			confirmQueue: (n: number) => `Start ${n} runs, one after the other?`,
			confirmText: (name: string, files: string, config: string) => `${name}: ${files}. ${config}.`,
			confirmBeside: "Start beside the running computation",
			confirmGo: "Start now",
			started: (kind: string, words: string): string => {
				switch (kind) {
					case "started":
						return "Run started.";
					case "moved":
						return "Not started: lights, config or running jobs changed since the check. Checked again.";
					case "card":
						return "Not started: the AI's card can't be used.";
					case "beside":
						return "Not started: another run is being computed.";
					case "active":
						return `Not started: the backend says a run is being computed. ${words}`;
					case "recent":
					case "someRun":
						return `Not started. ${UNSEEN.en[kind]}`;
					case "stopping":
						return `Not started: the backend is still ending a run. ${words}`;
					case "deleting":
						return `Not started: the run's folder is being deleted. ${words}`;
					case "refused":
						return words === "" ? "Not started: the backend can't be reached." : `Not started: ${words}`;
					case "unclear":
						return "No answer from the backend. Whether the run started is being looked up; it is not sent again.";
					default:
						return "Not started: see the check.";
				}
			},
			launch: (state: string, id: string, time: string, words: string): string => {
				const what = `Start of ${id}, ${time}`;
				if (state === "sending") return `${what}: sent, no answer yet`;
				if (state === "started") return `${what}: started`;
				if (state === "refused") return `${what}: not started${words === "" ? "" : `, ${words}`}`;
				if (state === "unclear") return `${what}: no answer; whether it started is being looked up`;
				return `${what}: no job and no event found in the backend`;
			},

			queue: "Queue",
			queueDone: (done: number, of: number) => `${done} of ${of} runs finished`,
			queueState: (state: string): string => {
				if (state === "running") return "running";
				if (state === "ok") return "finished";
				if (state === "error") return "ended by an error; the remaining runs were not started";
				if (state === "cancelled") return "stopped; the remaining runs were not started";
				return "unknown: the backend was restarted and no longer has the queue";
			},
			queueItem: (state: string): string => {
				if (state === "running") return "running";
				if (state === "ok") return "finished";
				if (state === "error") return "failed";
				if (state === "cancelled") return "stopped";
				return "waiting";
			},
			queueNever: "not started",
			queueShow: (filter: string) => `Show the run of ${filter}`,
			queueStop: "Stop queue",
			queueStopTitle: "Stop the whole queue?",
			queueStopText:
				"The run in progress is ended, its phase in progress is lost. The waiting runs are not started.",
			queueStopGo: "Stop queue now",
			queueStopState: (state: string, words: string): string => {
				if (state === "sending") return "Stop sent, no answer yet";
				if (state === "requested") return "Stop requested, waiting for the end of the process";
				if (state === "refused") return `Stop not carried out${words === "" ? "" : `: ${words}`}`;
				return "Stop sent, no answer; its effect shows in the queue";
			},
			queueStopNone: "The queue isn't running any more.",

			report: "Create HTML report",
			reportAgain: "Create HTML report again",
			reportText:
				"The backend writes report.html and stats.json into the run's artifacts folder, replacing existing ones, and adds an entry to its learning history.",
			reportGo: "Create report",
			reportState: (state: string, time: string, words: string): string => {
				const what = `HTML report, ${time}`;
				if (state === "sending") return `${what}: sent, no answer yet`;
				if (state === "running") return `${what}: being created`;
				if (state === "done") return `${what}: created`;
				if (state === "unclear") return `${what}: no answer; its job is being looked up`;
				if (state === "notFound") return `${what}: no job found in the backend`;
				return `${what}: not created${words === "" ? "" : `, ${words}`}`;
			},
			reportFailed: (kind: string, words: string): string =>
				kind === "moved"
					? "Not created: the table was set to another backend meanwhile."
					: `Not created: the backend could not be read. ${words}`,
			reportNo: "Not possible now: the run is being computed or a report is being created.",

			delete: "Delete run …",
			deletePanel: "Delete run",
			deleteNote: "Removes the run's folder with all files, for good.",
			deleteTitle: (run: string) => `Delete ${run} for good?`,
			deleteText: (dir: string) => `The folder ${dir} is deleted with all files. There is no backup.`,
			deleteSize: (files: string, size: string) =>
				`${files}, ${size}. All of it is deleted, caches and hidden files too.`,
			deleteFiles: (files: string, all: boolean) => `${all ? "" : "At least "}${files} files`,
			deleteBytes: (size: string, unsized: string) =>
				unsized === "0" ? size : `at least ${size} (files without a known size: ${unsized})`,
			deleteForeign: "Files that no run creates itself, for example your own. They are deleted too:",
			deleteMore: (n: string) => `and ${n} more`,
			deleteUnseen:
				"Not all could be read. What is in these folders, including files of your own, is not known and is deleted too:",
			deleteUnsure:
				"Whether these lights and calibration files are outside the folder could not be determined. Check yourself; if they are in it, they are deleted too:",
			deleteMount:
				"A drive mounted inside this folder can't be detected and would be emptied too. Links that lead out of the folders allowed to the backend are not shown; only the link is deleted, not what it leads to.",
			deleteKept: "The backend keeps an archive of settings and key figures for its learning history.",
			deleteLights: (dir: string) => `Its lights are in another folder and stay: ${dir}`,
			deleteLightsUnknown:
				"The run's log doesn't tell where its lights were. Check yourself that no originals are in this folder.",
			deleteType: "Type the run's name to confirm",
			deleteGo: "Delete for good",
			deleteIncomplete: "The backend can't archive everything of this run:",
			deleteAnyway: "Delete although the archive is incomplete",
			deleteLook: (kind: string, what: string, words: string): string => {
				if (kind === "holdsRuns") return `Not possible: other runs are in this folder: ${what}`;
				if (kind === "runsRoot")
					return `Not possible: this is the folder for runs, an allowed folder or one above it: ${what}`;
				if (kind === "lightsInside")
					return `Not possible: with the folder, raw data would be lost too (lights, darks, flats or bias): ${what}`;
				if (kind === "active" && unseenOf(what) !== undefined) return `Not possible. ${UNSEEN.en[unseenOf(what)!]}`;
				if (kind === "active")
					return "Not possible: the run is computed, or was written to within the last 2 minutes.";
				if (kind === "notListed") return "Not possible: the backend doesn't list this run.";
				if (kind === "unclear")
					return "Not possible: a deletion or a resume was sent without an answer. What became of it is being looked up.";
				return `The run could not be checked. Nothing was deleted. ${words}`;
			},
			deleted: (kind: string, words: string): string => {
				switch (kind) {
					case "deleted":
						return "Run deleted.";
					case "mistyped":
						return "Not deleted: the name doesn't match.";
					case "notListed":
						return "Not deleted: the backend doesn't list this run.";
					case "active":
						return "Not deleted: the run is computed, a report is being created, or it was just written to.";
					case "recent":
					case "someRun":
						return `Not deleted. ${UNSEEN.en[kind]}`;
					case "rawInside":
						return "Not deleted: with the folder, raw data would be lost too (lights, darks, flats or bias). It needs another place before.";
					case "mounted":
						return `Not deleted: a drive or folder is mounted in the run's folder, and would be emptied too: ${words}. Unmount it first.`;
					case "mountedLate":
						return `Deleted in part: a drive or folder was mounted in the run's folder meanwhile: ${words}. Nothing on it was touched. Unmount it, then delete the rest.`;
					case "twoFolders":
						return `Not deleted: this run's id stands for several folders at the backend: ${words}`;
					case "linked":
						return `Not deleted: the run's folder is a link. The link and the files it leads to are still there: ${words}. The run can be deleted only at that place.`;
					case "incomplete":
						return "Not deleted: the archive would be incomplete.";
					case "identity":
						return "Not deleted: the backend can't assign the folder to one run. It has to be linked again in tile_compile's own page.";
					case "snapshot":
						return `Not deleted: the archive could not be written. ${words}`;
					case "otherFolder":
						return "Not deleted: the backend has another folder for this run id.";
					case "moved":
						return "Not deleted: the run, its folder or the backend changed since it was looked at. Close this and look again.";
					case "partial":
						return `Not deleted completely. Still there: ${words}`;
					case "inUse":
						return `Not deleted: the live editor or one of the tools is at files in this folder: ${words}. End editing, or wait for the tool.`;
					case "holdsRuns":
						return `Not deleted: other runs are in this folder: ${words}`;
					case "runsRoot":
						return `Not deleted: this is the folder for runs, an allowed folder or one above it: ${words}`;
					case "lightsInside":
						return `Not deleted: with the folder, raw data would be lost too (lights, darks, flats or bias): ${words}`;
					case "failed":
						return `Not deleted: the run could not be checked. ${words}`;
					case "unclear":
						return "No answer from the backend. Whether the run was deleted is being looked up; it is not sent again.";
					default:
						return words === "" ? "Not deleted: the backend can't be reached." : `Not deleted: ${words}`;
				}
			},
			deletion: (state: string, run: string, words: string): string => {
				if (state === "sending") return `Deletion of ${run}: sent, no answer yet`;
				if (state === "deleted") return `${run}: deleted`;
				if (state === "unclear") return `Deletion of ${run}: no answer; being looked up`;
				if (state === "partial") return `${run}: not deleted completely. Still there: ${words}`;
				if (state === "away")
					return `Deletion of ${run}: the folder can't be found, and there is no proof that it was deleted. Is its drive connected?`;
				if (state === "notFound") return `Deletion of ${run}: the run is still there with all files`;
				return `Deletion of ${run}: not carried out${words === "" ? "" : `, ${words}`}`;
			},

			grant: "Allow a folder …",
			grantTitle: "Allow this folder?",
			grantPath: "Folder to allow",
			grantText:
				"The backend may then read this folder and everything below it, for all users of the backend. Allowed folders also count as output folders for runs, and runs in them can be deleted. The permission is stored permanently; it can't be withdrawn here.",
			grantUndo:
				"To withdraw it: remove the folder's line from the file .allowed_roots in tile_compile's project folder (or the file TILE_COMPILE_ALLOWED_ROOTS_FILE names) and restart the backend.",
			grantCheck: "Check where it leads",
			grantUnchecked: "Not allowed: check first where the path leads.",
			grantTarget: (path: string) => `This folder will be allowed: ${path}`,
			grantLinked: (path: string) =>
				`The path contains a link. This other folder will be allowed, with everything below it: ${path}`,
			grantUnknown: (path: string) =>
				`The backend doesn't tell where ${path} leads. If the path contains a link, the folder it leads to is allowed instead, in the worst case the whole machine. Continue only if you know there is no link.`,
			grantGo: "Allow permanently",
			granted: (kind: string, path: string, words: string): string => {
				switch (kind) {
					case "granted":
						return `Allowed: ${path}`;
					case "linked":
						return `Allowed was another folder than shown, as the path contains a link: ${path}`;
					case "leads":
						return `Not allowed: the path leads to ${path}, a system folder, a folder of all users or the root.`;
					case "moved":
						return "Not allowed: the path leads elsewhere by now, or the backend was changed. Check again.";
					case "dots":
						return "Not allowed: the path must not contain . or .. as a part.";
					case "system":
						return "Not allowed: a folder of the operating system or of all users. Choose a folder with your own data.";
					case "control":
						return "Not allowed: the path has a line break or another control character in it.";
					case "tooWide":
						return `Not allowed: the backend doesn't allow this folder as a whole: ${path}. Choose the folder with your data below it.`;
					case "already":
						return `Already allowed: ${path}`;
					case "relative":
						return "Not allowed: an absolute path is needed.";
					case "whole":
						return "Not allowed: the root would open the whole machine. Choose a folder below it.";
					case "missing":
						return `Not allowed: folder not found: ${path}`;
					case "noFolder":
						return `Not allowed: not a folder: ${path}`;
					case "unclear":
						return `No answer from the backend, and the folder can't be read. Whether ${path} was allowed is not known; open it again to see.`;
					default:
						return words === "" ? "Not allowed: the backend can't be reached." : `Not allowed: ${words}`;
				}
			},
		},
		de: {
			start: "Neuer Lauf",
			title: "Neuer Lauf",
			who: "Läufe starten darf ein Admin dieses Pi.",
			reading: "Ordner, Config und laufende Jobs werden gelesen, das Backend prüft die Config.",
			failed: "Nicht alles Nötige ließ sich lesen. Es wurde nichts gestartet.",
			again: "Neu prüfen",

			what: "Lights",
			folder: "Ordner",
			files: "FITS-Dateien",
			filesCount: (n: string) => `${n} FITS-Dateien`,
			filter: (name: string) => `Filter ${name}`,
			pattern: "Muster",
			folderRun: (name: string) => `Ordner ${name}`,
			folders: "Ordner",
			foldersAll: (n: number) => `Alle ${n} als Queue nacheinander`,
			folderAlone: (name: string) => `Nur ${name}, als eigener Lauf`,
			filters: "Filter",
			filtersAll: (n: number) => `Alle ${n} als Queue nacheinander`,
			filterAlone: (name: string) => `Nur ${name}, als eigener Lauf`,
			mode: "Farbmodus",
			scan: "Scan",
			scanCurrent: (frames: string, mode: string, time: string) => `${frames} Frames, ${mode}, ${time}`,
			scanNone: "keiner zu diesen Ordnern",
			calibration: "Kalibrierung",
			calibrationNone: "aus",
			calibrationOf: (kind: string) => ({ bias: "Bias", dark: "Dark", flat: "Flat" })[kind] ?? kind,
			flatsEach: "je Filter eigene",
			target: "Ausgabe",
			runsDir: "Ausgabeordner",
			ownDir: "der des Backends",
			unknownDir: "der des Backends, nicht genannt",
			name: "Laufname",
			nameOf: (name: string) => `${name}_<Datum>_<Uhrzeit>`,
			nameQueue: (name: string) => `${name}_<Datum>_<Uhrzeit>/<Filter>`,
			space: "Freier Platz",
			spaceUnknown: "vom Backend nicht genannt",
			lightsOpen: "Lights bearbeiten",

			config: "Config",
			configDraft: (n: number) => (n === 1 ? "Mit 1 offenen Änderung" : `Mit ${n} offenen Änderungen`),
			configText: (n: number) =>
				n === 1
					? "Config der KI-Karte, 1 Wert anders als gespeichert"
					: `Config der KI-Karte, ${n} Werte anders als gespeichert`,
			configCard: "Config der KI-Karte",
			configWhole: "Der ganze Text",
			configSaved: "Gespeicherte Config ohne die offenen Änderungen",
			configOnly: "Gespeicherte Config. Es gibt keine offenen Änderungen.",
			configNote:
				"Der Lauf bekommt eine eigene config.yaml. Die gemeinsame Config wird nicht gespeichert, offene Änderungen bleiben im Entwurf.",
			last: (run: string, time: string) => `Letzter Lauf über diesen Ordner: ${run}, ${time}`,
			lastNone: "Kein früherer Lauf über diesen Ordner in der Liste.",
			lastQueue: "Für eine Queue nicht verglichen.",
			lastSame: "Keine abweichenden Werte.",
			lastCount: (n: number) => (n === 1 ? "1 abweichender Wert" : `${n} abweichende Werte`),

			checks: "Prüfung",
			ready: "Prüfung: Start möglich.",
			blocked: "Prüfung: Start nicht möglich.",
			hints: "Hinweise",
			errors: "Fehler",
			warnings: "Warnungen",
			pathIssues: "Pfade",
			others: (runs: string) =>
				`Rechnet gerade: ${runs}. Zwei Läufe teilen sich keine Dateien, aber Prozessor, Speicher, GPU und Platte; jeder nimmt sein Speicherlimit für sich.`,
			obstacle: (code: string, what: string): string => {
				switch (code) {
					case "allOff":
						return "Alle Zeilen der Liste sind abgeschaltet.";
					case "noInput":
						return what === "" ? "Kein Eingabeordner." : `Filter ${what}: kein Ordner.`;
					case "relative":
						return `Kein absoluter Pfad: ${what}`;
					case "denied":
						return `Das Backend kann oder darf diesen Ordner nicht lesen: ${what}`;
					case "missing":
						return `Ordner nicht gefunden: ${what}`;
					case "noFolder":
						return `Kein Ordner: ${what}`;
					case "noFiles":
						return `Keine FITS-Dateien: ${what}`;
					case "runsDirDenied":
						return `Das Backend kann oder darf diesen Ausgabeordner nicht verwenden: ${what}`;
					case "foreign":
						return "Die Config wurde seit Beginn des Entwurfs von anderer Seite gespeichert. In den Parametern klären oder mit der gespeicherten Config starten.";
					case "unwritable":
						return `Der Text der Config nimmt die Änderung nicht auf: ${what}`;
					case "noText":
						return "Der Text der Karte ist keine Config.";
					case "noConfig":
						return "Die gespeicherte Config ist nicht lesbar.";
					case "invalid":
						return "Die Config hat Fehler.";
					case "path":
						return `Pfad aus der Config nicht gefunden: ${what}`;
					case "queueIds":
						return "Das Backend zeigt nicht an, dass sein Runner eine Queue rechnen kann: Der heutige bricht beim ersten Filter ab (FORWARD_RUN_INVALID_ID). Die Filter einzeln starten, jeden als eigenen Lauf.";
					case "queueRuns":
						return "Eine Queue dieses Tisches läuft noch.";
					case "program":
						return `Der Lauf würde ein anderes Programm ausführen, als die gespeicherte Config nennt: ${what}`;
					case "filterName":
						return `Als Filtername nicht verwendbar: ${what}`;
					case "sameId":
						return `Zwei Filter bekämen denselben Laufnamen: ${what}`;
					case "flatMissing":
						return `Flats sind eingeschaltet, und diese Filter haben keine eigenen: ${what}. Bei jedem Filter in den Lights einen Ordner, eine Master-Datei oder ein Muster angeben. Sonst würde jeder Filter durch die Flats aller geteilt.`;
					case "flatNoSource":
						return `Filter ${what}: Für seine Flats fehlt Ordner oder Datei. Ein Muster allein braucht den Flat-Ordner der Kalibrierung.`;
					case "noFlats":
						return `Keine Flats gefunden: ${what}`;
					case "flatOldBackend":
						return "Dieses Backend kennt keine Flats je Filter und würde sie weglassen. Es muss aktualisiert werden.";
					case "flatRefused":
						return `Das Backend kann die Flats des Filters ${what} nicht verwenden. Ordner, Datei und Muster beim Filter prüfen.`;
					case "targetExists":
						return `Die Queue würde in einen Ordner schreiben, der nicht ihr gehört: ${what}. Einen anderen Laufnamen wählen.`;
					case "runExists":
						return `Einen Lauf oder Ordner dieses Namens gibt es schon: ${what}. Darin wurde nichts geändert. Einen anderen Laufnamen wählen.`;
					case "severalInputs":
						return `Ein einzelner Lauf liest einen Ordner, nicht mehrere: ${what}. Einen davon wählen oder für jeden einen Filter mit eigenem Ordner anlegen.`;
					case "patternAlone":
						return `Ein einzelner Lauf nimmt alle Dateien seines Ordners, mehr als das Muster ${what}. Der Filter braucht einen eigenen Ordner.`;
					default:
						return "Ein Start oder eine Fortsetzung wurde ohne Antwort gesendet. Ob sie begonnen hat, wird nachgesehen.";
				}
			},
			hint: (code: string, what: string): string => {
				const [a, b] = parts(what);
				switch (code) {
					case "noScan":
						return "Kein abgeschlossener Scan dieser Ordner an diesem Tisch.";
					case "scanOther":
						return `Scan veraltet: Er gilt für ${what}.`;
					case "scanStale":
						return `Scan veraltet: jetzt ${a} FITS-Dateien, beim Scan ${b}.`;
					case "scanErrors":
						return "Der Scan hat Fehler gefunden.";
					case "modeDiffers":
						return `Farbmodus: ${a} laut Scan, ${b} in der Config.`;
					case "fewFrames":
						return `${a} Dateien, weniger als die Mindestanzahl ${b} für den Scan.`;
					case "noSource":
						return `Kalibrierung ohne Quelle: ${what}`;
					case "runsDirNew":
						return `Ausgabeordner nicht vorhanden, das Backend legt ihn an: ${what}`;
					case "runsDirUnlisted":
						return `Das Backend listet nur Läufe in ${what}. Dieser wird in der Laufliste fehlen.`;
					case "renamed":
						return `Name im Dateisystem: ${what}`;
					case "sameFiles":
						return `Filter ${what} nimmt dieselben Dateien wie ein anderer.`;
					case "sameFlats":
						return what === ""
							? "Alle Filter werden durch dieselben Flats geteilt. Dieses Backend nimmt keine Flats je Filter."
							: `Filter ${what} wird durch dieselben Flats geteilt wie ein anderer.`;
					case "flatsOff":
						return "Bei Filtern sind eigene Flats angegeben, die Flat-Kalibrierung ist aber ausgeschaltet.";
					case "guardrail":
						return `Eigene Prüfung des Backends nicht erfüllt: ${rails.de[what] ?? what} (sein letzter Scan und die gespeicherte Config).`;
					default:
						return `Ein anderer Job läuft: ${what}`;
				}
			},

			go: "Starten …",
			confirmTitle: "Diesen Lauf starten?",
			confirmQueue: (n: number) => `${n} Läufe nacheinander starten?`,
			confirmText: (name: string, files: string, config: string) => `${name}: ${files}. ${config}.`,
			confirmBeside: "Neben der laufenden Berechnung starten",
			confirmGo: "Jetzt starten",
			started: (kind: string, words: string): string => {
				switch (kind) {
					case "started":
						return "Lauf gestartet.";
					case "moved":
						return "Nicht gestartet: Lights, Config oder laufende Jobs haben sich seit der Prüfung geändert. Neu geprüft.";
					case "card":
						return "Nicht gestartet: Die Karte der KI ist nicht verwendbar.";
					case "beside":
						return "Nicht gestartet: Ein anderer Lauf rechnet.";
					case "active":
						return `Nicht gestartet: Das Backend meldet einen rechnenden Lauf. ${words}`;
					case "recent":
					case "someRun":
						return `Nicht gestartet. ${UNSEEN.de[kind]}`;
					case "stopping":
						return `Nicht gestartet: Das Backend beendet noch einen Lauf. ${words}`;
					case "deleting":
						return `Nicht gestartet: Der Ordner des Laufs wird gerade gelöscht. ${words}`;
					case "refused":
						return words === "" ? "Nicht gestartet: Backend nicht erreichbar." : `Nicht gestartet: ${words}`;
					case "unclear":
						return "Keine Antwort vom Backend. Ob der Lauf gestartet ist, wird nachgesehen; er wird nicht noch einmal gesendet.";
					default:
						return "Nicht gestartet: siehe Prüfung.";
				}
			},
			launch: (state: string, id: string, time: string, words: string): string => {
				const what = `Start von ${id}, ${time}`;
				if (state === "sending") return `${what}: gesendet, noch keine Antwort`;
				if (state === "started") return `${what}: gestartet`;
				if (state === "refused") return `${what}: nicht gestartet${words === "" ? "" : `, ${words}`}`;
				if (state === "unclear") return `${what}: keine Antwort; ob er gestartet ist, wird nachgesehen`;
				return `${what}: kein Job und kein Ereignis im Backend gefunden`;
			},

			queue: "Queue",
			queueDone: (done: number, of: number) => `${done} von ${of} Läufen fertig`,
			queueState: (state: string): string => {
				if (state === "running") return "läuft";
				if (state === "ok") return "fertig";
				if (state === "error") return "durch Fehler beendet; die übrigen Läufe wurden nicht gestartet";
				if (state === "cancelled") return "gestoppt; die übrigen Läufe wurden nicht gestartet";
				return "unbekannt: Das Backend wurde neu gestartet und kennt die Queue nicht mehr";
			},
			queueItem: (state: string): string => {
				if (state === "running") return "läuft";
				if (state === "ok") return "fertig";
				if (state === "error") return "fehlgeschlagen";
				if (state === "cancelled") return "gestoppt";
				return "wartet";
			},
			queueNever: "nicht gestartet",
			queueShow: (filter: string) => `Lauf von ${filter} zeigen`,
			queueStop: "Queue stoppen",
			queueStopTitle: "Ganze Queue stoppen?",
			queueStopText:
				"Der laufende Lauf wird beendet, seine Phase in Arbeit geht verloren. Die wartenden Läufe starten nicht.",
			queueStopGo: "Queue jetzt stoppen",
			queueStopState: (state: string, words: string): string => {
				if (state === "sending") return "Stopp gesendet, noch keine Antwort";
				if (state === "requested") return "Stopp angefordert, wartet auf das Ende des Prozesses";
				if (state === "refused") return `Stopp nicht ausgeführt${words === "" ? "" : `: ${words}`}`;
				return "Stopp gesendet, keine Antwort; die Wirkung zeigt die Queue";
			},
			queueStopNone: "Die Queue läuft nicht mehr.",

			report: "HTML-Bericht erstellen",
			reportAgain: "HTML-Bericht neu erstellen",
			reportText:
				"Das Backend schreibt report.html und stats.json in den Ordner artifacts des Laufs, ersetzt vorhandene und ergänzt seine Lernhistorie um einen Eintrag.",
			reportGo: "Bericht erstellen",
			reportState: (state: string, time: string, words: string): string => {
				const what = `HTML-Bericht, ${time}`;
				if (state === "sending") return `${what}: gesendet, noch keine Antwort`;
				if (state === "running") return `${what}: wird erstellt`;
				if (state === "done") return `${what}: erstellt`;
				if (state === "unclear") return `${what}: keine Antwort; der Job wird gesucht`;
				if (state === "notFound") return `${what}: kein Job im Backend gefunden`;
				return `${what}: nicht erstellt${words === "" ? "" : `, ${words}`}`;
			},
			reportFailed: (kind: string, words: string): string =>
				kind === "moved"
					? "Nicht erstellt: Der Tisch wurde inzwischen auf ein anderes Backend gestellt."
					: `Nicht erstellt: Das Backend ließ sich nicht lesen. ${words}`,
			reportNo: "Zurzeit nicht möglich: Der Lauf rechnet, oder ein Bericht wird erstellt.",

			delete: "Lauf löschen …",
			deletePanel: "Lauf löschen",
			deleteNote: "Entfernt den Ordner des Laufs mit allen Dateien. Das ist endgültig.",
			deleteTitle: (run: string) => `${run} endgültig löschen?`,
			deleteText: (dir: string) => `Der Ordner ${dir} wird mit allen Dateien gelöscht. Es gibt keine Sicherung.`,
			deleteSize: (files: string, size: string) =>
				`${files}, ${size}. Alles davon wird gelöscht, auch Zwischenspeicher und versteckte Dateien.`,
			deleteFiles: (files: string, all: boolean) => `${all ? "" : "Mindestens "}${files} Dateien`,
			deleteBytes: (size: string, unsized: string) =>
				unsized === "0" ? size : `mindestens ${size} (Dateien ohne bekannte Größe: ${unsized})`,
			deleteForeign: "Dateien, die kein Lauf selbst anlegt, zum Beispiel eigene. Sie werden mitgelöscht:",
			deleteMore: (n: string) => `und ${n} weitere`,
			deleteUnseen:
				"Nicht alles ließ sich lesen. Was in diesen Ordnern liegt, auch eigene Dateien, ist nicht bekannt und wird mitgelöscht:",
			deleteUnsure:
				"Ob diese Lights und Kalibrierdateien außerhalb des Ordners liegen, ließ sich nicht feststellen. Selbst prüfen; liegen sie darin, werden sie mitgelöscht:",
			deleteMount:
				"Ein in diesem Ordner eingehängtes Laufwerk ist nicht erkennbar und würde mit geleert. Links, die aus den freigegebenen Ordnern hinausführen, werden nicht angezeigt; gelöscht wird nur der Link, nicht sein Ziel.",
			deleteKept: "Das Backend behält für seine Lernhistorie ein Archiv mit Einstellungen und Kennzahlen.",
			deleteLights: (dir: string) => `Seine Lights liegen in einem anderen Ordner und bleiben: ${dir}`,
			deleteLightsUnknown:
				"Das Protokoll des Laufs nennt den Ordner der Lights nicht. Selbst prüfen, dass keine Originale in diesem Ordner liegen.",
			deleteType: "Zur Bestätigung den Laufnamen eintippen",
			deleteGo: "Endgültig löschen",
			deleteIncomplete: "Das Backend kann nicht alles von diesem Lauf archivieren:",
			deleteAnyway: "Trotz unvollständigen Archivs löschen",
			deleteLook: (kind: string, what: string, words: string): string => {
				if (kind === "holdsRuns") return `Nicht möglich: In diesem Ordner liegen weitere Läufe: ${what}`;
				if (kind === "runsRoot")
					return `Nicht möglich: Das ist der Ordner für Läufe, ein freigegebener Ordner oder einer darüber: ${what}`;
				if (kind === "lightsInside")
					return `Nicht möglich: Mit dem Ordner gingen auch Rohdaten verloren (Lights, Darks, Flats oder Bias): ${what}`;
				if (kind === "active" && unseenOf(what) !== undefined)
					return `Nicht möglich. ${UNSEEN.de[unseenOf(what)!]}`;
				if (kind === "active")
					return "Nicht möglich: Der Lauf rechnet oder wurde in den letzten 2 Minuten beschrieben.";
				if (kind === "notListed") return "Nicht möglich: Das Backend führt diesen Lauf nicht auf.";
				if (kind === "unclear")
					return "Nicht möglich: Ein Löschen oder eine Fortsetzung wurde ohne Antwort gesendet. Was daraus wurde, wird nachgesehen.";
				return `Der Lauf ließ sich nicht prüfen. Es wurde nichts gelöscht. ${words}`;
			},
			deleted: (kind: string, words: string): string => {
				switch (kind) {
					case "deleted":
						return "Lauf gelöscht.";
					case "mistyped":
						return "Nicht gelöscht: Der Name stimmt nicht überein.";
					case "notListed":
						return "Nicht gelöscht: Das Backend führt diesen Lauf nicht auf.";
					case "active":
						return "Nicht gelöscht: Der Lauf rechnet, ein Bericht wird erstellt, oder er wurde gerade beschrieben.";
					case "recent":
					case "someRun":
						return `Nicht gelöscht. ${UNSEEN.de[kind]}`;
					case "rawInside":
						return "Nicht gelöscht: Mit dem Ordner gingen auch Rohdaten verloren (Lights, Darks, Flats oder Bias). Sie brauchen vorher einen anderen Platz.";
					case "mounted":
						return `Nicht gelöscht: Im Ordner des Laufs ist ein Laufwerk oder Ordner eingehängt, der mit geleert würde: ${words}. Zuerst aushängen.`;
					case "incomplete":
						return "Nicht gelöscht: Das Archiv wäre unvollständig.";
					case "identity":
						return "Nicht gelöscht: Das Backend kann den Ordner keinem einzelnen Lauf zuordnen. Er ist in der bestehenden Oberfläche neu zu verknüpfen.";
					case "snapshot":
						return `Nicht gelöscht: Das Archiv ließ sich nicht schreiben. ${words}`;
					case "otherFolder":
						return "Nicht gelöscht: Das Backend hat zu dieser Laufkennung einen anderen Ordner.";
					case "mountedLate":
						return `Teilweise gelöscht: Inzwischen wurde im Ordner des Laufs ein Laufwerk oder Ordner eingehängt: ${words}. Darauf wurde nichts angerührt. Erst aushängen, dann den Rest löschen.`;
					case "twoFolders":
						return `Nicht gelöscht: Die Kennung dieses Laufs steht beim Backend für mehrere Ordner: ${words}`;
					case "linked":
						return `Nicht gelöscht: Der Ordner des Laufs ist ein Link. Der Link und die Dateien, auf die er zeigt, sind noch da: ${words}. Löschen lässt sich der Lauf nur an diesem Ort.`;
					case "moved":
						return "Nicht gelöscht: Lauf, Ordner oder Backend haben sich seit dem Ansehen geändert. Schließen und neu ansehen.";
					case "partial":
						return `Unvollständig gelöscht. Noch vorhanden: ${words}`;
					case "inUse":
						return `Nicht gelöscht: Der Live-Editor oder ein Werkzeug arbeitet an Dateien in diesem Ordner: ${words}. Bearbeitung beenden oder das Werkzeug abwarten.`;
					case "holdsRuns":
						return `Nicht gelöscht: In diesem Ordner liegen weitere Läufe: ${words}`;
					case "runsRoot":
						return `Nicht gelöscht: Das ist der Ordner für Läufe, ein freigegebener Ordner oder einer darüber: ${words}`;
					case "lightsInside":
						return `Nicht gelöscht: Mit dem Ordner gingen auch Rohdaten verloren (Lights, Darks, Flats oder Bias): ${words}`;
					case "failed":
						return `Nicht gelöscht: Der Lauf ließ sich nicht prüfen. ${words}`;
					case "unclear":
						return "Keine Antwort vom Backend. Ob der Lauf gelöscht ist, wird nachgesehen; es wird nicht noch einmal gesendet.";
					default:
						return words === "" ? "Nicht gelöscht: Backend nicht erreichbar." : `Nicht gelöscht: ${words}`;
				}
			},
			deletion: (state: string, run: string, words: string): string => {
				if (state === "sending") return `Löschen von ${run}: gesendet, noch keine Antwort`;
				if (state === "deleted") return `${run}: gelöscht`;
				if (state === "unclear") return `Löschen von ${run}: keine Antwort; es wird nachgesehen`;
				if (state === "partial") return `${run}: unvollständig gelöscht. Noch vorhanden: ${words}`;
				if (state === "away")
					return `Löschen von ${run}: Der Ordner ist nicht auffindbar, und nichts belegt, dass er gelöscht wurde. Ist sein Laufwerk verbunden?`;
				if (state === "notFound") return `Löschen von ${run}: Der Lauf ist noch mit allen Dateien vorhanden`;
				return `Löschen von ${run}: nicht ausgeführt${words === "" ? "" : `, ${words}`}`;
			},

			grant: "Ordner freigeben …",
			grantTitle: "Diesen Ordner freigeben?",
			grantPath: "Freizugebender Ordner",
			grantText:
				"Das Backend darf danach diesen Ordner und alles darunter lesen, für alle Nutzer des Backends. Freigegebene Ordner gelten auch als Ausgabeordner für Läufe, und Läufe darin lassen sich löschen. Die Freigabe wird dauerhaft gespeichert und lässt sich hier nicht zurücknehmen.",
			grantUndo:
				"Zurücknehmen: die Zeile des Ordners aus der Datei .allowed_roots im Projektordner von tile_compile entfernen (oder aus der Datei, die TILE_COMPILE_ALLOWED_ROOTS_FILE nennt) und das Backend neu starten.",
			grantCheck: "Ziel prüfen",
			grantUnchecked: "Nicht freigegeben: Zuerst prüfen, wohin der Pfad führt.",
			grantTarget: (path: string) => `Freigegeben wird dieser Ordner: ${path}`,
			grantLinked: (path: string) =>
				`Der Pfad enthält einen Link. Freigegeben wird dieser andere Ordner mit allem darunter: ${path}`,
			grantUnknown: (path: string) =>
				`Das Backend nennt nicht, wohin ${path} führt. Enthält der Pfad einen Link, wird dessen Ziel freigegeben, im schlimmsten Fall der ganze Rechner. Nur fortfahren, wenn sicher kein Link darin ist.`,
			grantGo: "Dauerhaft freigeben",
			granted: (kind: string, path: string, words: string): string => {
				switch (kind) {
					case "granted":
						return `Freigegeben: ${path}`;
					case "linked":
						return `Freigegeben wurde ein anderer Ordner als gezeigt, weil der Pfad einen Link enthält: ${path}`;
					case "leads":
						return `Nicht freigegeben: Der Pfad führt zu ${path}, einem Systemordner, einem Ordner aller Benutzer oder der Wurzel.`;
					case "moved":
						return "Nicht freigegeben: Der Pfad führt inzwischen woandershin, oder das Backend wurde gewechselt. Neu prüfen.";
					case "dots":
						return "Nicht freigegeben: Der Pfad darf . oder .. nicht als Teil enthalten.";
					case "system":
						return "Nicht freigegeben: Ordner des Betriebssystems oder aller Benutzer. Einen Ordner mit eigenen Daten wählen.";
					case "control":
						return "Nicht freigegeben: Im Pfad steckt ein Zeilenumbruch oder ein anderes Steuerzeichen.";
					case "tooWide":
						return `Nicht freigegeben: Diesen Ordner gibt das Backend nicht als Ganzes frei: ${path}. Einen Ordner darunter mit den eigenen Daten wählen.`;
					case "already":
						return `Schon freigegeben: ${path}`;
					case "relative":
						return "Nicht freigegeben: Ein absoluter Pfad ist nötig.";
					case "whole":
						return "Nicht freigegeben: Die Wurzel gäbe den ganzen Rechner frei. Einen Ordner darunter wählen.";
					case "missing":
						return `Nicht freigegeben: Ordner nicht gefunden: ${path}`;
					case "noFolder":
						return `Nicht freigegeben: kein Ordner: ${path}`;
					case "unclear":
						return `Keine Antwort vom Backend, und der Ordner ist nicht lesbar. Ob ${path} freigegeben wurde, ist nicht bekannt; neu öffnen zeigt es.`;
					default:
						return words === "" ? "Nicht freigegeben: Backend nicht erreichbar." : `Nicht freigegeben: ${words}`;
				}
			},
		},
	},
	"launch",
);
