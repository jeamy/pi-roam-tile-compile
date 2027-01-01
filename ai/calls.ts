// The calls of the backend's AI, each checked as it comes in. The key of an offer goes one way only: `writeKey` hands it
// on, and no answer, error or value here ever holds one.

import { BackendFailure } from "../backend/failure.ts";
import { getBytes, MIB } from "../backend/http.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "../backend/parse.ts";
import { plain } from "../backend/plain.ts";
import { toBase64 } from "../bytes.ts";
import { createHash } from "../shell/runtime.ts";
import type {
	Card,
	Change,
	Choice,
	Found,
	KeyState,
	Learned,
	Limits,
	Mode,
	Models,
	Offer,
	Price,
	Probed,
	Settings,
	Setup,
	Snapshot,
	Talk,
	Usage,
} from "./model.ts";
import { EFFORTS } from "./model.ts";
import { cardOf, resolvedText, talkOf, words } from "./reading.ts";
import { ask, askFields } from "./request.ts";

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

const MODES: Readonly<Record<string, Mode>> = { aus: "off", lesen: "read", schreiben: "write" };
const MODE_NAMES = { off: "aus", read: "lesen", write: "schreiben" } as const;
const KEYS: Readonly<Record<string, KeyState>> = { umgebung: "environment", gespeichert: "stored" };
const APIS = { anthropic: "anthropic", openai: "openai_kompatibel" } as const;

const whole = (value: unknown, fallback: number) => Math.round(numberOf(value) ?? fallback);

/** What the backend itself says of its settings: how its prices are to Pi's is found out here. */
export type Stored = Omit<Settings, "fromPi" | "noTiers"> & {
	/** The models whose tiers someone deleted, unlike those that never had any. */
	readonly tierless: readonly string[];
};

/** The settings as the backend has them. It tells whether there is a key, never the key. */
export async function readSettings(address: string, signal: AbortSignal): Promise<Stored> {
	return settingsOf(address, await askFields(address, "/api/ki/einstellungen", signal));
}

function settingsOf(address: string, raw: Fields): Stored {
	const mode = MODES[textOf(raw.modus)];
	if (mode === undefined || !Array.isArray(raw.angebote)) throw bad("the AI's settings");
	const offers = raw.angebote.flatMap((item): Offer[] => {
		const offer = fieldsAt(item);
		const id = textOf(offer.kennung, 40);
		if (!/^[a-z0-9_]+$/.test(id)) return [];
		return [
			{
				id,
				name: words(offer.name, 80) || id,
				api: offer.umsetzung === APIS.anthropic ? "anthropic" : "openai",
				address: textOf(offer.adresse, 500),
				models: listOf(offer.modelle).flatMap((model) => textOf(model, 200) || []),
				needsKey: offer.key_noetig === true,
				images: offer.bilder === true,
				effortField: textOf(offer.effort_feld, 40),
				eagerInput: offer.eager_input_streaming !== false,
			},
		];
	});
	const mcp = fieldsAt(raw.mcp);
	const address_ = textOf(mcp.adresse, 300);
	const wahl = fieldsAt(raw.wahl);
	const grenzen = fieldsAt(raw.grenzen);
	const parts = {
		...(address_ === "" ? {} : { mcp: { address: address_, token: mcp.token_noetig === true } }),
		mode,
		offers,
		choice: {
			offer: textOf(wahl.angebot, 200),
			model: textOf(wahl.modell, 200),
			effort: EFFORTS.find((one) => one === wahl.effort) ?? "",
		} satisfies Choice,
		limits: {
			rounds: whole(grenzen.max_runden, 12),
			outputTokens: whole(grenzen.max_ausgabe_tokens, 16_000),
			seconds: whole(grenzen.zeitlimit_s, 300),
		} satisfies Limits,
		prices: pricesOf(raw),
		tierless: Object.entries(fieldsAt(raw.preise)).flatMap(([model, price]) => {
			const { stufen } = fieldsAt(price);
			return Array.isArray(stufen) && stufen.length === 0 ? [model] : [];
		}),
		budget: numberOf(fieldsAt(raw.budget).monat_usd),
	};
	const keys = Object.fromEntries(
		offers.map(({ id }) => {
			const key = fieldsAt(raw.keys, id);
			const state: KeyState = KEYS[textOf(key.zustand)] ?? "missing";
			return [id, { state, variable: textOf(key.variable, 100) }];
		}),
	);
	// Of all the backend said but the keys' states: a key set changes nothing that was seen.
	const { keys: _keys, ...said } = raw;
	return {
		...parts,
		backend: address,
		stamp: createHash("sha256")
			.update(JSON.stringify([address, said]))
			.digest("base64url")
			.slice(0, 24),
		effective: MODES[textOf(raw.modus_wirksam)] ?? mode,
		ceiling: MODES[textOf(raw.obergrenze)] ?? "write",
		keys,
	};
}

