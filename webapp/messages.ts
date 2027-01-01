// The words of the web page alone.
import { tileCompilePlugin } from "../plugin.ts";

export const webMessages = tileCompilePlugin.messages(
	{
		en: {
			cancel: "Cancel",
			settings: "Look and language",
			look: "Look",
			light: "Light",
			dark: "Dark",
			language: "Language",
			asDevice: "As on this device",
			kept: "Kept on this device alone.",
			waiting: "Waiting for the backend …",
			waitingHint: "It is asked again by itself. Is tile_compile_web_backend running?",
			readOnly: "Only to look at",
			readOnlyHint:
				"This backend is older than the page needs for changes. Update tile_compile to start runs from here.",
			ownMachineOnly: "Only on the machine the backend runs on: open this page there.",
			heldElsewhere:
				"Someone else is sending this right now, perhaps from another device. Look at it again in a moment.",
			notSaved: (why: string) =>
				({
					readOnly: "Not saved: this page can only look at this backend.",
					tooLarge: "Not saved: it is too large for the backend.",
					away: "Not saved: the backend didn't answer. What is shown is the last state known.",
				})[why] ?? "Not saved: it was changed elsewhere at the same time. Try again.",
			openOrders: (n: number) => (n === 1 ? "1 order with an unknown end" : `${n} orders with an unknown end`),
			openOrdersHint:
				"The backend ended while it carried this out. Look whether it had its effect, then release it. Releasing sends nothing again.",
			ordersLost:
				"The list of orders was damaged. Look at the open entry at the top of this page first and release it.",
			orderNotRecorded: "Nothing was done: the backend could not write the order to its disk.",
			lostOrders:
				"The list of orders was damaged: orders may be missing in it. Look at the runs and release this entry. Until then the backend takes no new order.",
			hungOrder: "It has been going on for more than an hour and may still have its effect.",
			release: "Release",
			releaseTitle: "Release this order?",
			by: (who: string) => `from ${who}`,
			broken: "The page has failed.",
			reload: "Load again",
		},
		de: {
			cancel: "Abbrechen",
			settings: "Darstellung und Sprache",
			look: "Darstellung",
			light: "Hell",
			dark: "Dunkel",
			language: "Sprache",
			asDevice: "Wie das Gerät",
			kept: "Gilt nur auf diesem Gerät.",
			waiting: "Warte auf das Backend …",
			waitingHint: "Es wird von selbst wieder gefragt. Läuft tile_compile_web_backend?",
			readOnly: "Nur ansehen",
			readOnlyHint:
				"Dieses Backend ist älter, als die Seite für Änderungen braucht. Mit einem neueren tile_compile lassen sich Läufe auch hier starten.",
			ownMachineOnly: "Nur an dem Rechner, auf dem das Backend läuft: Öffne diese Seite dort.",
			heldElsewhere:
				"Das wird gerade schon gesendet, vielleicht von einem anderen Gerät. Sieh gleich noch einmal nach.",
			notSaved: (why: string) =>
				({
					readOnly: "Nicht gespeichert: Diese Seite kann bei diesem Backend nur ansehen.",
					tooLarge: "Nicht gespeichert: Es ist zu groß für das Backend.",
					away: "Nicht gespeichert: Das Backend hat nicht geantwortet. Zu sehen ist der letzte bekannte Stand.",
				})[why] ?? "Nicht gespeichert: Es wurde zugleich anderswo geändert. Versuch es noch einmal.",
			openOrders: (n: number) =>
				n === 1 ? "1 Auftrag mit unbekanntem Ausgang" : `${n} Aufträge mit unbekanntem Ausgang`,
			openOrdersHint:
				"Das Backend endete, während es das ausführte. Sieh nach, ob es gewirkt hat, und gib es dann frei. Freigeben sendet nichts noch einmal.",
			ordersLost:
				"Die Liste der Aufträge war beschädigt. Sieh dir zuerst den offenen Eintrag oben auf der Seite an und gib ihn frei.",
			orderNotRecorded: "Nichts geschehen: Das Backend konnte den Auftrag nicht auf seine Platte schreiben.",
			lostOrders:
				"Die Liste der Aufträge war beschädigt, es können welche fehlen. Sieh bei den Läufen nach und gib diesen Eintrag frei. Bis dahin nimmt das Backend keinen neuen Auftrag an.",
			hungOrder: "Er läuft seit über einer Stunde und kann noch wirken.",
			release: "Freigeben",
			releaseTitle: "Diesen Auftrag freigeben?",
			by: (who: string) => `von ${who}`,
			broken: "Die Seite ist gescheitert.",
			reload: "Neu laden",
		},
	},
	"web",
);
