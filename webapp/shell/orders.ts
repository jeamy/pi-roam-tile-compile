// The seam, for what starts or ends a computation. Each hold is a value of its own at the backend, made only where there
// is none: of two devices one gets it. What is sent names it as its claim, so an order that comes late, once the hold
// was freed or used, does nothing.
import { type Fields, fieldsAt, numberOf, textOf } from "../../backend/parse.ts";
import { type Hold, Holds, LOST_MS } from "../../holds.ts";
import type * as Pi from "../../shell/orders.ts";
import { sleep } from "../../sleep.ts";
import { backend } from "../backend.ts";
import { webMessages } from "../messages.ts";
import { backendUrl, placed } from "../place.ts";
import { invalid, uuidv7 } from "./objects.ts";
import { createHash } from "./runtime.ts";

export { type Hold, Holds, inTurn, keeperOf, LOST_MS } from "../../holds.ts";

const START = "hold.";
type Kept = Hold & { readonly what: string; readonly order: string };
const nameOf = (what: string) => `${START}${createHash("sha256").update(what).digest("hex").slice(0, 32)}`;
function keptOf(value: unknown): Kept | undefined {
	const { what, order, address, at, lostAt, run, computes } = fieldsAt(value);
	if (typeof what !== "string" || typeof order !== "string") return undefined;
	const text = (one: unknown) => textOf(one, 4096);
	return {
		what,
		order,
		address: text(address),
		at: text(at),
		lostAt: text(lostAt),
		run: text(run),
		computes: computes !== false,
	};
}
const heldNow = () => backend.names(START).flatMap((name) => keptOf(backend.get(name).value) ?? []);

/** What this page wanted to hold when somebody was first: two may ask in the same moment, which is a hold's mark. */
const tooLate = new Set<string>();

/** How many orders went with a hold: a second one is another. */
const sent = new Map<string, number>();
/** The number of the `n`th order of one hold, from 0. */
const numberOfOrder = (order: string, n: number) => (n === 0 ? order : `${order}-${n}`);

export const claimOf: typeof Pi.claimOf = (what) => {
	const name = nameOf(what);
	const { version, value } = backend.get(name);
	const kept = keptOf(value);
	if (kept === undefined) throw new Error("tile-compile: what is to be sent isn't held any more");
	const n = sent.get(kept.order) ?? 0;
	sent.set(kept.order, n + 1);
	return { order_id: numberOfOrder(kept.order, n), expected: { [name]: version }, claims: [name] };
};

/** What the backend knows of an order: undefined when it never came, `away` when nobody can say now. */
async function stateOf(id: string): Promise<string | undefined> {
	try {
		const answer = await fetch(placed(backendUrl(`/api/orders/${id}`)), {
			cache: "no-store",
			signal: AbortSignal.timeout(15_000),
		});
		if (answer.status === 404) return undefined;
		return textOf(fieldsAt(await answer.json()).state, 40) || "away";
	} catch {
		return "away";
	}
}
/** The last order that came with a hold, and how it stands. */
async function lastOf({ order }: Kept): Promise<{ readonly id: string; readonly state: string | undefined }> {
	const later = numberOfOrder(order, 1);
	const state = await stateOf(later);
	return state === undefined ? { id: order, state: await stateOf(order) } : { id: later, state };
}

/** Has the backend take back what `id` holds: a person looked. */
export async function releaseOrder(id: string, force = false): Promise<void> {
	const answer = await fetch(placed(backendUrl(`/api/orders/${id}/release`)), {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(force ? { force } : {}),
		signal: AbortSignal.timeout(15_000),
	});
	if (answer.ok) return;
	const { code } = fieldsAt(fieldsAt(await answer.json().catch(() => ({}))), "error");
	if (code !== "ORDER_NOT_UNCLEAR" && code !== "ORDER_NOT_FOUND")
		throw new Error(`the order is not released: ${code}`);
}

/** Between two looks at the holds of pages that went. */
const SWEEP_MS = 20_000;
/** A page that lives has sent by then what it holds. */
const YOUNG_MS = 60_000;
/** Since long ago: a person may free it at once. */
const LONG_AGO = new Date(0).toISOString();

