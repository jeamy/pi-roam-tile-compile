// A made-up AI layer of the backend: its settings, usage, conversations, cards and learning archive, and `/ws/ki`, which
// answers by a script. No model is anywhere behind it. It counts every question that reaches it.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { WebSocket } from "ws";

export type Message = Record<string, unknown>;
type Fields = Record<string, unknown>;

const hex = (n: number, length: number) => n.toString(16).padStart(length, "0");
export const talkId = (n: number) => `g_${hex(n, 32)}`;
export const cardId = (n: number) => `k_${hex(n, 32)}`;

const time = (second: number) => new Date(Date.UTC(2030, 0, 6, 12, 0, second)).toISOString().replace(".000", "");

/** A card that proposes config values, as the backend sends one. */
export const configCard = (n: number, changes: { pfad: string; wert: unknown; grund?: string }[]): Message => ({
	...{ typ: "karte", karte_id: cardId(n), preview_id: `preview_${hex(n, 32)}`, werkzeug: "tc_config_vorschlag" },
	...{ titel: `Config ändern: ${changes.length} Parameter`, ziel: { art: "config", name: "config.yaml" } },
	...{ argumente: { aenderungen: changes }, diff: "- a: 1\n+ a: 2\n", ziel_sha256: "sha256:made-up" },
	...{ laeuft_ab: "2099-01-01T00:00:00Z", aufruf_id: `call_${n}` },
});

/** A card that acts on a run or a picture, as the backend sends one. */
export const actionCard = (n: number, tool: string, args: Message, title = `Made up ${n}`): Message => ({
	...{ typ: "karte", karte_id: cardId(n), preview_id: `preview_${hex(n, 32)}`, werkzeug: tool },
	...{ titel: title, ziel: { art: "lauf", name: String(args.lauf ?? "neuer Lauf") }, argumente: args },
	...{ diff: "", ziel_sha256: "sha256:made-up", laeuft_ab: "2099-01-01T00:00:00Z", aufruf_id: `call_${n}` },
});

export const round = (input: number, output: number, cost: number | null): Message => ({
	...{ typ: "verbrauch", eingabe_tokens: input, ausgabe_tokens: output, cache_schreiben_tokens: 0 },
	...{ cache_lesen_tokens: 0, geschaetzt: false, kosten: cost, waehrung: "USD" },
});

export type Asked = {
	readonly question: Fields;
	readonly id: string;
	readonly say: (message: Message) => void;
	readonly socket: WebSocket;
	/** Resolves once the plugin asked to stop, or went. */
	readonly stopped: Promise<void>;
};
type Script = (asked: Asked) => unknown;

/** Answers in two pieces, with a tool in between. */
export const usualScript: Script = ({ say }) => {
	say({ typ: "werkzeug_aufruf", aufruf_id: "call_a", werkzeug: "tc_lauf_status", kurz: '{"lauf":"made-up"}' });
	say({ typ: "werkzeug_ergebnis", aufruf_id: "call_a", ok: true, code: "OK", kurz: "" });
	say(round(9000, 100, 0.019));
	say({ typ: "text", text: "An **invented** " });
	say({ typ: "text", text: "answer." });
	say(round(9200, 60, 0.019));
	say({ typ: "fertig", grund: "ende" });
};

/** The first bytes of a PNG, which is all that is looked at here. */
const PICTURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