const pricesOf = (raw: Fields): Record<string, Price> =>
	Object.fromEntries(Object.entries(fieldsAt(raw.preise)).map(([model, price]) => [model, priceOf(fieldsAt(price))]));

const rateOf = (rate: Fields) => ({
	input: numberOf(rate.eingabe),
	output: numberOf(rate.ausgabe),
	cacheWrite: numberOf(rate.cache_schreiben),
	cacheRead: numberOf(rate.cache_lesen),
});
const priceOf = (price: Fields): Price => ({
	...rateOf(price),
	tiers: listOf(price.stufen)
		.flatMap((item) => {
			const tier = fieldsAt(item);
			const from = whole(tier.ab_eingabe_tokens, 0);
			return from < 1 ? [] : [{ from, ...rateOf(tier) }];
		})
		.sort((a, b) => a.from - b.from)
		.slice(0, 10),
});
const rateBody = ({ input, output, cacheWrite, cacheRead }: Omit<Price, "tiers">): Fields => ({
	...{ eingabe: input, ausgabe: output, cache_schreiben: cacheWrite, cache_lesen: cacheRead },
});

/** What someone who asks needs of the settings: no provider's address, no variable. */
export const setupOf = (settings: Settings): Setup => ({
	...{ backend: settings.backend, mode: settings.effective, choice: settings.choice, limits: settings.limits },
	...{ prices: settings.prices, budget: settings.budget },
	fromPi: Object.fromEntries(
		Object.entries(settings.fromPi).map(([model, { stand, changed, dearer }]) => [model, { stand, changed, dearer }]),
	),
	offers: settings.offers.map(({ id, name, models, needsKey, images }) => ({
		...{ id, name, models, needsKey, images },
		key: settings.keys[id]?.state ?? "missing",
	})),
});

/**
 * Sets one part of the settings; the backend keeps the others as they are. `before`: as it had them. Answers the prices it
 * has then.
 */
export async function writeSettings(
	before: Stored,
	change: Change,
	signal: AbortSignal,
): Promise<Record<string, Price>> {
	const body = changeBody(change, before.prices);
	return pricesOf(await askFields(before.backend, "/api/ki/einstellungen", signal, { method: "PUT", body }));
}

function changeBody(change: Change, before: Stored["prices"]): Fields {
	switch (change.part) {
		case "mode":
			return { modus: MODE_NAMES[change.mode] };
		case "choice": {
			const { offer, model, effort } = change.choice;
			return { wahl: { angebot: offer, modell: model, effort } };
		}
		case "limits": {
			const { rounds, outputTokens, seconds } = change.limits;
			return { grenzen: { max_runden: rounds, max_ausgabe_tokens: outputTokens, zeitlimit_s: seconds } };
		}
		case "budget":
			return { budget: { monat_usd: change.budget } };
		case "prices":
			// All of them: the backend forgets those it isn't sent. An empty list deletes a model's tiers for good, so it is
			// sent only where there were some; a backend from before tiers leaves them out.
			return {
				preise: Object.fromEntries(
					Object.entries(change.prices).map(([model, price]) => [
						model,
						{
							...rateBody(price),
							...(price.tiers.length === 0 && (before[model]?.tiers.length ?? 0) === 0
								? {}
								: { stufen: price.tiers.map((tier) => ({ ab_eingabe_tokens: tier.from, ...rateBody(tier) })) }),
						},
					]),
				),
			};
		case "offers":
			return {
				angebote: change.offers.map((offer) => ({
					kennung: offer.id,
					umsetzung: APIS[offer.api],
					name: offer.name,
					adresse: offer.address,
					modelle: offer.models,
					key_noetig: offer.needsKey,
					bilder: offer.images,
					effort_feld: offer.effortField,
					eager_input_streaming: offer.eagerInput,
				})),
			};
	}
}