export const serveHolds: typeof Pi.serveHolds = (host) => {
	host.serve(Holds, (_params, self) => {
		const close = async (what: string, at: string) => {
			if (tooLate.delete(`${at} ${what}`)) return;
			const name = nameOf(what);
			const kept = keptOf(backend.get(name).value);
			if (kept === undefined || (at !== "" && kept.at !== at)) return;
			// Someone looked, or it is known by other ways how it went: the backend may forget its doubt as well.
			if (kept.lostAt !== "") {
				const { id, state } = await lastOf(kept);
				if (state === "unclear") await releaseOrder(id);
			}
			await backend.change(name, (now) => (keptOf(now)?.order === kept.order ? null : undefined));
		};
		const lose = (what: string, when: string) =>
			backend.change(nameOf(what), (now) => {
				const kept = keptOf(now);
				if (kept === undefined || (kept.lostAt !== "" && when === "")) return undefined;
				return { ...kept, lostAt: when || new Date().toISOString() };
			});
		self.onLive(async (ctx) => {
			const signal = ctx.abortSignal ?? new AbortController().signal;
			while (!signal.aborted) {
				await sleep(SWEEP_MS, signal);
				if (signal.aborted || !backend.writes) continue;
				for (const kept of heldNow()) {
					if (Date.now() - Date.parse(kept.at) < YOUNG_MS || kept.what.startsWith("card ")) continue;
					const { state } = await lastOf(kept);
					// What never came does nothing any more once its hold is gone.
					if (state === undefined || state === "refused" || state === "released") {
						await close(kept.what, kept.at).catch(() => {});
						// Whoever sent it notes how it went, and lets go: this one is for a page that couldn't.
					} else if (state === "done" && Date.now() - Date.parse(kept.at) > LOST_MS) {
						await close(kept.what, kept.at).catch(() => {});
					} else if (state === "unclear" && kept.lostAt !== LONG_AGO)
						await lose(kept.what, LONG_AGO).catch(() => {});
				}
			}
		});
		return {
			all: async () =>
				Object.fromEntries(
					heldNow().map(({ what, address, at, lostAt, run, computes }) => [
						what,
						{ address, at, lostAt, run, computes },
					]),
				),
			mark: async ({ what, address, at, run, computes }) => {
				// The number makes each one differ: the backend takes the same content twice.
				const kept: Kept & Fields = { what, order: uuidv7(), address, at, lostAt: "", run, computes };
				if (!(await backend.put(nameOf(what), 0, kept)).saved) {
					tooLate.add(`${at} ${what}`);
					throw invalid("args", "tile-compile: another page was first", {
						message: webMessages.message("heldElsewhere"),
					});
				}
				return null;
			},
			lose: async ({ what, when }) => {
				await lose(what, when);
				return null;
			},
			close: async ({ what, at }) => {
				await close(what, at);
				return null;
			},
		};
	});
};

export type OpenOrder = {
	readonly id: string;
	readonly path: string;
	readonly by: string;
	readonly at: string;
	readonly state: string;
	readonly hung: boolean;
	readonly subject: readonly string[];
	readonly lost: number;
};
/** The orders that run, or whose end nobody knows. */
export async function openOrders(signal: AbortSignal): Promise<OpenOrder[]> {
	const answer = await fetch(placed(backendUrl("/api/orders?state=open&limit=500")), { cache: "no-store", signal });
	if (!answer.ok) throw new Error(`the backend answered ${answer.status}`);
	const { items } = fieldsAt(await answer.json());
	return (Array.isArray(items) ? items : []).map((item) => {
		const one = fieldsAt(item);
		return {
			...{ id: textOf(one.order_id, 80), path: textOf(one.path, 400), by: textOf(one.by, 80) },
			...{ at: textOf(one.created_at, 40), state: textOf(one.state, 40), hung: one.hung === true },
			subject: Object.values(fieldsAt(one.subject)).map((value) => textOf(value, 4096)),
			lost: numberOf(one.unknown_orders) ?? 0,
		};
	});
}
