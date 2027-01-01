// The texts of resuming and stopping a run, a catalog of their own.
import { UNSEEN, unseenOf } from "./busy-messages.ts";
import { tileCompilePlugin } from "./plugin.ts";

export const resumeMessages = tileCompilePlugin.messages(
	{
		en: {
			resume: "Resume",
			applyToRun: "Apply to this run",
			resumeFrom: (phase: string) => `Resume from ${phase}`,
			phaseHint: "A phase can be pressed to resume the run from there.",
			noEntry: (phase: string, by: string): string =>
				by === ""
					? `${phase}: no entry. Its result is reused when a run is resumed; another one needs a new run.`
					: `${phase}: no entry of its own. It runs again with ${by}.`,
			notReached: (phase: string): string => `${phase}: no entry. An earlier phase has not finished.`,
			who: "Resuming and stopping runs is for an Admin of this Pi.",

			reading: "The run is read and the backend checks the resume.",
			failed: "Not everything needed could be read. Nothing was started.",
			again: "Check again",
			changes: "Open changes",
			changesNote: "Compared with this run's own config.yaml. The shared config and the draft stay as they are.",
			unticked: (names: string) => `${names}: the value or where it comes from has changed, so it was unticked.`,
			had: (names: string) => `${names}: the run has the chosen value already, so there is nothing to take over.`,
			savedDiffers: (n: number) =>
				n === 1 ? "1 other value of the shared config" : `${n} other values of the shared config`,
			noChanges: "No open changes that differ from this run.",
			countsFrom: (phase: string) => `effective from ${phase}`,
			newRun: "Needs a new run",
			noEffect: "no effect on a resume: the results are reused",
			notAllowed: "refused by the backend on a resume",
			leftover: "In the run's config since a resume that did not finish",
			entry: "Entry",
			entryChoose: "Choose a phase or a change.",
			entryLatest: "latest phase with all changes effective",
			rerun: "Computed again",
			rerunNote: "Durations: measured the last time the phase ended without an error.",
			notMeasured: "not measured",
			kept: "Kept",
			files: "Files replaced",
			filesNote: (n: number) =>
				n === 0
					? "The previous result is not backed up."
					: `${n === 1 ? "1 file is" : `${n} files are`} replaced. The previous result is not backed up.`,
			filesMore: "Files",
			configFile: "config.yaml of the run is replaced; the backend keeps the previous version in the run's folder.",
			configSame: "config.yaml of the run stays as it is.",
			also: (preview: boolean, wcs: boolean): string => {
				const what = [preview ? "the annotated preview" : "", wcs ? "the WCS file" : ""].filter(Boolean);
				return what.length === 0 ? "" : `Files the backend doesn't list are replaced too: ${what.join(" and ")}.`;
			},
			edited:
				"A working copy of the live editor (outputs/live_edit.fits) stays. It then no longer belongs to the result; the editor offers to apply its steps to the new one.",
			report: "An existing HTML report stays at the previous state.",
			checks: "Check",
			ready: "Check: resume possible.",
			warnings: "Warnings",
			pathIssues: "Paths",
			errors: "Errors",
			others: (runs: string) =>
				`Computed now: ${runs}. A second computation shares processor, memory and disk with it.`,

			go: (phase: string) => `Resume from ${phase} …`,
			confirmTitle: (phase: string) => `Resume from ${phase}?`,
			confirmText: (run: string, phases: number, files: number) =>
				`Run ${run}: ${phases === 1 ? "1 phase is" : `${phases} phases are`} computed again, ${files === 1 ? "1 file is" : `${files} files are`} replaced. The previous result is not backed up.`,
			confirmBeside: "Resume beside the running computation",
			confirmGo: "Resume now",

			obstacle: (code: string, what: string): string => {
				switch (code) {
					case "notShown":
						return "The table shows another run by now.";
					case "toolWrites":
						return `One of the tools is writing into the run's folder: ${what}`;
					case "editorWrites":
						return `The live editor is writing into the run's folder: ${what}`;
					case "toolMayWrite":
						return `An order of the tools got no answer and may still write into the run's folder. It can be freed in the Tools tile: ${what}`;
					case "running":
						if (what === "deleting") return "The run's folder is being deleted.";
						if (unseenOf(what) !== undefined) return UNSEEN.en[unseenOf(what)!];
						return what === "stopping"
							? "The run was stopped and its process has not ended yet. Try again later."
							: "The run is being computed.";
					case "unclear":
						return what === "late"
							? "A start was sent without an answer and nothing of it was found. It may still have started. Nothing is sent until a person has checked."
							: "A start was sent without an answer. Whether it started is being looked up.";
					case "backend":
						return "This backend doesn't offer the phase for a resume.";
					case "otherFolder":
						return "The backend has another folder for this run id.";
					case "twoFolders":
						return `This run's id stands for several folders at the backend: ${what}`;
					case "noConfig":
						return "The run's config.yaml can't be read as YAML.";
					case "noText":
						return "The text is no config.";
					case "textUseless":
						return `A resume can't make these changes of the text effective: ${what}. Take them out, or start a new run.`;
					case "program":
						return `The resume would run another program than the saved config names: ${what}`;
					case "outputPath":
						return `An output lies outside the run's folder, so it can't be told what a resume replaces: ${what}`;
					case "tooLate":
						return `The chosen changes are effective from ${what} at the latest.`;
					case "unfinished":
						return `An earlier resume did not finish. Latest entry: ${what}.`;
					case "inputMissing":
						return `File missing: ${what}`;
					case "cacheMissing":
						return "The run's caches are missing. A new run is needed.";
					case "stretchOff":
						return "hypermetric_stretch.enabled is off.";
					case "unwritable":
						return `The text of config.yaml can't take the change: ${what}`;
					case "invalid":
						return "The new config has errors.";
					case "scope":
						return "The run has no data to be resumed from (artifacts/run_provenance.json).";
					case "mismatch":
						return `The config differs from the reused results in: ${what}`;
					default:
						return "Refused by the backend.";
				}
			},
			started: (kind: string, words: string): string => {
				switch (kind) {
					case "started":
						return "Resume started.";
					case "moved":
						return "Not started: run, config or draft changed since the check. Checked again.";
					case "twoFolders":
						return `Not started: this run's id stands for several folders at the backend: ${words}`;
					case "card":
						return "Not started: the AI's card can't be used.";
					case "beside":
						return "Not started: another run is being computed.";
					case "active":
						return "Not started: the backend says this run is being computed or resumed.";
					case "recent":
					case "someRun":
						return `Not started. ${UNSEEN.en[kind]}`;
					case "deleting":
						return "Not started: the run's folder is being deleted.";
					case "stopping":
						return "Not started: the run was stopped and its process has not ended yet. Try again later.";
					case "refused":
						return words === "" ? "Not started: the backend can't be reached." : `Not started: ${words}`;
					case "unclear":
						return "No answer from the backend. Whether the resume started is being looked up; it is not sent again.";
					default:
						return "Not started: see the check.";
				}
			},
			attempt: (state: string, phase: string, time: string, words: string): string => {
				const what = `Resume from ${phase}, ${time}`;
				if (state === "sending") return `${what}: sent, no answer yet`;
				if (state === "started") return `${what}: started`;
				if (state === "refused") return `${what}: not started${words === "" ? "" : `, ${words}`}`;
				if (state === "unclear") return `${what}: no answer; whether it started is being looked up`;
				return `${what}: no job and no event found in the backend`;
			},
			unclearLook: "Show what is known",
			freeTitle: "Allow sending again?",
			freeText: (time: string) =>
				`Sent at ${time}, no answer. Make sure in tile_compile that it is not running and will not start: two computations in one folder destroy its files.`,
			freeJobs: "Jobs running at the backend",
			freeEvents: "Last requests for this run",
			freeLog: "Last entry of the run's log",
			freeNone: "none",
			freeGone: (address: string) =>
				`The backend it was sent to (${address}) can't be reached. Jobs and log below are of the backend the table asks now; what became of the request at the old one can't be read.`,
			freeGoneTick: "The old backend no longer runs, and no computation of it goes on",
			freeGoneMissing: "Confirm first that the old backend no longer runs.",
			free: "Allow sending again",
			freeNo: (kind: string, run = ""): string => {
				if (kind === "begun") return `${run} did start. Sending is possible again.`;
				if (kind === "waiting") return "Still being looked up. Check again in a few minutes.";
				if (kind === "active") return "A job that may be this one is running. Nothing was freed.";
				if (kind === "moved") return "The state changed meanwhile. Look again.";
				if (kind === "none") return "Nothing is held any more.";
				return "The backend can't be read. Nothing was freed.";
			},

			stop: "Stop run",
			stopTitle: (run: string) => `Stop ${run}?`,
			stopText: "The computation is ended. Results of the phase in progress are lost.",
			stopResume: "The result files of this run may then be from different states until a resume finishes.",
			stopProcess:
				"The backend has no job of this run, as after it was started anew. The process that works in the run's folder is ended.",
			stopQueue: (n: number) =>
				n === 1 ? "1 waiting run of the queue won't start." : `${n} waiting runs of the queue won't start.`,
			stopGo: "Stop now",
			stopNo: (kind: string, words: string): string => {
				if (kind === "none")
					return "The backend has no running job of this run. A run without one can be stopped here only when the backend names its process.";
				if (kind === "shared")
					return "A job with this run id is running, but not for this folder or without naming one. Nothing was stopped.";
				if (kind === "several")
					return "The backend has more than one running job of this run. Which one to stop can't be told; nothing was stopped.";
				if (kind === "moved") return "Not stopped: the run has another job by now.";
				if (kind === "card") return "Not stopped: the AI's card can't be used.";
				if (kind === "twoFolders")
					return `Not stopped: this run's id stands for several folders at the backend: ${words}`;
				if (kind === "unclear")
					return "No answer from the backend. Whether the stop arrived is being looked up; it is not sent again.";
				return words === "" ? "Not stopped: the backend can't be read." : `Not stopped: ${words}`;
			},
			stopState: (state: string, time: string, words: string): string => {
				if (state === "sending") return `Stop sent at ${time}, no answer yet`;
				if (state === "requested") return `Stop requested at ${time}, waiting for the end of the process`;
				if (state === "refused") return `Stop at ${time} not carried out${words === "" ? "" : `: ${words}`}`;
				if (state === "unclear") return `Stop sent at ${time}, no answer; its effect is being looked up`;
				return `Stop sent at ${time}: the job is still running`;
			},
		},
		de: {
			resume: "Fortsetzen",
			applyToRun: "Auf diesen Lauf anwenden",
			resumeFrom: (phase: string) => `Ab ${phase} fortsetzen`,
			phaseHint: "Ein Druck auf eine Phase setzt den Lauf ab dort fort.",
			noEntry: (phase: string, by: string): string =>
				by === ""
					? `${phase}: kein Einstieg. Das Ergebnis wird beim Fortsetzen wiederverwendet; ein anderes braucht einen neuen Lauf.`
					: `${phase}: kein eigener Einstieg. Die Phase läuft mit ${by} neu.`,
			notReached: (phase: string): string => `${phase}: kein Einstieg. Eine frühere Phase ist nicht abgeschlossen.`,
			who: "Läufe fortsetzen und stoppen darf ein Admin dieses Pi.",

			reading: "Der Lauf wird gelesen, das Backend prüft die Fortsetzung.",
			failed: "Nicht alle nötigen Angaben ließen sich lesen. Es wurde nichts gestartet.",
			again: "Noch einmal prüfen",
			changes: "Offene Änderungen",
			changesNote:
				"Verglichen mit der config.yaml dieses Laufs. Die gemeinsame Config und der Entwurf bleiben unverändert.",
			unticked: (names: string) => `${names}: Wert oder Herkunft hat sich geändert, der Haken wurde entfernt.`,
			had: (names: string) => `${names}: Der Lauf hat den gewählten Wert bereits, es ist nichts zu übernehmen.`,
			savedDiffers: (n: number) =>
				n === 1 ? "1 weiterer Wert der gemeinsamen Config" : `${n} weitere Werte der gemeinsamen Config`,
			noChanges: "Keine offenen Änderungen, die von diesem Lauf abweichen.",
			countsFrom: (phase: string) => `wirksam ab ${phase}`,
			newRun: "Braucht einen neuen Lauf",
			noEffect: "beim Fortsetzen ohne Wirkung: Die Ergebnisse werden wiederverwendet",
			notAllowed: "vom Backend beim Fortsetzen abgelehnt",
			leftover: "In der Config des Laufs seit einer nicht beendeten Fortsetzung",
			entry: "Einstieg",
			entryChoose: "Phase oder Änderung wählen.",
			entryLatest: "späteste Phase, ab der alle Änderungen wirken",
			rerun: "Läuft neu",
			rerunNote: "Dauer: gemessen beim letzten fehlerfreien Ende der Phase.",
			notMeasured: "nicht gemessen",
			kept: "Bleibt erhalten",
			files: "Ersetzte Dateien",
			filesNote: (n: number) =>
				n === 0
					? "Das bisherige Ergebnis wird nicht gesichert."
					: `${n === 1 ? "1 Datei wird" : `${n} Dateien werden`} ersetzt. Das bisherige Ergebnis wird nicht gesichert.`,
			filesMore: "Dateien",
			configFile:
				"config.yaml des Laufs wird ersetzt; das Backend hebt die bisherige Fassung im Ordner des Laufs auf.",
			configSame: "config.yaml des Laufs bleibt unverändert.",
			also: (preview: boolean, wcs: boolean): string => {
				const what = [preview ? "die beschriftete Vorschau" : "", wcs ? "die WCS-Datei" : ""].filter(Boolean);
				if (what.length === 0) return "";
				return `Ersetzt ${what.length > 1 ? "werden" : "wird"} auch, was das Backend nicht auflistet: ${what.join(" und ")}.`;
			},
			edited:
				"Eine Arbeitskopie des Live-Editors (outputs/live_edit.fits) bleibt. Sie gehört danach nicht mehr zum Ergebnis; der Editor bietet an, seine Schritte auf das neue anzuwenden.",
			report: "Ein vorhandener HTML-Bericht bleibt auf dem bisherigen Stand.",
			checks: "Prüfung",
			ready: "Prüfung: Fortsetzen möglich.",
			warnings: "Warnungen",
			pathIssues: "Pfade",
			errors: "Fehler",
			others: (runs: string) =>
				`Rechnet gerade: ${runs}. Eine zweite Berechnung teilt sich Prozessor, Speicher und Platte damit.`,

			go: (phase: string) => `Ab ${phase} fortsetzen …`,
			confirmTitle: (phase: string) => `Ab ${phase} fortsetzen?`,
			confirmText: (run: string, phases: number, files: number) =>
				`Lauf ${run}: ${phases === 1 ? "1 Phase läuft" : `${phases} Phasen laufen`} neu, ${files === 1 ? "1 Datei wird" : `${files} Dateien werden`} ersetzt. Das bisherige Ergebnis wird nicht gesichert.`,
			confirmBeside: "Neben der laufenden Berechnung fortsetzen",
			confirmGo: "Jetzt fortsetzen",

			obstacle: (code: string, what: string): string => {
				switch (code) {
					case "notShown":
						return "Der Tisch zeigt inzwischen einen anderen Lauf.";
					case "toolWrites":
						return `Ein Werkzeug schreibt gerade in den Ordner des Laufs: ${what}`;
					case "editorWrites":
						return `Der Live-Editor schreibt gerade in den Laufordner: ${what}`;
					case "toolMayWrite":
						return `Ein Auftrag der Werkzeuge blieb ohne Antwort und schreibt möglicherweise noch in den Ordner des Laufs. Freigeben lässt er sich in der Kachel Werkzeuge: ${what}`;
					case "running":
						if (what === "deleting") return "Der Ordner des Laufs wird gerade gelöscht.";
						if (unseenOf(what) !== undefined) return UNSEEN.de[unseenOf(what)!];
						return what === "stopping"
							? "Der Lauf wurde gestoppt, sein Prozess ist noch nicht beendet. Später erneut versuchen."
							: "Der Lauf wird gerade berechnet.";
					case "unclear":
						return what === "late"
							? "Ein Start wurde ohne Antwort gesendet und nichts davon gefunden. Er kann trotzdem erfolgt sein. Gesendet wird erst wieder, nachdem eine Person das geprüft hat."
							: "Ein Start wurde ohne Antwort gesendet. Ob er erfolgt ist, wird geprüft.";
					case "backend":
						return "Dieses Backend bietet die Phase nicht zum Fortsetzen an.";
					case "otherFolder":
						return "Das Backend führt unter dieser Laufkennung einen anderen Ordner.";
					case "twoFolders":
						return `Die Kennung dieses Laufs steht beim Backend für mehrere Ordner: ${what}`;
					case "noConfig":
						return "Die config.yaml des Laufs ist nicht als YAML lesbar.";
					case "noText":
						return "Der Text ist keine Config.";
					case "textUseless":
						return `Diese Änderungen des Textes werden beim Fortsetzen nicht wirksam: ${what}. Nimm sie heraus oder starte einen neuen Lauf.`;
					case "program":
						return `Die Fortsetzung würde ein anderes Programm ausführen, als die gespeicherte Config nennt: ${what}`;
					case "outputPath":
						return `Eine Ausgabe liegt außerhalb des Laufordners, was eine Fortsetzung ersetzt, ist damit nicht feststellbar: ${what}`;
					case "tooLate":
						return `Die gewählten Änderungen wirken spätestens ab ${what}.`;
					case "unfinished":
						return `Eine frühere Fortsetzung wurde nicht beendet. Spätester Einstieg: ${what}.`;
					case "inputMissing":
						return `Datei fehlt: ${what}`;
					case "cacheMissing":
						return "Die Zwischenspeicher des Laufs fehlen. Ein neuer Lauf ist nötig.";
					case "stretchOff":
						return "hypermetric_stretch.enabled ist aus.";
					case "unwritable":
						return `Der Text der config.yaml nimmt die Änderung nicht auf: ${what}`;
					case "invalid":
						return "Die neue Config hat Fehler.";
					case "scope":
						return "Dem Lauf fehlen die Angaben zum Fortsetzen (artifacts/run_provenance.json).";
					case "mismatch":
						return `Die Config weicht von den wiederverwendeten Ergebnissen ab in: ${what}`;
					default:
						return "Vom Backend abgelehnt.";
				}
			},
			started: (kind: string, words: string): string => {
				switch (kind) {
					case "started":
						return "Fortsetzung gestartet.";
					case "moved":
						return "Nicht gestartet: Lauf, Config oder Entwurf seit der Prüfung geändert. Es wurde neu geprüft.";
					case "twoFolders":
						return `Nicht gestartet: Die Kennung dieses Laufs steht beim Backend für mehrere Ordner: ${words}`;
					case "card":
						return "Nicht gestartet: Die Karte der KI ist nicht verwendbar.";
					case "beside":
						return "Nicht gestartet: Ein anderer Lauf wird berechnet.";
					case "active":
						return "Nicht gestartet: Laut Backend wird dieser Lauf gerade berechnet oder fortgesetzt.";
					case "recent":
					case "someRun":
						return `Nicht gestartet. ${UNSEEN.de[kind]}`;
					case "deleting":
						return "Nicht gestartet: Der Ordner des Laufs wird gerade gelöscht.";
					case "stopping":
						return "Nicht gestartet: Der Lauf wurde gestoppt, sein Prozess ist noch nicht beendet. Später erneut versuchen.";
					case "refused":
						return words === "" ? "Nicht gestartet: Backend nicht erreichbar." : `Nicht gestartet: ${words}`;
					case "unclear":
						return "Keine Antwort vom Backend. Ob die Fortsetzung gestartet ist, wird geprüft; sie wird nicht erneut gesendet.";
					default:
						return "Nicht gestartet: siehe Prüfung.";
				}
			},
			attempt: (state: string, phase: string, time: string, words: string): string => {
				const what = `Fortsetzung ab ${phase}, ${time}`;
				if (state === "sending") return `${what}: gesendet, noch keine Antwort`;
				if (state === "started") return `${what}: gestartet`;
				if (state === "refused") return `${what}: nicht gestartet${words === "" ? "" : `, ${words}`}`;
				if (state === "unclear") return `${what}: keine Antwort; ob sie gestartet ist, wird geprüft`;
				return `${what}: weder Job noch Ereignis im Backend gefunden`;
			},
			unclearLook: "Stand ansehen",
			freeTitle: "Erneutes Senden erlauben?",
			freeText: (time: string) =>
				`Gesendet um ${time}, keine Antwort. Vergewissere dich in tile_compile, dass nichts läuft und nichts mehr startet: Zwei Berechnungen in einem Ordner zerstören dessen Dateien.`,
			freeJobs: "Laufende Jobs im Backend",
			freeEvents: "Letzte Anforderungen zu diesem Lauf",
			freeLog: "Letzter Eintrag im Protokoll des Laufs",
			freeNone: "keine",
			freeGone: (address: string) =>
				`Das Backend, an das gesendet wurde (${address}), ist nicht erreichbar. Jobs und Protokoll unten stammen vom Backend, das der Tisch jetzt fragt; was beim alten aus der Anforderung wurde, ist nicht lesbar.`,
			freeGoneTick: "Das alte Backend läuft nicht mehr, und keine Berechnung von ihm ist noch im Gang",
			freeGoneMissing: "Zuerst bestätigen, dass das alte Backend nicht mehr läuft.",
			free: "Erneutes Senden erlauben",
			freeNo: (kind: string, run = ""): string => {
				if (kind === "begun") return `${run} wurde gestartet. Senden ist wieder möglich.`;
				if (kind === "waiting") return "Es wird noch gesucht. In einigen Minuten erneut prüfen.";
				if (kind === "active") return "Ein Job läuft, der es sein kann. Nichts wurde freigegeben.";
				if (kind === "moved") return "Der Stand hat sich inzwischen geändert. Erneut ansehen.";
				if (kind === "none") return "Es ist nichts mehr gesperrt.";
				return "Das Backend ist nicht lesbar. Nichts wurde freigegeben.";
			},

			stop: "Lauf stoppen",
			stopTitle: (run: string) => `${run} stoppen?`,
			stopText: "Die Berechnung wird beendet. Ergebnisse der laufenden Phase gehen verloren.",
			stopResume:
				"Die Ergebnisdateien dieses Laufs können danach aus verschiedenen Ständen stammen, bis eine Fortsetzung zu Ende läuft.",
			stopProcess:
				"Das Backend hat keinen Job zu diesem Lauf, etwa nach einem Neustart. Beendet wird der Prozess, der im Ordner des Laufs arbeitet.",
			stopQueue: (n: number) =>
				n === 1
					? "1 wartender Lauf der Warteschlange startet nicht mehr."
					: `${n} wartende Läufe der Warteschlange starten nicht mehr.`,
			stopGo: "Jetzt stoppen",
			stopNo: (kind: string, words: string): string => {
				if (kind === "none")
					return "Das Backend hat keinen laufenden Job zu diesem Lauf. Ohne Job lässt sich ein Lauf hier nur stoppen, wenn das Backend seinen Prozess nennt.";
				if (kind === "shared")
					return "Ein Job mit dieser Laufkennung läuft, aber nicht für diesen Ordner oder ohne Ordnerangabe. Es wurde nichts gestoppt.";
				if (kind === "several")
					return "Das Backend hat mehrere laufende Jobs zu diesem Lauf. Welcher zu stoppen ist, ist nicht feststellbar; es wurde nichts gestoppt.";
				if (kind === "moved") return "Nicht gestoppt: Der Lauf hat inzwischen einen anderen Job.";
				if (kind === "card") return "Nicht gestoppt: Die Karte der KI ist nicht verwendbar.";
				if (kind === "twoFolders")
					return `Nicht gestoppt: Die Kennung dieses Laufs steht beim Backend für mehrere Ordner: ${words}`;
				if (kind === "unclear")
					return "Keine Antwort vom Backend. Ob der Stopp angekommen ist, wird geprüft; er wird nicht erneut gesendet.";
				return words === "" ? "Nicht gestoppt: Das Backend ist nicht lesbar." : `Nicht gestoppt: ${words}`;
			},
			stopState: (state: string, time: string, words: string): string => {
				if (state === "sending") return `Stopp um ${time} gesendet, noch keine Antwort`;
				if (state === "requested") return `Stopp angefordert um ${time}, wartet auf das Ende des Prozesses`;
				if (state === "refused") return `Stopp um ${time} nicht ausgeführt${words === "" ? "" : `: ${words}`}`;
				if (state === "unclear") return `Stopp um ${time} gesendet, keine Antwort; die Wirkung wird geprüft`;
				return `Stopp um ${time} gesendet: Der Job läuft noch`;
			},
		},
	},
	"resume",
);