export class FakeAi {
	/** Every question that reached `/ws/ki`. */
	readonly questions: Fields[] = [];
	stops = 0;
	/** Every call but a GET, as `PUT /path`, and with its body. */
	readonly calls: { readonly call: string; readonly body: Fields }[] = [];
	script: Script = usualScript;
	/** Said as someone connects in the place of the usual. */
	ready: Message | undefined;
	/** What `bereit` waits for as someone connects; called with each connection. */
	holdReady: (() => Promise<void>) | undefined;
	isOff = false;
	/** Someone asks elsewhere: the conversations are being answered. */
	isBusy = false;
	/** For how long it says nothing to a question, in ms. */
	hesitates = 0;
	settings = {
		schema: "tc.ki-einstellungen.v1",
		modus: "schreiben",
		modus_wirksam: "schreiben",
		obergrenze: "schreiben",
		mcp: { adresse: "http://127.0.0.1:8080/mcp", token_noetig: false, container: false },
		angebote: [
			{
				...{ kennung: "invented", umsetzung: "anthropic", name: "Invented", adresse: "https://ai.example" },
				...{ modelle: ["model-a", "model-b"], key_noetig: true, bilder: true, effort_feld: "" },
				eager_input_streaming: true,
			},
		] as Fields[],
		wahl: { angebot: "invented", modell: "model-a", effort: "medium" } as Fields,
		grenzen: { max_runden: 12, max_ausgabe_tokens: 16_000, zeitlimit_s: 300 } as Fields,
		preise: {
			"model-a": { eingabe: 2, ausgabe: 10, cache_schreiben: null, cache_lesen: null },
			"model-b": { eingabe: 4, ausgabe: 20, cache_schreiben: null, cache_lesen: null },
		} as Fields,
		budget: { monat_usd: 10 } as Fields,
	};
	/** A backend from before price tiers leaves them out without a word. */
	hasTiers = true;
	/** What a newer one fills in for a model where the prices saved say nothing, as it answers. */
	fills: Record<string, Fields> = {};
	readonly keys = new Map([["invented", "stored-long-ago"]]);
	spent = 1.5;
	readonly talks = new Map<string, Fields>();
	readonly cards = new Map<string, { card: Message; state: string }>();
	/** What an apply comes to: carried out, refused, or carried out or not without an answer. */
	onApply: "apply" | "refuse" | "vanish" | "lose" = "apply";
	/** Whether a card can be dismissed; without, the connection breaks. */
	dismisses = true;
	readonly excluded = new Map<string, string>();
	runs = ["night-1", "night-2"];
	#made = 0;
	#second = 0;
	readonly #open = new Set<WebSocket>();

	/** The connections open now. */
	get connections(): number {
		return this.#open.size;
	}

