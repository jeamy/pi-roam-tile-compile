// The texts of the protocol and of how a run ended, a catalog of their own.
import type { Known } from "./known-messages.ts";
import { tileCompilePlugin } from "./plugin.ts";

/** The signals an exit code above 128 stands for, where that is certain. */
const SIGNALS: Readonly<Record<number, string>> = { 137: "SIGKILL", 139: "SIGSEGV", 143: "SIGTERM" };
const code = (n: number) => (SIGNALS[n] === undefined ? String(n) : `${n} (${SIGNALS[n]})`);

const kinds: Readonly<Record<"en" | "de", Readonly<Record<string, string>>>> = {
	en: {
		stopped: "Stopped",
		failed: "Failed",
		vanished: "Process ended without an end in the log",
		unseen: "Backend finds no running process",
		unknown: "Ended, kind unknown",
	},
	de: {
		stopped: "Gestoppt",
		failed: "Fehlgeschlagen",
		vanished: "Prozess beendet ohne Endmeldung",
		unseen: "Backend findet keinen laufenden Prozess",
		unknown: "Beendet, Art unbekannt",
	},
};
/** For the kinds whose words are too long for a row of the list. */
const briefs: typeof kinds = {
	en: { vanished: "Process ended", unseen: "No process found", unknown: "Ended" },
	de: { vanished: "Prozess beendet", unseen: "Kein Prozess gefunden", unknown: "Beendet" },
};
const sources: Readonly<Record<"en" | "de", Readonly<Record<string, string>>>> = {
	en: {
		runEnd: "log, run_end",
		resumeEnd: "log, resume_end",
		phaseEnd: "log, phase_end",
		errorEvent: "log, error",
		job: "backend's job",
		stopEvent: "stop request to the backend",
		status: "run status",
		none: "none",
	},
	de: {
		runEnd: "Protokoll, run_end",
		resumeEnd: "Protokoll, resume_end",
		phaseEnd: "Protokoll, phase_end",
		errorEvent: "Protokoll, error",
		job: "Job des Backends",
		stopEvent: "Stopp-Anforderung an das Backend",
		status: "Laufstatus",
		none: "keine",
	},
};
const silent: Readonly<Record<"en" | "de", Readonly<Record<string, string>>>> = {
	en: {
		logNoEnd: "log (no end)",
		logUnread: "log (not readable)",
		jobNone: "job (not in the backend, which drops its jobs when it restarts)",
		jobOld: "job (of an earlier attempt)",
		jobUnread: "job (not readable)",
		stopNone: "stop requests (none)",
		stopOld: "stop requests (none for the last attempt)",
		stopUnread: "stop requests (not readable)",
		statusNone: "run status",
		statusUnread: "run status (not readable)",
	},
	de: {
		logNoEnd: "Protokoll (keine Endmeldung)",
		logUnread: "Protokoll (nicht lesbar)",
		jobNone: "Job (nicht im Backend, nach dessen Neustart sind Jobs gelöscht)",
		jobOld: "Job (gehört zu einem früheren Versuch)",
		jobUnread: "Job (nicht lesbar)",
		stopNone: "Stopp-Anforderungen (keine)",
		stopOld: "Stopp-Anforderungen (keine zum letzten Versuch)",
		stopUnread: "Stopp-Anforderungen (nicht lesbar)",
		statusNone: "Laufstatus",
		statusUnread: "Laufstatus (nicht lesbar)",
	},
};

