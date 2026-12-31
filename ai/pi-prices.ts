// The prices Pi lists for the models of the backend's offers, in USD for a million tokens. First those of the logins every
// new session of this Pi has, whose lists Pi keeps up to date; then the list Pi itself came with, for which nobody has
// to be signed in. A model's name alone says nothing of its price: another address may ask another one for it.
import { BACKGROUND_CONTEXT, PI_WORKSPACE, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { loadProvider, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "../backend/parse.ts";
import type { Offer, Price } from "./model.ts";
import { samePrice } from "./prices.ts";

type Runtime = { readonly value: ServerRuntime };
type Asked = Pick<Offer, "address" | "models">;

/** Pi's own providers by where they are: only one that is asked for is loaded. */
const SHIPPED: Readonly<Record<string, string>> = {
	"https://api.anthropic.com": "anthropic",
	"https://api.openai.com": "openai",
	"https://openrouter.ai/api": "openrouter",
	"https://api.deepseek.com": "deepseek",
	"https://api.mistral.ai": "mistral",
	"https://api.x.ai": "xai",
	"https://api.groq.com/openai": "groq",
	"https://api.cerebras.ai": "cerebras",
	"https://api.together.ai": "together",
	"https://api.fireworks.ai/inference": "fireworks",
	"https://api.moonshot.ai": "moonshotai",
	"https://api.moonshot.cn": "moonshotai-cn",
};

/** For how long the prices found are used again: the table asks for them every half minute. */
const KEPT_MS = 60_000;
/** The logins are waited for no longer: the settings are to be read without them as well. */
const LOGINS_MS = 2000;

/** Where a provider is asked: some write the API's version into the address, some leave it out. */
export function placeOf(address: string): string {
	const url = URL.parse(address.trim());
	return url === null || url.host === ""
		? ""
		: `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\/v1$/, "")}`;
}

/** An amount without what reckoning in binary left behind. */
const amount = (value: unknown): number | null => {
	const found = numberOf(value);
	return found === null || found < 0 || found > 1_000_000 ? null : Number(found.toFixed(6));
};
/** `0` for the cache says that there is none, not that it is free. */
const cached = (value: unknown): number | null => amount(value) || null;
const rateOf = (cost: Fields) => {
	const [input, output] = [amount(cost.input), amount(cost.output)];
	if (input === null || output === null) return undefined;
	return { input, output, cacheWrite: cached(cost.cacheWrite), cacheRead: cached(cost.cacheRead) };
};

/** What a model of Pi's costs, undefined where Pi knows no price: it says 0 for that as well. */
export function piPriceOf(cost: unknown): Price | undefined {
	const fields = isFields(cost) ? cost : {};
	const rate = rateOf(fields);
	if (rate === undefined || (rate.input === 0 && rate.output === 0)) return undefined;
	const tiers = listOf(fields.tiers).map((item) => {
		const tier = fieldsAt(item);
		const [above, rate] = [numberOf(tier.inputTokensAbove), rateOf(tier)];
		// Pi's tier begins behind its number, the backend's with it.
		return above === null || rate === undefined ? undefined : { from: Math.floor(above) + 1, ...rate };
	});
	// With a tier that can't be read the price would be told too low.
	if (tiers.length > 10 || tiers.some((tier) => tier === undefined || tier.from < 1)) return undefined;
	return { ...rate, tiers: tiers.flatMap((tier) => tier ?? []).sort((a, b) => a.from - b.from) };
}

type Found = ReadonlyMap<string, Price>;
const nameOf = (place: string, model: string): string => `${place} ${model}`;

/** The prices of the logins this Pi's new sessions have, by address and model. The nearest login is the last one. */
async function ofLogins(runtime: Runtime, wanted: ReadonlySet<string>): Promise<Found> {
	const found = new Map<string, Price>();
	await runtime.value.host.root(
		async (root) => {
			// As the server: a definition holds the login's address, and only its price leaves here.
			const models = await root.get(SessionModels, { workspace: PI_WORKSPACE, agents: "new" });
			// The server's own, always given.
			const { list, definition } = models;
			if (list === undefined || definition === undefined) return;
			await until(models.complete, (complete) => complete, root);
			for (const { provider, models: listed } of await list({}, root)) {
				for (const { model } of listed.filter(({ model }) => wanted.has(model))) {
					const { baseUrl, cost } = fieldsAt(await definition({ provider, model }, root));
					const price = piPriceOf(cost);
					if (price !== undefined) found.set(nameOf(placeOf(textOf(baseUrl, 2000)), model), price);
				}
			}
		},
		withAbortSignal(AbortSignal.timeout(LOGINS_MS), BACKGROUND_CONTEXT),
	);
	return found;
}

/** The price in the list Pi came with. */
async function shipped(place: string, model: string): Promise<Price | undefined> {
	const id = Object.hasOwn(SHIPPED, place) ? SHIPPED[place]! : "";
	const provider = id === "" ? undefined : await loadProvider(id);
	const known = provider?.getModels().find((one) => one.id === model && placeOf(one.baseUrl) === place);
	return piPriceOf(known?.cost);
}

async function find(runtime: Runtime, offers: readonly Asked[]) {
	const wanted = new Set(offers.flatMap(({ models }) => models));
	// Without them there is still the list Pi came with.
	const logins = await ofLogins(runtime, wanted).catch((): Found => new Map());
	const prices: Record<string, Price> = {};
	for (const model of wanted) {
		const places = offers.filter(({ models }) => models.includes(model)).map(({ address }) => placeOf(address));
		const each = await Promise.all(
			places.map(
				async (place) => logins.get(nameOf(place, model)) ?? (await shipped(place, model).catch(() => undefined)),
			),
		);
		const [first] = each;
		// The backend has one price for a model, whichever offer is asked for it.
		if (first !== undefined && each.every((one) => one !== undefined && samePrice(one, first))) prices[model] = first;
	}
	return prices;
}

let last: { readonly key: string; readonly at: number; readonly prices: Promise<Record<string, Price>> } | undefined;

/** Pi's prices by model, for those of `offers` it has one for. */
export function piPrices(runtime: Runtime, offers: readonly Asked[]): Promise<Record<string, Price>> {
	const key = JSON.stringify(offers.map(({ address, models }) => [address, models]));
	if (last === undefined || last.key !== key || Date.now() - last.at > KEPT_MS) {
		last = { key, at: Date.now(), prices: find(runtime, offers) };
	}
	return last.prices;
}