/** Hands an offer's key on, or with null has the stored one removed. */
export async function writeKey(address: string, offer: string, key: string | null, signal: AbortSignal): Promise<void> {
	await ask(address, `/api/ki/key/${encodeURIComponent(offer)}`, signal, {
		...(key === null ? { method: "DELETE" } : { method: "PUT", body: { key }, secret: key }),
	});
}

/** The models the offer's provider names. It costs nothing. */
export async function readModels(address: string, offer: string, signal: AbortSignal): Promise<Models> {
	const said = await askFields(address, "/api/ki/modelle", signal, {
		...{ method: "POST", body: { angebot: offer }, ms: 60_000 },
	});
	return {
		...outcomeOf(said),
		models: listOf(said.modelle).flatMap((item) => {
			const { id, name } = fieldsAt(item);
			return textOf(id, 200) === "" ? [] : [{ id: textOf(id, 200), name: words(name, 200) }];
		}),
	};
}

/** Asks a model for one word. It costs tokens, and the budget doesn't hold it back. */
export async function probe(address: string, offer: string, model: string, signal: AbortSignal): Promise<Probed> {
	const said = await askFields(address, "/api/ki/pruefen", signal, {
		...{ method: "POST", body: { angebot: offer, modell: model }, ms: 60_000 },
	});
	return { ...outcomeOf(said), ms: whole(said.dauer_ms, 0) };
}

const outcomeOf = ({ ok, code, meldung }: Fields) => ({
	ok: ok === true,
	code: words(code, 80),
	words: words(meldung, 600),
});

export async function readUsage(address: string, signal: AbortSignal): Promise<Usage> {
	const raw = await askFields(address, "/api/ki/verbrauch", signal);
	const spent = numberOf(raw.kosten);
	if (spent === null) throw bad("the AI's usage");
	return {
		month: textOf(raw.monat, 10),
		spent,
		reserved: numberOf(raw.reserviert) ?? 0,
		budget: numberOf(raw.budget_monat_usd),
		unpriced: raw.runden_ohne_preis === true,
		models: listOf(raw.modelle).map((item) => {
			const model = fieldsAt(item);
			const count = (name: string) => numberOf(model[name]) ?? 0;
			return {
				offer: words(model.angebot, 80),
				model: words(model.modell, 200),
				rounds: whole(model.runden, 0),
				estimated: whole(model.geschaetzte_runden, 0),
				unpriced: whole(model.runden_ohne_preis, 0),
				input: count("eingabe_tokens") + count("cache_schreiben_tokens") + count("cache_lesen_tokens"),
				output: count("ausgabe_tokens"),
				cost: count("kosten"),
			};
		}),
	};
}

export async function findTalks(address: string, query: string, from: string, signal: AbortSignal): Promise<Found> {
	const search = new URLSearchParams({ suche: query, ab: from || "0", anzahl: "50" });
	const raw = await askFields(address, `/api/ki/gespraeche?${search}`, signal);
	if (!Array.isArray(raw.items)) throw bad("the conversations");
	return {
		items: raw.items.flatMap((item) => {
			const { gespraech_id, titel, geaendert } = fieldsAt(item);
			const id = textOf(gespraech_id, 40);
			return isTalkId(id) ? [{ id, title: words(titel, 200), at: textOf(geaendert, 40) }] : [];
		}),
		next: textOf(raw.weiter, 20),
	};
}

export const isTalkId = (id: string): boolean => /^g_[0-9a-f]{32}$/.test(id);

