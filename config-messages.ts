// The texts of older and own versions of the config, a catalog of their own.
import { tileCompilePlugin } from "./plugin.ts";

const SOURCES: Readonly<Record<string, readonly [en: string, de: string]>> = {
	save_config: ["saved", "gespeichert"],
	found_on_disk: ["found in the file before it was written over", "vor dem Überschreiben in der Datei vorgefunden"],
	pi_action_plan: ["applied from an AI suggestion", "aus einem KI-Vorschlag übernommen"],
	config_patch: ["single values saved", "einzelne Werte gespeichert"],
	run_start: ["at the run's start", "beim Start des Laufs"],
	run_start_previous_config: ["in the folder before the start", "vor dem Start im Ordner"],
	resume_selected_config: ["for a resume", "für ein Fortsetzen"],
	resume_previous_config: ["before a resume", "vor einem Fortsetzen"],
};

export const configMessages = tileCompilePlugin.messages(
	{
		en: {
			versions: "Older versions",
			versionsHint: "A version is taken into the draft as changes. Nothing is saved until you save.",
			showVersions: "Show versions",
			noVersions: "The backend keeps no version of this config yet.",
			loadVersion: "Load as changes",
			toDefaults: "Reset all to defaults",
			versionSource: (source: string) => SOURCES[source]?.[0] ?? source,
			asText: "Config as text",
			textChanges: "What the text changes",
			editText: "Write the run's config yourself",
			textHint: "Written in place of the single changes. Nothing is sent before it was checked and confirmed.",
			fromVersion: "Begin from a version of the run",
			asItIs: "The config as it is",
			checkText: "Check this text",
			leaveText: "Back to single changes",
			template: "Save as template",
			templateName: "Name of the template",
			templateReplace: (name: string) => `Replace the template ${name}?`,
			templateReplaceGo: "Replace",
			templated: (kind: string, path: string): string => {
				if (kind === "saved") return `Saved: ${path}`;
				if (kind === "badName") return "Not saved: the name takes letters, digits, spaces, dots, _ and -.";
				if (kind === "invalid") return "Not saved: the config has errors.";
				if (kind === "unconfirmed") return "Not saved: a program needs an owner's confirmation.";
				if (kind === "exists") return "A template of this name exists.";
				return "Not saved: the backend didn't take it.";
			},
		},
		de: {
			versions: "Ältere Versionen",
			versionsHint: "Eine Version wird als Änderungen in den Entwurf geladen. Gespeichert wird erst beim Speichern.",
			showVersions: "Versionen anzeigen",
			noVersions: "Das Backend führt noch keine Version dieser Config.",
			loadVersion: "Als Änderungen laden",
			toDefaults: "Alles auf Vorgaben",
			versionSource: (source: string) => SOURCES[source]?.[1] ?? source,
			asText: "Config als Text",
			textChanges: "Was der Text ändert",
			editText: "Config des Laufs selbst schreiben",
			textHint: "Tritt an die Stelle der einzelnen Änderungen. Gesendet wird erst nach Prüfung und Bestätigung.",
			fromVersion: "Von einer Version des Laufs ausgehen",
			asItIs: "Die Config, wie sie ist",
			checkText: "Diesen Text prüfen",
			leaveText: "Zurück zu einzelnen Änderungen",
			template: "Als Vorlage speichern",
			templateName: "Name der Vorlage",
			templateReplace: (name: string) => `Vorlage ${name} ersetzen?`,
			templateReplaceGo: "Ersetzen",
			templated: (kind: string, path: string): string => {
				if (kind === "saved") return `Gespeichert: ${path}`;
				if (kind === "badName")
					return "Nicht gespeichert: Der Name nimmt Buchstaben, Ziffern, Leerzeichen, Punkte, _ und -.";
				if (kind === "invalid") return "Nicht gespeichert: Die Config hat Fehler.";
				if (kind === "unconfirmed")
					return "Nicht gespeichert: Ein Programm braucht die Bestätigung eines Besitzers.";
				if (kind === "exists") return "Eine Vorlage dieses Namens gibt es schon.";
				return "Nicht gespeichert: Das Backend hat sie nicht angenommen.";
			},
		},
	},
	"config",
);