	/** Stores a conversation with these questions and answers. */
	store(id: string, title: string, turns: readonly { ask: string; answer: Fields[]; cost?: number }[]): void {
		const messages: Fields[] = [];
		const spent: Fields[] = [];
		for (const { ask, answer, cost = 0.02 } of turns) {
			const at = time(this.#second++);
			messages.push({ rolle: "person", quelle: "lokal", zeit: at, teile: [{ typ: "text", text: ask }] });
			messages.push({ rolle: "modell", quelle: "modell", modell: "model-a", zeit: at, teile: answer });
			spent.push({ ...round(1000, 50, cost), zeit: at });
		}
		this.talks.set(id, {
			...{ schema: "tc.ki-gespraech.v1", gespraech_id: id, titel: title, geaendert: time(this.#second) },
			...{ bereich: "allgemein", bezuege: [], nachrichten: messages, karten: [], verbrauch: spent },
		});
	}

	put(card: Message, state = "wartet"): Message {
		this.cards.set(String(card.karte_id), { card, state });
		return card;
	}

	connect(socket: WebSocket): void {
		if (this.settings.modus_wirksam === "aus") {
			socket.terminate();
			return;
		}
		this.#open.add(socket);
		const say = (message: Message) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(message));
		let stop = () => {};
		const stopped = new Promise<void>((resolve) => {
			stop = resolve;
		});
		socket.on("close", () => {
			this.#open.delete(socket);
			stop();
		});
		socket.on("message", async (data) => {
			const message = JSON.parse(String(data)) as Fields;
			if (message.typ === "abbruch") {
				this.stops += 1;
				return stop();
			}
			this.questions.push(message);
			if (this.hesitates > 0) await new Promise((done) => setTimeout(done, this.hesitates));
			if (this.isBusy) {
				say({ typ: "fehler", code: "GESPRAECH_BESCHAEFTIGT", meldung: "erfunden" });
				say({ typ: "fertig", grund: "fehler" });
				return;
			}
			const id = String(message.gespraech_id || talkId(0xabc0 + this.questions.length));
			say({ typ: "gespraech", gespraech_id: id, quelle: this.#answers() ? "modell" : "lokal" });
			void this.script({ question: message, id, say: this.#keeping(id, message, say), socket, stopped });
		});
		const { angebot, modell } = this.settings.wahl;
		const hello = this.ready ?? {
			typ: "bereit",
			modus: this.settings.modus,
			angebot,
			modell,
			nutzbar: this.#usable(),
		};
		if (this.holdReady === undefined) say(hello);
		else void this.holdReady().then(() => say(hello));
	}

	/** As the real one: `bereit` says nothing of a missing model, the answer does. */
	#answers(): boolean {
		return this.#usable() && this.settings.wahl.modell !== "";
	}

	#usable(): boolean {
		return this.keys.has(String(this.settings.wahl.angebot));
	}

	/** Stores what is said, as the backend does: the question at once, the answer as it ends. */
	#keeping(id: string, question: Fields, say: (message: Message) => unknown) {
		const at = time(this.#second++);
		const known = this.talks.get(id) ?? {
			...{ schema: "tc.ki-gespraech.v1", gespraech_id: id, titel: String(question.text).slice(0, 60) },
			...{ bereich: "allgemein", bezuege: [], nachrichten: [], karten: [], verbrauch: [] },
		};
		const parts: Fields[] = [{ typ: "text", text: question.text }];
		if (question.bezug_id) {
			const found = { art: "parameter", gespeichert: 80 };
			const text = `Bezug: aufgelöst vom Programm, Daten.\n${JSON.stringify(found)}`;
			parts.push({
				typ: "text",
				bezug_id: question.bezug_id,
				form: this.#forms.get(String(question.bezug_id)),
				text,
			});
		}
		const messages = known.nachrichten as Fields[];
		messages.push({ rolle: "person", quelle: "lokal", zeit: at, teile: parts });
		this.talks.set(id, { ...known, geaendert: at });
		const said: Fields[] = [];
		return (message: Message) => {
			const last = said.at(-1);
			if (message.typ === "text") {
				if (last?.typ === "text") last.text = `${last.text}${message.text}`;
				else said.push({ typ: "text", text: message.text });
			}
			if (message.typ === "werkzeug_aufruf") {
				said.push({
					typ: "werkzeug_aufruf",
					aufruf_id: message.aufruf_id,
					werkzeug: message.werkzeug,
					eingabe: {},
				});
			}
			if (message.typ === "werkzeug_ergebnis") {
				const text = JSON.stringify({ ok: true, ergebnis: { invented: 1 } });
				said.push({
					...{ typ: "werkzeug_ergebnis", aufruf_id: message.aufruf_id, ok: true },
					inhalt: [{ typ: "text", text }],
				});
			}
			if (message.typ === "karte") (known.karten as Fields[]).push(this.put(message));
			if (message.typ === "verbrauch") {
				(known.verbrauch as Fields[]).push({ ...message, zeit: at });
				this.spent += Number(message.kosten ?? 0);
			}
			if (message.typ === "fertig" && said.length > 0) {
				const broken = message.grund === "ende" || message.grund === "lokal" ? {} : { abgebrochen: true };
				const quelle = message.grund === "lokal" ? "lokal" : "modell";
				messages.push({ rolle: "modell", quelle, modell: "model-a", zeit: at, teile: said, ...broken });
			}
			say(message);
		};
	}

	readonly #forms = new Map<string, string>();

	/** Answers `/api/ki/*` and the learning archive. */
	async answer(request: IncomingMessage, response: ServerResponse, url: URL): Promise<unknown> {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const text = Buffer.concat(chunks).toString();
		const body = (text === "" ? {} : JSON.parse(text)) as Fields;
		const { method } = request;
		if (method !== "GET") this.calls.push({ call: `${method} ${url.pathname}`, body });
		const json = (value: unknown, code = 200) => {
			response.writeHead(code, { "Content-Type": "application/json" });
			return response.end(JSON.stringify(value));
		};
		const no = (code: number, name: string, message = "erfunden") => json({ error: { code: name, message } }, code);
		if (this.isOff) return no(404, "NOT_FOUND");
		const path = url.pathname.replace(/^\/api\//, "");
		const [, what = "", id = "", act = ""] = path.split("/").map(decodeURIComponent);
		if (path.startsWith("pi/run-learning") && path.endsWith("/preview")) {
			response.writeHead(200, { "Content-Type": "image/png" });
			return response.end(PICTURE);
		}
		if (path.startsWith("pi/run-contexts/")) return json({ ok: true });
		if (path.startsWith("pi/run-learning")) return this.#learning(path, body, json, no);
		switch (what) {
			case "einstellungen": {
				if (method === "PUT") {
					if (Number((body.grenzen as Fields | undefined)?.max_runden) === 13) {
						return no(400, "INVALID_ARGUMENTS", "grenzen.max_runden ist erfunden falsch");
					}
					const { preise, ...others } = body;
					Object.assign(this.settings, others);
					if (preise !== undefined) this.settings.preise = this.#priced(preise as Record<string, Fields>);
					if (body.modus !== undefined) this.settings.modus_wirksam = String(body.modus);
				}
				return json({ ...this.settings, preise: this.#filled(), keys: this.#keyStates() });
			}
			case "key":
				if (method === "PUT") this.keys.set(id, String(body.key));
				else this.keys.delete(id);
				return json({ zustand: this.keys.has(id) ? "gespeichert" : "fehlt" });
			case "modelle":
				return json({ ok: true, code: "", meldung: "", modelle: [{ id: "model-c", name: "Model C" }] });
			case "pruefen":
				return json({ ok: true, code: "OK", meldung: "", dauer_ms: 321 });
			case "verbrauch": {
				const model = { angebot: "invented", modell: "model-a", runden: 3, geschaetzte_runden: 0 };
				const tokens = {
					eingabe_tokens: 100,
					ausgabe_tokens: 50,
					cache_lesen_tokens: 0,
					cache_schreiben_tokens: 0,
				};
				return json({
					...{ monat: "2030-01", waehrung: "USD", kosten: this.spent, reserviert: 0, runden_ohne_preis: false },
					budget_monat_usd: this.settings.budget.monat_usd,
					modelle: [{ ...model, ...tokens, runden_ohne_preis: 0, kosten: this.spent }],
				});
			}
			case "gespraeche":
				return this.#talks(method, id, url, json, no, response);
			case "bezug": {
				if (act === "freigabe") return json({ bezug_id: id, laeuft_ab: "2030-01-01T12:15:00Z" });
				if (String(body.form).includes("nowhere")) return no(404, "BEZUG_UNBEKANNT");
				const talk = String(body.gespraech_id ?? talkId(0xf000 + this.#made));
				const ref = `b_${talk.slice(2)}_${hex(++this.#made, 16)}`;
				this.#forms.set(ref, String(body.form));
				const found = { form: body.form, gespeichert: 80, ...("entwurf" in body ? { entwurf: body.entwurf } : {}) };
				return json({ bezug_id: ref, gespraech_id: talk, form: body.form, aufgeloest: found });
			}
			case "karten":
				return this.#card(id, act, body, json, no, response);
			default:
				return no(404, "NOT_FOUND");
		}
	}

	#filled(): Fields {
		return Object.fromEntries(
			Object.entries(this.settings.preise as Record<string, Fields>).map(([model, price]) => {
				const more = Object.entries(this.fills[model] ?? {}).filter(([name]) => price[name] === null);
				return [model, { ...price, ...Object.fromEntries(more) }];
			}),
		);
	}
	/** The new prices are all there are; a model without word of its tiers keeps those it had. */
	#priced(prices: Record<string, Fields>): Fields {
		const before = this.settings.preise as Record<string, Fields>;
		return Object.fromEntries(
			Object.entries(prices).map(([model, { stufen = before[model]?.stufen, ...rate }]) => [
				model,
				// An empty list stays: deleted is something else than never set.
				this.hasTiers && Array.isArray(stufen) ? { ...rate, stufen } : rate,
			]),
		);
	}
	#keyStates() {
		return Object.fromEntries(
			this.settings.angebote.map(({ kennung }) => [
				kennung,
				{ zustand: this.keys.has(String(kennung)) ? "gespeichert" : "fehlt", variable: "MADE_UP_KEY" },
			]),
		);
	}

	#talks(
		method: string | undefined,
		id: string,
		url: URL,
		json: (value: unknown, code?: number) => unknown,
		no: (code: number, name: string) => unknown,
		response: ServerResponse,
	): unknown {
		if (id === "") {
			const query = (url.searchParams.get("suche") ?? "").toLowerCase();
			const from = Number(url.searchParams.get("ab"));
			const all = [...this.talks.values()].filter((talk) => JSON.stringify(talk).toLowerCase().includes(query));
			const items = all.map(({ gespraech_id, titel, geaendert }) => ({ gespraech_id, titel, geaendert }));
			const next = from + 50 < items.length ? String(from + 50) : null;
			return json({ items: items.slice(from, from + 50), weiter: next });
		}
		const talk = this.talks.get(id);
		if (talk === undefined) return no(404, "GESPRAECH_UNBEKANNT");
		if (method !== "DELETE") return json(talk);
		if (this.isBusy) return no(409, "GESPRAECH_BESCHAEFTIGT");
		this.talks.delete(id);
		return response.writeHead(204).end();
	}

	#card(
		id: string,
		act: string,
		body: Fields,
		json: (value: unknown, code?: number) => unknown,
		no: (code: number, name: string) => unknown,
		response: ServerResponse,
	): unknown {
		const known = this.cards.get(id);
		if (known === undefined) return no(404, "NOT_FOUND");
		if (act === "") return json({ ...known.card, zustand: known.state });
		if (known.state === "angewendet") return no(409, "PREVIEW_APPLIED");
		if (act === "verwerfen") {
			if (!this.dismisses) return response.destroy();
			known.state = "verworfen";
			return response.writeHead(204).end();
		}
		if (this.settings.modus_wirksam !== "schreiben") return no(403, "READ_ONLY");
		if (known.state === "abgelaufen") return no(409, "PREVIEW_EXPIRED");
		if (String(body.einmal_id ?? "").length < 8) return no(400, "INVALID_ARGUMENTS");
		if (this.onApply === "refuse") return no(409, "PREVIEW_STATE_CHANGED");
		if (this.onApply === "lose") return response.destroy();
		known.state = "angewendet";
		if (this.onApply === "vanish") return response.destroy();
		return json({ ok: true, meldung: "Config gespeichert.", ergebnis: {}, zustand: "angewendet" });
	}

	#learning(
		path: string,
		body: Fields,
		json: (value: unknown, code?: number) => unknown,
		no: (code: number, name: string) => unknown,
	): unknown {
		const [, , uid = "", act = "", snapshot = ""] = path.split("/").map(decodeURIComponent);
		const facts = (run: string, n: number) => ({
			...{ run_uid: `uid-${run}`, run_id: run, snapshot_id: `snapshot_${n}`, captured_at_epoch: 1_893_456_000 + n },
			...{ status: "completed", stage: "completion", issue_count: n },
		});
		if (uid === "") {
			const items = this.runs.map((run, n) => {
				const code = this.excluded.get(`uid-${run}`);
				const mark = { excluded_from_learning: code !== undefined, exclusion_code: code ?? "" };
				return { ...facts(run, n), artifacts_state: "available", preview_snapshot_id: `snapshot_${n}`, ...mark };
			});
			return json({ items });
		}
		const run = this.runs.find((one) => `uid-${one}` === uid);
		if (run === undefined) return no(404, "NOT_FOUND");
		if (act === "history") return json({ items: [facts(run, 2), facts(run, 1)] });
		if (act === "snapshots") return json({ snapshot_id: snapshot, artifacts: { long: "x".repeat(5000) } });
		if (body.confirmed !== true) return no(409, "CONFIRMATION_REQUIRED");
		if (body.excluded === true) this.excluded.set(uid, String(body.reason_code));
		else this.excluded.delete(uid);
		return json({ ok: true });
	}
}
