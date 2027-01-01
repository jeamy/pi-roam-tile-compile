// A conversation as the backend stores it, read into what the table shows. Everything in it is somebody else's text, the
// model's, a log's, a file name's: it becomes plain text here. Acted on is one thing alone: a command of the live editor the
// AI asks for (`orderOf`), which the editor checks as it does a person's.

import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "../backend/parse.ts";
import { plain, visible } from "../backend/plain.ts";
import { utf8Length } from "../bytes.ts";
import type { Step } from "../editor/model.ts";
import { stepOf } from "../editor/operations.ts";
import { NO_COST, plusRound } from "./costs.ts";
import type { Card, Cost, Entry, Talk } from "./model.ts";

/** How many questions and answers are shown at most. */
const ENTRIES = 200;
const TEXT = 100_000;
const SHORT = 600;
const RESOLVED = 8000;
/** The most a card shows: a longer value, or more of them, can't be judged by looking at it. */
export const VALUE = 4000;
const PATH = 300;
const CHANGES = 500;

export const NO_TALK: Talk = { id: "", title: "", state: "none", entries: [], cut: false, bytes: 0, cards: [] };

export const words = (value: unknown, most: number): string => {
	const text = plain(textOf(value, most + 1));
	return text.length > most ? `${text.slice(0, most)} …` : text;
};

/** JSON a person can read, shortened. */
export const shown = (value: unknown, most = SHORT): string =>
	words(typeof value === "string" ? value : JSON.stringify(value, null, 1), most);

/** As `words`, for what is decided on: what nobody would see is written out. */
const written = (value: unknown, most: number): string => words(visible(textOf(value, 200_000)), most);

/** What a round used: what comes from a cache or goes into one is input too. */
export function roundOf(usage: Fields) {
	const count = (name: string) => Math.max(0, numberOf(usage[name]) ?? 0);
	return {
		input: count("eingabe_tokens") + count("cache_schreiben_tokens") + count("cache_lesen_tokens"),
		output: count("ausgabe_tokens"),
		cost: numberOf(usage.kosten),
		estimated: usage.geschaetzt === true,
	};
}

/** The card in `value`, undefined when it is none. */
export function cardOf(value: unknown): Card | undefined {
	const card = fieldsAt(value);
	const id = textOf(card.karte_id, 100);
	const tool = written(card.werkzeug, 80);
	if (!/^k_[0-9a-f]{32}$/.test(id) || tool === "") return undefined;
	const args = fieldsAt(card.argumente);
	const proposed = listOf(args.aenderungen);
	const changes = proposed.slice(0, CHANGES).flatMap((item) => {
		const { pfad, wert, grund } = fieldsAt(item);
		if (typeof pfad !== "string" || pfad === "" || wert === undefined) return [];
		// Never a part of it: half a value is another value, or none.
		const json = JSON.stringify(wert);
		const long = json.length > VALUE || pfad.length > PATH;
		return [{ path: pfad.slice(0, PATH), json: long ? "null" : json, why: words(grund, 1000), long }];
	});
	const twice = new Set(changes.map(({ path }) => path)).size < changes.length;
	const odd = twice || changes.length < proposed.length;
	const target = fieldsAt(card.ziel);
	const besides = Object.entries(args).filter(([name]) => name !== "aenderungen");
	return {
		id,
		tool,
		title: written(card.titel, 200),
		target: written(target.name, 300),
		diff: written(card.diff, 8000),
		expires: textOf(card.laeuft_ab, 40),
		state: CARD_STATES[textOf(card.zustand, 40)] ?? "reading",
		changes,
		locked: changes.some(({ long }) => long) ? "long" : odd ? "odd" : "",
		args: besides.map(([name, one]) => ({
			name: written(name, 80),
			value: written(typeof one === "string" ? one : JSON.stringify(one, null, 1), SHORT),
		})),
		given: besides.map(([name, one]) => {
			const json = JSON.stringify(one);
			const long = json.length > VALUE;
			return { name: written(name, 80), json: long ? "null" : json, long };
		}),
	};
}
const CARD_STATES: Readonly<Record<string, Card["state"]>> = {
	wartet: "waiting",
	laeuft: "running",
	angewendet: "applied",
	verworfen: "dismissed",
	abgelaufen: "expired",
};

