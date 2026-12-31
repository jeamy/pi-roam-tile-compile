// What an owner last saved as prices from a table, and what Pi listed then: by that a price of their own is told from one
// that only waits to be taken over, and a change in Pi's list is seen. The backend keeps none of it.
import {
	bool,
	type Context,
	type FacetHost,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	type Reference,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { tileCompilePlugin } from "../plugin.ts";
import { backendOf } from "../send-once.ts";
import type { Stored } from "./calls.ts";
import { Noted, type Price, type Settings } from "./model.ts";
import { isDearer, standOf } from "./prices.ts";

/** `noTiers`: the backend left out the tiers it was sent. */
const Notes = obj({ models: map(Noted), noTiers: bool() });
type Notes = Static<typeof Notes>;
const NONE: Notes = { models: {}, noTiers: false };

/** By backend: one stored value of the whole Pi. */
const Kept = tileCompilePlugin.document("ai-price-notes", {
	schema: map(Notes),
	version: 1,
	persist: true,
	initial: () => ({}),
	checkpointWhen: () => true,
});

/** Server code only: it checks no caller. */
export const PriceNotes = tileCompilePlugin.local("ai-price-notes", {
	version: 1,
	params: {},
	members: {
		of: method(obj({ backend: str() }), Notes),
		note: method(obj({ backend: str(), notes: Notes })),
	},
});

export function servePriceNotes(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PriceNotes, (_params, self) => {
		const kept = self.document(Kept);
		return {
			of: ({ backend }, ctx) =>
				self.tx(async (tx) => {
					const all = await tx.draft(kept);
					const key = backendOf(backend);
					return Object.hasOwn(all, key) ? (JSON.parse(JSON.stringify(all[key])) as Notes) : NONE;
				}, ctx),
			note: ({ backend, notes }, ctx) =>
				self.tx(async (tx) => {
					(await tx.draft(kept))[backendOf(backend)] = notes;
					return null;
				}, ctx),
		};
	});
}

/** How the backend's prices stand to `pi`, Pi's, for each model Pi has one for. */
export async function comparedWith(
	pi: Readonly<Record<string, Price>>,
	{ backend, prices, tierless }: Pick<Stored, "backend" | "prices" | "tierless">,
	notes: Reference<typeof PriceNotes>,
	ctx: Context,
): Promise<Pick<Settings, "fromPi" | "noTiers">> {
	const { models, noTiers: dropped } = await notes.of({ backend }, ctx);
	// One that has some takes them, whatever it did before.
	const noTiers = dropped && Object.values(prices).every(({ tiers }) => tiers.length === 0);
	const at = <T>(all: Readonly<Record<string, T>>, model: string) =>
		Object.hasOwn(all, model) ? all[model] : undefined;
	const fromPi = Object.fromEntries(
		Object.entries(pi).map(([model, price]) => {
			const saved = at(prices, model);
			const stand = standOf(saved, price, at(models, model), { noTiers, tierless: tierless.includes(model) });
			return [model, { price, ...stand, dearer: isDearer(saved, price) }];
		}),
	);
	return { fromPi, noTiers };
}

/**
 * Notes what became of the prices that were `sent` while Pi listed `pi`: the backend fills some empty fields itself, so an
 * own price is known by what it `kept`; and whether it kept the tiers.
 */
export async function noteSaved(
	{
		backend,
		sent,
		pi,
		kept,
	}: {
		readonly backend: string;
		readonly sent: Readonly<Record<string, Price>>;
		readonly pi: Readonly<Record<string, Price>>;
		readonly kept: Readonly<Record<string, Price>>;
	},
	notes: Reference<typeof PriceNotes>,
	ctx: Context,
): Promise<void> {
	const tiered = Object.keys(sent).filter((model) => sent[model]!.tiers.length > 0);
	const noTiers = tiered.length > 0 && tiered.every((model) => (kept[model]?.tiers.length ?? 0) === 0);
	const models = Object.fromEntries(
		Object.entries(pi).flatMap(([model, price]) =>
			Object.hasOwn(sent, model) ? [[model, { saved: kept[model] ?? sent[model]!, pi: price }]] : [],
		),
	);
	await notes.note({ backend, notes: { models, noTiers } }, ctx);
}
