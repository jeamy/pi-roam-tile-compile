// What a question costs, by the backend's own rules: no page, no backend, so the server and the page say the same.
//
// Before each round the backend sets aside what it could cost at most: its input, estimated from the bytes and as if
// all of it went into the cache, and the whole of the output's limit. The input is an estimate: a tier that a quarter more
// of it would reach counts as well. When that doesn't fit into the month's budget, the round isn't asked.
import type { Cost, Price, Setup, Usage } from "./model.ts";

/** Below this share of the budget left it is said to be nearly used up. */
const NEARLY = 0.1;
/** A budget with room for no more rounds than this counts as nearly used up as well. */
const FEW_ROUNDS = 3;
/** The backend takes a token for this many bytes. */
const TOKEN_BYTES = 3;

export type Outlook = {
	/** `none`: no budget is set. `noPrice`: with a budget the backend asks no model without a price. */
	readonly state: "none" | "enough" | "nearly" | "reached" | "noPrice";
	/** What is left of the budget, null without one. */
	readonly left: number | null;
	/** What the first round is set aside with at the least, null without a price. The tools' own texts come on top. */
	readonly round: number | null;
	/** For how many rounds that is enough, at the most; null without a budget or a price. */
	readonly rounds: number | null;
};

/** Whether a question can be asked of a model at all, or the program answers itself. */
export function isFree({ offers, choice }: Setup): boolean {
	const offer = offers.find(({ id }) => id === choice.offer);
	return offer === undefined || choice.model === "" || (offer.needsKey && offer.key === "missing");
}

/** What a request of `tokens` going in is charged by: the highest tier it reaches, for all of it. */
export const rateAt = (price: Price, tokens: number): Omit<Price, "tiers"> =>
	price.tiers.findLast(({ from }) => tokens >= from) ?? price;

export const priceOf = ({ prices }: Pick<Setup, "prices">, model: string): Price | undefined =>
	Object.hasOwn(prices, model) ? prices[model] : undefined;

/** How the budget stands for a question of `bytes` with the history before it. */
export function outlookOf(setup: Setup, usage: Usage, bytes: number): Outlook {
	const price = priceOf(setup, setup.choice.model);
	const tokens = Math.ceil(bytes / TOKEN_BYTES);
	const costAt = (reached: number): number | null => {
		const { input = null, output = null, cacheWrite = null } = price === undefined ? {} : rateAt(price, reached);
		if (input === null || output === null) return null;
		return (tokens * Math.max(input, cacheWrite ?? input) + setup.limits.outputTokens * output) / 1e6;
	};
	const [cost, more] = [costAt(tokens), costAt(tokens + Math.ceil(tokens / 4))];
	const round = cost === null || more === null ? null : Math.max(cost, more);
	const { budget } = usage;
	if (budget === null) return { state: "none", left: null, round, rounds: null };
	const left = Math.max(0, budget - usage.spent - usage.reserved);
	if (round === null) return { state: "noPrice", left, round, rounds: null };
	const rounds = round === 0 ? setup.limits.rounds : Math.floor(left / round);
	const nearly = left < budget * NEARLY || rounds <= FEW_ROUNDS;
	return { state: rounds < 1 ? "reached" : nearly ? "nearly" : "enough", left, round, rounds };
}

export const NO_COST: Cost = { rounds: 0, input: 0, output: 0, cost: 0, estimated: false };

/** `sum` with a round more: a round without a price makes the whole unknown. */
export const plusRound = (
	sum: Cost,
	round: { input: number; output: number; cost: number | null; estimated: boolean },
): Cost => ({
	rounds: sum.rounds + 1,
	input: sum.input + round.input,
	output: sum.output + round.output,
	cost: sum.cost === null || round.cost === null ? null : sum.cost + round.cost,
	estimated: sum.estimated || round.estimated,
});
