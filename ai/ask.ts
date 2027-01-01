// One question over the backend's `/ws/ki`: a connection of its own, on which the question is sent once and never again.
// A connection that breaks ends the answer: the backend takes that for a stop, and what it had asked until then is paid.

import { type Fields, isFields, textOf } from "../backend/parse.ts";
import { WebSocket } from "../shell/runtime.ts";
import type { Card, End } from "./model.ts";
import { cardOf, type EditorOrder, orderOf, roundOf, toolOf, words } from "./reading.ts";

const OPEN_MS = 10_000;
/** The backend says `bereit` as soon as it is connected to. */
const READY_MS = 10_000;
const MESSAGE_BYTES = 8 * 1024 * 1024;
/**
 * How often it is asked for a sign of life, and how long it may give none. The backend reads and writes a connection in
 * one of its threads, which also renders pictures and checks configs for others: while such a call takes, neither a pong
 * nor the answer's text comes. The longest call the table itself waits for is 90 s. A backend that died closes the
 * connection on this machine at once; this is only for one that hangs.
 */
export const PACE = { pingMs: 20_000, silentMs: 120_000 };

export type Sending = {
	readonly text: string;
	readonly conversation: string;
	readonly ref: string;
	readonly language: "de" | "en";
	/** What it is to be asked with. */
	readonly offer: string;
	readonly model: string;
	readonly free: boolean;
};

export type Heard = {
	/** The backend took the question into `conversation`. */
	readonly taken: (conversation: string, free: boolean) => void;
	readonly text: (text: string) => void;
	readonly tool: (tool: ReturnType<typeof toolOf>) => void;
	readonly result: (call: string, code: string, words: string) => void;
	readonly card: (card: Card) => void;
	/** The AI asks for a command of the live editor, which the backend leaves to the table. */
	readonly order: (order: EditorOrder) => void;
	readonly round: (round: ReturnType<typeof roundOf>) => void;
};

/** How it went. `sent`: whether the question left at all; without it nothing was asked and nothing is to be paid. */
export type Outcome = {
	readonly sent: boolean;
	readonly end: Exclude<End, "" | "restarted"> | "moved";
	readonly code: string;
	readonly words: string;
};

const ENDS: Readonly<Record<string, Outcome["end"]>> = {
	ende: "done",
	lokal: "program",
	abgeschnitten: "cut",
	abgelehnt: "refused",
	abbruch: "stopped",
	runden_grenze: "rounds",
	fehler: "failed",
};

export type Asking = {
	readonly done: Promise<Outcome>;
	/** Asks the backend to stop; what was asked until then is paid. */
	readonly stop: () => void;
	/** Gives the connection up. */
	readonly cut: () => void;
};

export function askOnce(address: string, question: Sending, heard: Heard, { pingMs, silentMs } = PACE): Asking {
	let socket: WebSocket | undefined;
	let stop = () => {};
	let cut = () => {};
	const done = new Promise<Outcome>((resolve) => {
		const url = new URL("/ws/ki", address);
		url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
		socket = new WebSocket(url, {
			maxPayload: MESSAGE_BYTES,
			handshakeTimeout: OPEN_MS,
			followRedirects: false,
			perMessageDeflate: false,
		});
		const line = socket;
		let sent = false;
		let over = false;
		let stopped = false;
		let failure = { code: "", words: "" };
		const end = (kind: Outcome["end"], said = failure) => {
			if (over) return;
			over = true;
			clearTimeout(ready);
			clearInterval(beat);
			if (line.readyState === WebSocket.OPEN) {
				line.close();
				const last = setTimeout(() => line.terminate(), 2000);
				line.once("close", () => clearTimeout(last));
			} else line.terminate();
			resolve({ sent, end: kind, ...said });
		};
		const ready = setTimeout(() => end("lost"), OPEN_MS + READY_MS);
		// Counted by beats, not by the clock: a machine that slept has missed none.
		let silent = 0;
		const beat = setInterval(() => {
			if (line.readyState !== WebSocket.OPEN) return;
			if (silent >= silentMs) return end("lost");
			silent += pingMs;
			line.ping();
		}, pingMs);
		stop = () => {
			stopped = true;
			if (over) return;
			if (sent && line.readyState === WebSocket.OPEN) line.send(JSON.stringify({ typ: "abbruch" }));
			else end("stopped");
		};
		cut = () => end("lost");
		line.on("pong", () => {
			silent = 0;
		});
		// Kept for the socket's whole life: an error after the end must not go unheard.
		line.on("error", () => end("lost"));
		line.on("close", () => end("lost"));
		line.on("message", (data) => {
			if (over) return;
			silent = 0;
			let message: unknown;
			try {
				message = JSON.parse(String(data));
			} catch {
				return;
			}
			if (!isFields(message)) return;
			if (message.typ === "bereit") {
				if (sent || stopped) return;
				clearTimeout(ready);
				// It calls an offer usable by its key alone; without a model the program answers all the same.
				const free = message.nutzbar !== true || textOf(message.modell, 200) === "";
				const same = message.angebot === question.offer && message.modell === question.model;
				// Someone changed the model or the key since it was looked at: it would be asked with something else.
				if (free !== question.free || !(same || free)) return end("moved");
				sent = true;
				line.send(JSON.stringify(frame(question)));
				return;
			}
			if (sent) hear(message);
		});
		function hear(message: Fields) {
			const call = textOf(message.aufruf_id, 200);
			switch (message.typ) {
				case "gespraech":
					return heard.taken(textOf(message.gespraech_id, 40), message.quelle === "lokal");
				case "text":
					return heard.text(words(message.text, 200_000));
				case "werkzeug_aufruf":
					return heard.tool(toolOf(call, message.werkzeug, message.kurz));
				case "werkzeug_ergebnis": {
					const order = message.ok === true ? orderOf(message.oberflaeche) : undefined;
					if (order !== undefined) heard.order(order);
					return heard.result(
						call,
						message.ok === true ? "OK" : words(message.code, 80),
						words(message.kurz, 600),
					);
				}
				case "karte": {
					const card = cardOf(message);
					return card && heard.card({ ...card, state: "waiting" });
				}
				case "verbrauch":
					return heard.round(roundOf(message));
				case "fehler": {
					failure = { code: words(message.code, 80), words: words(message.meldung, 600) };
					// The one refusal without a `fertig`: this connection's own answer goes on, which here can't be.
					return undefined;
				}
				case "fertig":
					return end(ENDS[textOf(message.grund, 40)] ?? "failed");
				default:
					return undefined;
			}
		}
	});
	return { done, stop: () => stop(), cut: () => cut() };
}

const frame = ({ text, conversation, ref, language }: Sending) => ({
	typ: "frage",
	text,
	gespraech_id: conversation,
	bezug_id: ref,
	sprache: language,
	bereich: "allgemein",
});
