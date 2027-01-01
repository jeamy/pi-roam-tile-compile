// The card a start, a resume or a stop was opened from, on the server. It counts once in the whole Pi: it is noted as used
// before anything is sent, let go when the backend says no, and dismissed there once something was sent, also when no
// answer came. The backend is never asked to carry it out: it would do by itself what was just sent.

import { BackendFailure, problemOf } from "../backend/failure.ts";
import type { Run, RunRef } from "../contract.ts";
import { backendOf } from "../send-once.ts";
import type { Context } from "../shell/objects.ts";
import type { keeperOf } from "../shell/orders.ts";
import { type Want, wantOf } from "./acting.ts";
import { codeOf, dismissCard, isCardId, readCard } from "./calls.ts";
import type { Card } from "./model.ts";

type Keeper = ReturnType<typeof keeperOf>;

/** What a used card is held by, beside the runs' folders and the starts. */
const keyOf = (address: string, card: string) => `card ${backendOf(address)} ${card}`;

/** Told of each card that was used, let go or dismissed here: every table that shows it looks at it anew. */
export const onCards = new Set<(card: string) => void>();
const tell = (card: string) => {
	for (const one of onCards) one(card);
};

/** What became of the card, for the person: `""` without one. */
export type Spent = { readonly card?: string };
export type Carrying = {
	/** Notes it as used, before anything is sent. */
	readonly hold: (ctx: Context) => Promise<void>;
	/** Nothing was carried out: it may be used again. */
	readonly drop: (ctx: Context) => Promise<void>;
	/** Something was sent: dismisses it. `open`: that failed, and it is tried again as long as it is shown. */
	readonly spend: (ctx: Context) => Promise<Spent>;
};
const nothing = async () => {};
const NO_CARD: Carrying = { hold: nothing, drop: nothing, spend: async () => ({}) };
/** What is sent isn't what the card proposes: the card is left as it is, for what it does propose. */
const LEFT: Carrying = { ...NO_CARD, spend: async () => ({ card: "differs" }) };

/**
 * The card `id`, `""` for none, for something that is about to be sent to `address`; or why it can't be used: its state
 * by now, `sent` when it was used already, `other` when it asks for something else, or the backend's code. `run`: the run
 * to be resumed or stopped, which has to be the one of its id among `runs`. `differs`: whether what is sent is something
 * else than the card proposes; it doesn't count as used by that.
 */
export async function carriedBy(
	keeper: Keeper,
	{ address, id, kind, run, runs = [], differs }: Wanted,
	ctx: Context,
	signal: AbortSignal,
): Promise<{ readonly carrying: Carrying } | { readonly no: string }> {
	if (id === "") return { carrying: NO_CARD };
	if (!isCardId(id)) return { no: "gone" };
	const key = keyOf(address, id);
	let card: Card | undefined;
	try {
		card = await readCard(address, id, signal);
	} catch (error) {
		if (!(error instanceof BackendFailure)) throw error;
		return { no: codeOf(error) || problemOf(error) };
	}
	if (card === undefined) return { no: "gone" };
	if (card.state !== "waiting") return { no: card.state };
	if (await keeper.isOpen(key, ctx)) return { no: keeper.isFlying(key) ? "running" : "sent" };
	const want = wantOf(card);
	if (want.kind !== kind) return { no: "other" };
	if (want.kind !== "start") {
		if (run === undefined || want.run !== run.id) return { no: "other" };
		if (runs.filter((one) => one.id === run.id).length > 1) return { no: "RUN_AMBIGUOUS" };
	}
	if (differs?.(want)) return { carrying: LEFT };
	const at = new Date().toISOString();
	const drop = async (ctx: Context) => {
		await keeper.close(key, ctx, at);
		tell(id);
	};
	return {
		carrying: {
			hold: async (ctx) => {
				await keeper.mark(key, ctx, { address, at, run: run?.id ?? "", computes: false });
				tell(id);
			},
			drop,
			spend: async (ctx) => {
				const card = await dismissed(address, id);
				if (card === "open") await keeper.lost(key, ctx);
				else await keeper.close(key, ctx, at);
				tell(id);
				return { card };
			},
		},
	};
}
type Wanted = {
	readonly address: string;
	readonly id: string;
	readonly kind: "resume" | "stop" | "start";
	readonly run?: RunRef;
	readonly runs?: readonly Run[];
	readonly differs?: (want: Want) => boolean;
};

/** Dismisses the card at the backend: `open` when it still waits there afterwards, else the state it is in. */
async function dismissed(address: string, id: string): Promise<string> {
	try {
		await dismissCard(address, id, AbortSignal.timeout(10_000));
		return "dismissed";
	} catch {
		// It may have run out meanwhile, or have been used in tile_compile's own page.
		const now = await readCard(address, id, AbortSignal.timeout(10_000)).catch(() => "unread" as const);
		if (now === "unread") return "open";
		return now === undefined ? "gone" : now.state === "waiting" ? "open" : now.state;
	}
}

/**
 * `card` as it stands for the tables of this Pi. One that was used here and still waits at the backend is dismissed there
 * now: its dismissal failed, or the Pi ended before it.
 */
export async function asUsed(keeper: Keeper, address: string, card: Card, ctx: Context): Promise<Card> {
	const key = keyOf(address, card.id);
	if (!(await keeper.isOpen(key, ctx))) return card;
	if (keeper.isFlying(key)) return card.state === "waiting" ? { ...card, state: "running" } : card;
	const state = card.state === "waiting" ? await dismissed(address, card.id) : card.state;
	if (state === "open") return { ...card, state: "sent" };
	await keeper.close(key, ctx);
	return { ...card, state: state as Card["state"] };
}