/** The conversation as stored; undefined when the backend has none by that id. */
export async function readTalk(address: string, id: string, signal: AbortSignal): Promise<Talk | undefined> {
	try {
		const raw = await askFields(address, talkPath(id), signal, { ms: 30_000, bytes: 32 * MIB });
		const talk = talkOf(raw, id);
		if (talk === undefined) throw bad("a conversation");
		return talk;
	} catch (error) {
		if (codeOf(error) === "GESPRAECH_UNBEKANNT") return undefined;
		throw error;
	}
}

export const removeTalk = (address: string, id: string, signal: AbortSignal) =>
	ask(address, talkPath(id), signal, { method: "DELETE" });

const talkPath = (id: string) => `/api/ki/gespraeche/${encodeURIComponent(id)}`;

export const codeOf = (error: unknown): string => (error instanceof BackendFailure ? (error.answer?.code ?? "") : "");

export type Reference = { readonly ref: string; readonly conversation: string; readonly resolved: string };

/** Has the backend make a reference of `form`, in `conversation` or in one begun for it. It asks no model. */
export async function refer(
	address: string,
	what: {
		readonly form: string;
		readonly conversation: string;
		readonly draft: unknown;
		readonly selection: string;
		readonly language: "de" | "en";
	},
	signal: AbortSignal,
): Promise<Reference> {
	const { form, conversation, draft, selection, language } = what;
	const raw = await askFields(address, "/api/ki/bezug", signal, {
		method: "POST",
		body: {
			form,
			sprache: language,
			...(conversation === "" ? {} : { gespraech_id: conversation }),
			...(draft === undefined ? {} : { entwurf: draft }),
			...(selection === "" ? {} : { auswahl: selection }),
		},
		ms: 60_000,
	});
	const [ref, id] = [textOf(raw.bezug_id, 60), textOf(raw.gespraech_id, 40)];
	if (!isRef(ref) || !isTalkId(id)) throw bad("a reference");
	return { ref, conversation: id, resolved: resolvedText(raw.aufgeloest) };
}

const isRef = (ref: string): boolean => /^b_[0-9a-f]{32}_[0-9a-f]{16}$/.test(ref);
/** The conversation a reference belongs to, `""` when it is none. */
export const talkOfRef = (ref: string): string => (isRef(ref) ? `g_${ref.slice(2, 34)}` : "");

export const isCardId = (id: string): boolean => /^k_[0-9a-f]{32}$/.test(id);
/** The longest config a look takes (`contract.ts`). */
const CONFIG_CHARS = 500_000;
const cardPath = (id: string, act = "") => `/api/ki/karten/${encodeURIComponent(id)}${act}`;

/** The card as it stands now; undefined when the backend doesn't have it any more. */
export async function readCard(address: string, id: string, signal: AbortSignal): Promise<Card | undefined> {
	try {
		const card = cardOf(await askFields(address, cardPath(id), signal));
		if (card === undefined || card.id !== id) throw bad("a card");
		return card;
	} catch (error) {
		if (codeOf(error) === "NOT_FOUND") return undefined;
		throw error;
	}
}

/** The config the card `id` brings as its text, whole: undefined when it brings none, or one that doesn't show as it is. */
export async function readCardText(address: string, id: string, signal: AbortSignal): Promise<string | undefined> {
	const { yaml } = fieldsAt((await askFields(address, cardPath(id), signal)).argumente);
	if (typeof yaml !== "string" || yaml === "" || yaml.length > CONFIG_CHARS) return undefined;
	const text = yaml.replaceAll("\r\n", "\n");
	return plain(text) === text ? text : undefined;
}

/** Has the backend do what the card says. `once` names this confirmation. */
export async function applyCard(address: string, id: string, once: string, signal: AbortSignal): Promise<string> {
	const raw = await askFields(address, cardPath(id, "/anwenden"), signal, {
		...{ method: "POST", body: { einmal_id: once }, ms: 120_000 },
	});
	if (raw.ok !== true) throw bad("a card");
	return words(raw.meldung, 600);
}

export const dismissCard = (address: string, id: string, signal: AbortSignal) =>
	ask(address, cardPath(id, "/verwerfen"), signal, { method: "POST", body: {} });