export const protocolMessages = tileCompilePlugin.messages(
	{
		en: {
			known: (known: Known): string => {
				if (known.code === "flatFilters") {
					const way = known.several
						? "Lights of several filters need a run each, with flats of the same filter."
						: "Give this filter its own flats: at the filter in the lights, or as folder, master file or pattern in the calibration.";
					return `Lights and flats differ in their filter. Lights: ${known.lights}. Flats: ${known.flats}. The run ended before it calibrated anything. ${way} If they do belong together, correct FILTER in the headers.`;
				}
				return known.code === "flatUnchecked"
					? `Nobody could compare the filters of lights and flats: the ${known.where} have no FILTER in their headers. The run uses these flats all the same. Check that they fit.`
					: `The filters of lights and flats were compared, but not for every file: ${known.file} has no FILTER in its header.`;
			},
			knownBrief: (known: Known): string =>
				known.code === "flatFilters"
					? `lights and flats differ in their filter: lights ${known.lights}, flats ${known.flats}`
					: known.code === "flatUnchecked"
						? `filters of lights and flats not compared: no FILTER in the ${known.where}`
						: `no FILTER in ${known.file}`,
			factOriginal: "As the runner wrote it",
			errorsCount: (n: number) => (n === 1 ? "1 error" : `${n} errors`),
			warningsCount: (n: number) => (n === 1 ? "1 warning" : `${n} warnings`),
			kindsCount: (n: number) => (n === 1 ? "1 kind" : `${n} kinds`),
			newErrors: (n: number) => (n === 1 ? "1 new error" : `${n} new errors`),
			errors: "Errors",
			warnings: "Warnings",
			course: "Course",
			tab: (name: string, n: number) => `${name} (${n})`,
			views: "Views of the log",
			runState: "Run",
			recent: "Last events",
			search: "Search time, phase or text",
			clear: "Clear the search",
			noErrors: "No errors.",
			noWarnings: "No warnings.",
			noSteps: "No events yet.",
			noneFound: "No entry matches the search.",
			cutLog: "Log longer than the part read: the oldest entries are missing, also in the counts.",
			notRead: "The run's log has not been read yet.",
			times: (n: number) => `${n}×`,
			timesOf: (found: number, n: number) => `${found} of ${n}`,
			lastCases: (shown: number, n: number) => `Shown: the last ${shown} of ${n}.`,
			raw: "Raw data",
			rawGone: "The event is no longer in the log.",
			rawFailed: "The event could not be read.",
			openLog: "Open the log",

			start: "Run started",
			resume: (phase: string) => (phase === "" ? "Resumed" : `Resumed from ${phase}`),
			stop: "Stop requested",
			end: "Run ended",
			resumeEnd: (phase: string) => `Resume from ${phase} ended`,
			exit: (n: string) => `Process ended, exit code ${code(Number(n))}`,
			span: (from: string, to: string) => `${from} to ${to}`,
			lastState: (state: string) => `last state ${state}`,

			ending: (kind: string) => kinds.en[kind] ?? kind,
			endingBrief: (kind: string) => briefs.en[kind] ?? kinds.en[kind] ?? kind,
			resumed: (kind: string) => `Resume: ${kind}`,
			lastEntry: (time: string) => `last log entry ${time}`,
			phase: (name: string) => `phase ${name}`,
			afterPhase: (name: string) => `after phase ${name}`,
			source: (source: string) => sources.en[source] ?? source,
			stopRequest: "stop request to the backend",
			stopRequestAt: (time: string) => `stop requested at ${time}`,
			jobCancelled: "backend's job: cancelled",
			statusCancelled: "run status: cancelled",
			exitCode: (n: number) => `exit code ${code(n)}`,
			noReason: "reason not available",
			lastEvent: (event: string) => `last event ${event}`,
			silent: (which: readonly string[]) => `no reason in: ${which.map((one) => silent.en[one] ?? one).join(", ")}`,

			factKind: "Kind",
			factTime: "Time",
			factLastEntry: "Last log entry",
			factPhase: "Phase",
			factProgress: "Progress",
			factReason: "Reason",
			factSource: "Source",
			factStop: "Stop requested",
			factExit: "Exit code",
			factSilent: "No reason in",
			code: (n: number) => code(n),
			silentList: (which: readonly string[]) => which.map((one) => silent.en[one] ?? one).join(", "),
			noCode: (gone: boolean): string =>
				gone
					? "not available (job no longer in the backend, e.g. after a restart)"
					: "not available (job not readable)",
			exitCodeNone: (why: string) => `exit code ${why}`,
			stderr: "stderr",
			stderrEnd: "stderr, end",
			stderrStart: "stderr, beginning",
			stderrHead: "stderr, first part only: the backend keeps no more",
		},
		de: {
			known: (known: Known): string => {
				if (known.code === "flatFilters") {
					const way = known.several
						? "Lights mehrerer Filter brauchen je einen eigenen Lauf mit Flats desselben Filters."
						: "Diesem Filter eigene Flats geben: beim Filter in den Lights oder als Ordner, Master-Datei oder Muster in der Kalibrierung.";
					return `Lights und Flats haben nicht denselben Filter. Lights: ${known.lights}. Flats: ${known.flats}. Der Lauf endete, bevor er etwas kalibriert hat. ${way} Gehören sie doch zusammen, FILTER in den Headern berichtigen.`;
				}
				const where = known.code === "flatUnchecked" && known.where === "lights" ? "Lights" : "Flats";
				return known.code === "flatUnchecked"
					? `Die Filter von Lights und Flats ließen sich nicht vergleichen: In den Headern der ${where} fehlt FILTER. Der Lauf verwendet diese Flats trotzdem. Prüfen, ob sie passen.`
					: `Die Filter von Lights und Flats wurden verglichen, aber nicht für jede Datei: Im Header von ${known.file} fehlt FILTER.`;
			},
			knownBrief: (known: Known): string =>
				known.code === "flatFilters"
					? `Lights und Flats mit verschiedenen Filtern: Lights ${known.lights}, Flats ${known.flats}`
					: known.code === "flatUnchecked"
						? `Filter von Lights und Flats nicht verglichen: FILTER fehlt in den ${known.where === "lights" ? "Lights" : "Flats"}`
						: `FILTER fehlt in ${known.file}`,
			factOriginal: "Wortlaut des Runners",
			errorsCount: (n: number) => `${n} Fehler`,
			warningsCount: (n: number) => (n === 1 ? "1 Warnung" : `${n} Warnungen`),
			kindsCount: (n: number) => (n === 1 ? "1 Art" : `${n} Arten`),
			newErrors: (n: number) => (n === 1 ? "1 neuer Fehler" : `${n} neue Fehler`),
			errors: "Fehler",
			warnings: "Warnungen",
			course: "Verlauf",
			tab: (name: string, n: number) => `${name} (${n})`,
			views: "Ansichten des Protokolls",
			runState: "Lauf",
			recent: "Letzte Ereignisse",
			search: "Zeit, Phase oder Text suchen",
			clear: "Suche leeren",
			noErrors: "Keine Fehler.",
			noWarnings: "Keine Warnungen.",
			noSteps: "Noch keine Ereignisse.",
			noneFound: "Kein Eintrag passt zur Suche.",
			cutLog: "Protokoll länger als der gelesene Teil: Die ältesten Einträge fehlen, auch in den Anzahlen.",
			notRead: "Das Protokoll des Laufs ist noch nicht gelesen.",
			times: (n: number) => `${n}×`,
			timesOf: (found: number, n: number) => `${found} von ${n}`,
			lastCases: (shown: number, n: number) => `Gezeigt: die letzten ${shown} von ${n}.`,
			raw: "Rohdaten",
			rawGone: "Das Ereignis steht nicht mehr im Protokoll.",
			rawFailed: "Das Ereignis ließ sich nicht lesen.",
			openLog: "Protokoll öffnen",

			start: "Lauf gestartet",
			resume: (phase: string) => (phase === "" ? "Fortgesetzt" : `Fortgesetzt ab ${phase}`),
			stop: "Stopp angefordert",
			end: "Lauf beendet",
			resumeEnd: (phase: string) => `Fortsetzung ab ${phase} beendet`,
			exit: (n: string) => `Prozess beendet, Exit-Code ${code(Number(n))}`,
			span: (from: string, to: string) => `${from} bis ${to}`,
			lastState: (state: string) => `letzter Stand ${state}`,

			ending: (kind: string) => kinds.de[kind] ?? kind,
			endingBrief: (kind: string) => briefs.de[kind] ?? kinds.de[kind] ?? kind,
			resumed: (kind: string) => `Fortsetzung: ${kind}`,
			lastEntry: (time: string) => `letzter Protokolleintrag ${time}`,
			phase: (name: string) => `Phase ${name}`,
			afterPhase: (name: string) => `nach Phase ${name}`,
			source: (source: string) => sources.de[source] ?? source,
			stopRequest: "Stopp-Anforderung an das Backend",
			stopRequestAt: (time: string) => `Stopp angefordert um ${time}`,
			jobCancelled: "Job des Backends: cancelled",
			statusCancelled: "Laufstatus: cancelled",
			exitCode: (n: number) => `Exit-Code ${code(n)}`,
			noReason: "Grund nicht verfügbar",
			lastEvent: (event: string) => `letztes Ereignis ${event}`,
			silent: (which: readonly string[]) => `kein Grund in: ${which.map((one) => silent.de[one] ?? one).join(", ")}`,

			factKind: "Art",
			factTime: "Zeitpunkt",
			factLastEntry: "Letzter Protokolleintrag",
			factPhase: "Phase",
			factProgress: "Fortschritt",
			factReason: "Grund",
			factSource: "Quelle",
			factStop: "Stopp angefordert",
			factExit: "Exit-Code",
			factSilent: "Kein Grund in",
			code: (n: number) => code(n),
			silentList: (which: readonly string[]) => which.map((one) => silent.de[one] ?? one).join(", "),
			noCode: (gone: boolean): string =>
				gone
					? "nicht verfügbar (Job im Backend nicht mehr vorhanden, z. B. nach Neustart)"
					: "nicht verfügbar (Job nicht lesbar)",
			exitCodeNone: (why: string) => `Exit-Code ${why}`,
			stderr: "stderr",
			stderrEnd: "stderr, Ende",
			stderrStart: "stderr, Anfang",
			stderrHead: "stderr, nur erster Teil: Mehr speichert das Backend nicht",
		},
	},
	"protocol",
);
