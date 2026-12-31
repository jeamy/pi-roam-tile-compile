// A model's saved price beside the one Pi lists for it: no page, no server, so both say the same. Nothing here changes a
// saved price; it says which are Pi's, which are an owner's own, and which wait to be taken over.
import type { Noted, Price, PriceStand, Tier } from "./model.ts";

export const PRICES = ["input", "output", "cacheWrite", "cacheRead"] as const satisfies readonly (keyof Price)[];
export type PriceOf = (typeof PRICES)[number];
type Rate = Pick<Price, PriceOf>;

const same = (a: number | null, b: number | null): boolean =>
	a === null || b === null ? a === b : Math.abs(a - b) < 1e-9;
const sameRate = (a: Rate, b: Rate): boolean => PRICES.every((of) => same(a[of], b[of]));
/** Pi names the last token of the lower tier, the backend the first of the higher: one apart is the same tier. */
const sameTier = (a: Tier, b: Tier): boolean => Math.abs(a.from - b.from) <= 1 && sameRate(a, b);

export function samePrice(a: Price, b: Price, tiers = true): boolean {
	if (!sameRate(a, b)) return false;
	return !tiers || (a.tiers.length === b.tiers.length && a.tiers.every((tier, at) => sameTier(tier, b.tiers[at]!)));
}

/** Pi's price for a model `saved` stands for: a cache field Pi says nothing of stays as it is. */
export function takenFrom(pi: Price, saved: Price | undefined): Price {
	const filled = <T extends Rate>(rate: T, before: Rate | undefined): T => ({
		...rate,
		cacheWrite: rate.cacheWrite ?? before?.cacheWrite ?? null,
		cacheRead: rate.cacheRead ?? before?.cacheRead ?? null,
	});
	return {
		...filled(pi, saved),
		tiers: pi.tiers.map((tier) => {
			const before = saved?.tiers.find(({ from }) => Math.abs(from - tier.from) <= 1);
			return { ...filled(tier, before), from: before?.from ?? tier.from };
		}),
	};
}

/**
 * How the saved price of a model stands to Pi's. `note`: what an owner last saved from a table for it, and what Pi said
 * then: by that a price is known to be meant as another one. `noTiers`: the backend dropped the tiers it was sent.
 * `tierless`: somebody deleted the model's tiers, which says the same of the whole price.
 */
export function standOf(
	saved: Price | undefined,
	pi: Price,
	note: Noted | undefined,
	{ noTiers = false, tierless = false } = {},
): { readonly stand: PriceStand; readonly changed: boolean } {
	const changed = note !== undefined && !samePrice(note.pi, pi);
	if (saved === undefined) return { stand: "open", changed };
	const taken = takenFrom(pi, saved);
	if (samePrice(saved, taken)) return { stand: "same", changed: false };
	const own =
		(tierless && pi.tiers.length > 0) ||
		(note !== undefined &&
			samePrice(saved, note.saved, !noTiers) &&
			!samePrice(note.saved, takenFrom(note.pi, note.saved), !noTiers));
	if (own) return { stand: "own", changed };
	return { stand: noTiers && samePrice(saved, taken, false) ? "tiers" : "open", changed };
}

/** Whether large requests cost more than the saved price says. */
export const isDearer = (saved: Price | undefined, pi: Price): boolean =>
	pi.tiers.length > 0 && (saved?.tiers.length ?? 0) === 0;