export async function readLearned(address: string, signal: AbortSignal): Promise<Learned[]> {
	const raw = await askFields(address, "/api/pi/run-learning?limit=500", signal, { bytes: 8 * MIB });
	if (!Array.isArray(raw.items)) throw bad("the learning archive");
	return raw.items.flatMap((item) => {
		const run = fieldsAt(item);
		const uid = textOf(run.run_uid, 100);
		if (uid === "") return [];
		const { id: _id, ...facts } = snapshotOf(run);
		return [
			{
				...facts,
				uid,
				run: words(run.run_id, 300),
				files: textOf(run.artifacts_state, 40),
				excluded: run.excluded_from_learning === true,
				why: textOf(run.exclusion_code, 80),
				preview: textOf(run.preview_snapshot_id, 200) !== "",
			},
		];
	});
}

export async function readSnapshots(address: string, uid: string, signal: AbortSignal): Promise<Snapshot[]> {
	const raw = await askFields(address, `${learnedPath(uid)}/history?summary=true&limit=100`, signal);
	if (!Array.isArray(raw.items)) throw bad("a run's snapshots");
	return raw.items.flatMap((item) => (isFields(item) ? [snapshotOf(item)] : []));
}

/** A snapshot as JSON over lines, its long parts shortened: whole it is some megabytes of measures. */
export async function readSnapshot(address: string, uid: string, id: string, signal: AbortSignal): Promise<string> {
	const path = `${learnedPath(uid)}/snapshots/${encodeURIComponent(id)}`;
	const raw = await askFields(address, path, signal, { ms: 30_000, bytes: 48 * MIB });
	return words(JSON.stringify(condensed(raw), null, "\t"), 200_000);
}

const [DEEP, MANY, LONG] = [4, 30, 600];
function condensed(value: unknown, depth = 0): unknown {
	if (typeof value === "string") return value.length > LONG ? `${value.slice(0, LONG)} …` : value;
	if (typeof value !== "object" || value === null) return value;
	const size = Object.keys(value).length;
	if (depth >= DEEP && size > 0) return `… (${size})`;
	if (Array.isArray(value)) {
		const some = value.slice(0, MANY).map((one) => condensed(one, depth + 1));
		return size > MANY ? [...some, `… (${size})`] : some;
	}
	return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, condensed(one, depth + 1)]));
}

/** The archived picture of a run's result, as an address that holds it. */
export async function readPreview(address: string, uid: string, signal: AbortSignal): Promise<string> {
	const png = await getBytes(address, `${learnedPath(uid)}/preview`, { ms: 30_000, bytes: 8 * MIB }, signal);
	return `data:image/png;base64,${toBase64(png)}`;
}

/** Tells the archive where a run's folder is now. */
export const relink = (address: string, uid: string, dir: string, signal: AbortSignal) =>
	ask(address, `/api/pi/run-contexts/${encodeURIComponent(uid)}/relink`, signal, {
		method: "POST",
		body: { confirmed: true, run_dir: dir },
	});

/** Lets an MCP client read the subject `ref` for a quarter of an hour. */
export async function share(address: string, ref: string, signal: AbortSignal) {
	const path = `/api/ki/bezug/${encodeURIComponent(ref)}/freigabe`;
	const raw = await askFields(address, path, signal, { method: "POST", body: {} });
	return { id: textOf(raw.bezug_id, 60), until: textOf(raw.laeuft_ab, 40) };
}

export const exclude = (address: string, uid: string, why: string | null, signal: AbortSignal) =>
	ask(address, `${learnedPath(uid)}/exclusion`, signal, {
		method: "POST",
		body: { confirmed: true, excluded: why !== null, ...(why === null ? {} : { reason_code: why }) },
	});

const learnedPath = (uid: string) => `/api/pi/run-learning/${encodeURIComponent(uid)}`;

function snapshotOf(run: Fields): Snapshot {
	const at = numberOf(run.captured_at_epoch);
	return {
		id: textOf(run.snapshot_id, 200),
		at: at === null ? "" : new Date(at * 1000).toISOString(),
		status: textOf(run.status, 40),
		stage: textOf(run.stage, 40),
		issues: whole(run.issue_count, 0),
	};
}
