// The core's words where they speak of a Pi and its roles: here nobody has a role, and some things are for the backend's
// own machine.
import type { Translation } from "@earendil-works/chord";
import { aiMessages } from "../ai/messages.ts";
import { editorMessages } from "../editor/messages.ts";
import { launchMessages } from "../launch-messages.ts";
import { messages } from "../messages.ts";
import { previewMessages } from "../preview/messages.ts";
import { protocolMessages } from "../protocol-messages.ts";
import { resumeMessages } from "../resume-messages.ts";
import { toolMessages } from "../tools/messages.ts";
import { webMessages } from "./messages.ts";
import { BACKEND } from "./place.ts";

const ONLY_HERE = {
	en: "Only on the machine itself: open this page there by http://127.0.0.1.",
	de: "Nur am Rechner selbst: Öffne diese Seite dort über http://127.0.0.1.",
};
const ONLY_LOOK = {
	en: "This page can only look at this backend: it is older than the page needs.",
	de: "Bei diesem Backend kann die Seite nur ansehen: Es ist älter, als sie braucht.",
};
type Words = Readonly<Record<string, string | ((...args: never[]) => string)>>;
const only = (words: { readonly en: string; readonly de: string }, ...keys: readonly string[]) => ({
	en: Object.fromEntries(keys.map((key) => [key, words.en])),
	de: Object.fromEntries(keys.map((key) => [key, words.de])),
});
const both = (...all: readonly { readonly en: Words; readonly de: Words }[]) => ({
	en: Object.assign({}, ...all.map(({ en }) => en)) as Words,
	de: Object.assign({}, ...all.map(({ de }) => de)) as Words,
});

type Source = { readonly translations: readonly Translation[] };
const OTHERWISE: readonly (readonly [Source, { readonly en: Words; readonly de: Words }])[] = [
	[
		messages,
		both(
			only(ONLY_HERE, "onlyOwner", "onlyOwnerRuns", "onlyOwnerProgram"),
			only(ONLY_LOOK, "onlyPiAdmin", "machineWho"),
			{
				en: {
					addressHint: "Where this page came from.",
					loadedPrograms: (keys: string) =>
						`Left out, as which program runs is set on the machine itself: ${keys}`,
					programUnconfirmed:
						"Differs from the saved config. Not sent until it is confirmed on the machine itself.",
				},
				de: {
					addressHint: "Von dort kommt diese Seite.",
					loadedPrograms: (keys: string) =>
						`Ausgelassen, denn welches Programm läuft, wird am Rechner selbst festgelegt: ${keys}`,
					programUnconfirmed:
						"Weicht von der gespeicherten Config ab. Wird erst gesendet, wenn es am Rechner selbst bestätigt ist.",
				},
			},
		),
	],
	[launchMessages, only(ONLY_LOOK, "who")],
	[resumeMessages, only(ONLY_LOOK, "who")],
	[previewMessages, only(ONLY_LOOK, "who")],
	[editorMessages, only(ONLY_LOOK, "who")],
	[
		toolMessages,
		both(only(ONLY_LOOK, "who"), {
			en: {
				dataDirHint: "Empty: the backend's own folder. Set on the machine itself, as programs in it are run.",
				programHint: "Empty: looked for in the ASTAP folder and in the search path. Set on the machine itself.",
			},
			de: {
				dataDirHint:
					"Leer: der eigene Ordner des Backends. Einstellbar am Rechner selbst, denn Programme darin werden ausgeführt.",
				setElsewhere: "Ordner und Programm legt man am Rechner selbst fest.",
				programHint: "Leer: Suche im ASTAP-Ordner und im Suchpfad. Einstellbar am Rechner selbst.",
			},
		}),
	],
	[
		aiMessages,
		both(only(ONLY_LOOK, "onlyAdmin"), only(ONLY_HERE, "onlyOwner"), {
			en: {
				choiceOwner: "Set on the machine itself. It counts for the whole backend.",
				programOwner: "Names a program the backend runs: taken over on the machine itself alone.",
			},
			de: {
				choiceOwner: "Einstellbar am Rechner selbst. Die Wahl gilt für das ganze Backend.",
				programOwner: "Nennt ein Programm, das das Backend ausführt: Das geht nur am Rechner selbst.",
			},
		}),
	],
];

/** The core calls itself the plugin it is in a Pi. */
const ITSELF: readonly (readonly [RegExp, string])[] = [
	...([
		[/\b[Ii]n the plugin\b/g, "on this page"],
		[/\bThe plugin\b/g, "This page"],
	] as const),
	...([
		[/\bth(?:e|is) plugin\b/g, "this page"],
		[/\bIm Plugin\b/g, "Auf dieser Seite"],
	] as const),
	...([
		[/\bDas Plugin\b/g, "Diese Seite"],
		[/\bd(?:as|ieses) Plugin\b/g, "diese Seite"],
	] as const),
	[/\bdes Plugins\b/g, "der Seite"],
];
const byPage = (said: unknown) =>
	typeof said === "string" ? ITSELF.reduce((text, [what, page]) => text.replace(what, page), said) : said;
/** `say`, which names the backend as this device reaches it, and this page. */
const located = (say: unknown) =>
	typeof say === "function"
		? (...args: unknown[]) => byPage(say(...args.map((one) => (one === BACKEND ? location.origin : one))))
		: byPage(say);

/** What the page says: the core's catalogs, whole, with this page's words in the place of a Pi's. */
export const words: readonly Translation[] = [
	...[...OTHERWISE, [protocolMessages, both()] as const].flatMap(([source, other]) =>
		source.translations.map((one) => {
			const mine = other[one.locale === "de" ? "de" : "en"];
			for (const key of Object.keys(mine)) {
				if (!Object.hasOwn(one.messages, key)) throw new Error(`${one.namespace} has no words ${key}`);
			}
			const all: Record<string, unknown> = { ...one.messages, ...mine };
			// Cast: what a catalog holds, each as it was.
			return {
				...one,
				messages: Object.fromEntries(Object.keys(all).map((key) => [key, located(all[key])])),
			} as Translation;
		}),
	),
	...webMessages.translations,
];