/** The conversation `id` as stored, or undefined when the answer isn't it. */
export function talkOf(stored: Fields, id: string): Talk | undefined {
	if (textOf(stored.gespraech_id, 40) !== id || !Array.isArray(stored.nachrichten)) return undefined;
	const cards = listOf(stored.karten).flatMap((item) => {
		const card = cardOf(item);
		return card === undefined ? [] : [{ card, call: textOf(fieldsAt(item).aufruf_id, 200) }];
	});
	const entries: Entry[] = [];
	const spent = listOf(stored.verbrauch).map((item) => fieldsAt(item));
	let answer: Entry | undefined;
	stored.nachrichten.forEach((item, at) => {
		const message = fieldsAt(item);
		const parts = listOf(message.teile).map((part) => fieldsAt(part));
		const time = textOf(message.zeit, 40);
		if (message.rolle === "person") {
			answer = undefined;
			entries.push(questionOf(`${at}`, time, parts));
			return;
		}
		if (answer === undefined) {
			const by = message.quelle === "lokal" && message.rolle === "modell" ? "program" : "model";
			answer = { ...empty(`${at}`, by, time), model: words(message.modell, 200) };
			entries.push(answer);
		}
		const into = answer.parts;
		if (message.abgebrochen === true) answer.broken = true;
		for (const part of parts) {
			if (part.typ === "text") {
				const text = words(part.text, TEXT);
				if (text.trim() !== "") into.push({ kind: "text", text });
			} else if (part.typ === "werkzeug_aufruf") {
				const call = textOf(part.aufruf_id, 200);
				into.push({ ...toolOf(call, part.werkzeug, part.eingabe), code: "" });
			} else if (part.typ === "werkzeug_ergebnis") {
				const call = textOf(part.aufruf_id, 200);
				const tool = into.find((one) => one.kind === "tool" && one.call === call);
				if (tool?.kind === "tool") Object.assign(tool, resultOf(part));
				for (const { card } of cards.filter((one) => one.call === call)) into.push({ kind: "card", card: card.id });
			}
		}
	});
	// A round is booked as it ends: it belongs to the last question before it.
	const questions = entries.flatMap((entry, at) => (entry.by === "person" ? [at] : []));
	questions.forEach((at, n) => {
		const after = entries[questions[n + 1] ?? -1]?.at ?? "";
		const rounds = spent.filter(({ zeit }) => {
			const time = textOf(zeit, 40);
			return (n === 0 || time >= entries[at]!.at) && (after === "" || time < after);
		});
		const answered = entries[at + 1];
		const carrier = answered === undefined || answered.by === "person" ? entries[at]! : answered;
		if (rounds.length > 0) carrier.cost = rounds.reduce<Cost>((sum, one) => plusRound(sum, roundOf(one)), NO_COST);
	});
	return {
		id,
		title: words(stored.titel, 200),
		state: "ready",
		entries: entries.slice(-ENTRIES),
		cut: entries.length > ENTRIES,
		bytes: utf8Length(JSON.stringify(stored.nachrichten)),
		cards: cards.map(({ card }) => card),
	};
}

const empty = (id: string, by: Entry["by"], at: string): Entry => ({
	...{ id, by, at, model: "", parts: [], subject: "", resolved: "", notes: [], cost: null, broken: false },
});

function questionOf(id: string, at: string, parts: readonly Fields[]): Entry {
	const subject = parts.find((part) => textOf(part.bezug_id, 60) !== "");
	const own = parts.filter((part) => part !== subject && part.notiz !== true);
	const text = own.map((part) => words(part.text, TEXT)).join("\n");
	// The program's own sentence comes first, then what it found as JSON.
	const found = textOf(subject?.text, 200_000).split("\n").slice(1).join("\n");
	return {
		...empty(id, "person", at),
		parts: [{ kind: "text", text }],
		subject: words(subject?.form, 2000),
		resolved: subject === undefined ? "" : resolvedText(found),
		notes: parts.filter((part) => part.notiz === true).map((part) => words(part.text, 2000)),
	};
}

/** What the backend found for a subject, as JSON over several lines. */
export function resolvedText(found: unknown): string {
	if (typeof found !== "string") return shown(found, RESOLVED);
	try {
		return shown(JSON.parse(found), RESOLVED);
	} catch {
		return words(found, RESOLVED);
	}
}

export const toolOf = (call: string, tool: unknown, input: unknown) => ({
	kind: "tool" as const,
	call,
	tool: words(tool, 80),
	input: typeof input === "string" ? words(input, SHORT) : words(JSON.stringify(input ?? {}), SHORT),
	code: "",
	words: "",
});

/** A command of the live editor the AI asks for. `step`: with its values, null where it leaves them to people. */
export type EditorOrder = { readonly session: string; readonly step: Step | null; readonly command: string };
/** The commands by the names the backend has for them. Going back to the result is none: it would take people's steps. */
const COMMAND_NAMES: Readonly<Record<string, string>> = {
	...{
		brightnessUp: "brightness",
		brightnessDown: "brightness",
		shadowsUp: "brightness",
		highlightsDown: "brightness",
	},
	...{ contrastUp: "contrast", contrastDown: "contrast", blackLevel: "blackPoint", rmgreen: "removeGreen" },
	...{ saturationUp: "saturation", saturationDown: "saturation", temperatureWarm: "temperature" },
	...{ unpurple: "removePurple", fixbanding: "banding" },
};
/** What a tool's result asks of the page, undefined for anything but a command of the live editor. */
export function orderOf(wanted: unknown): EditorOrder | undefined {
	const { aktion, sitzung, befehl, werte } = fieldsAt(wanted);
	const [session, name] = [textOf(sitzung, 200), textOf(befehl, 40)];
	if (aktion !== "live_befehl" || session === "" || name === "" || name === "reset") return undefined;
	const command = Object.hasOwn(COMMAND_NAMES, name) ? COMMAND_NAMES[name]! : name;
	const { type, params } = fieldsAt(werte);
	const kind = textOf(type, 40);
	return { session, command, step: kind === "" || !isFields(params) ? null : stepOf(kind, params) };
}

/** How a tool's call went, and the beginning of what it found. */
function resultOf({ ok, inhalt }: Fields): { code: string; words: string } {
	const text = textOf(fieldsAt(listOf(inhalt)[0]).text, 200_000);
	let said: Fields = {};
	try {
		said = fieldsAt(JSON.parse(text));
	} catch {
		// Shortened by the backend: then what there is of it.
	}
	if (ok !== false) return { code: "OK", words: "ergebnis" in said ? shown(said.ergebnis) : words(text, SHORT) };
	return { code: words(said.code, 80) || "INTERNAL", words: words(said.meldung, SHORT) };
}
