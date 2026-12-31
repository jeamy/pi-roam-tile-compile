// The prices the backend reckons with. Where Pi lists a model its price is filled in, marked as Pi's; a price an owner
// saved as another one stays. Nothing goes to the backend before Save is pressed, and then all of it at once.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import desk from "../tiles/desk.module.css";
import { useWords } from "../words.ts";
import styles from "./ai.module.css";
import type { Price, Tier } from "./model.ts";
import { PRICES, type PriceOf, samePrice, takenFrom } from "./prices.ts";
import { numberFrom, type PartProps, Section } from "./settings-parts.tsx";
import { useAiWords } from "./state.tsx";

const NO_PRICE: Price = { input: null, output: null, cacheWrite: null, cacheRead: null, tiers: [] };
const at = <T,>(all: Readonly<Record<string, T>>, key: string): T | undefined =>
	Object.hasOwn(all, key) ? all[key] : undefined;
const nameOf = (model: string, from: number, of: PriceOf) => `${of} ${from} ${model}`;

type Row = {
	readonly model: string;
	readonly saved: Price | undefined;
	readonly pi: PartProps["settings"]["fromPi"][string] | undefined;
	/** What its fields hold before anything is typed. */
	readonly base: Price;
	/** What would be saved, undefined while a field holds no price. */
	readonly next: Price | undefined;
};

export function PricesPart({ settings: { prices, fromPi, noTiers, offers }, save }: PartProps) {
	const a = useAiWords();
	const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
	const [chosen, setChosen] = useState<Readonly<Record<string, "pi" | "saved">>>({});
	const shownAt = (model: string, from: number, of: PriceOf, rate: Omit<Price, "tiers">) =>
		at(typed, nameOf(model, from, of)) ?? rate[of]?.toString() ?? "";
	const nextOf = (model: string, base: Price): Price | undefined => {
		const rate = (from: number, before: Omit<Price, "tiers">) => {
			const [input, output, cacheWrite, cacheRead] = PRICES.map((of) =>
				numberFrom(shownAt(model, from, of, before)),
			);
			if (input === undefined || output === undefined || cacheWrite === undefined || cacheRead === undefined) return;
			return { input, output, cacheWrite, cacheRead };
		};
		const own = rate(0, base);
		const tiers: Tier[] = [];
		for (const tier of base.tiers) {
			const now = rate(tier.from, tier);
			if (now === undefined) return undefined;
			// Emptied, it is taken out; half a one the backend wouldn't take.
			if (Object.values(now).every((value) => value === null)) continue;
			if (now.input === null || now.output === null) return undefined;
			tiers.push({ from: tier.from, ...now });
		}
		return own && { ...own, tiers };
	};
	// A price for a model no offer has stays as it is.
	const listed = [...new Set([...offers.flatMap(({ models }) => models), ...Object.keys(prices)])];
	const rows = listed.map((model): Row => {
		const [saved, pi] = [at(prices, model), at(fromPi, model)];
		const isPi = pi !== undefined && (at(chosen, model) ?? (pi.stand === "own" ? "saved" : "pi")) === "pi";
		const base = isPi ? takenFrom(pi.price, saved) : (saved ?? NO_PRICE);
		return { model, saved, pi, base, next: nextOf(model, base) };
	});
	const isNew = ({ saved, next }: Row) => next !== undefined && !samePrice(saved ?? NO_PRICE, next);
	const isPis = ({ pi, saved, next }: Row) =>
		pi !== undefined && next !== undefined && samePrice(next, takenFrom(pi.price, saved));
	const waiting = rows.filter((row) => isNew(row) && isPis(row) && row.pi?.stand !== "tiers").length;
	// A price kept against Pi's is saved once more, to be known as an own one.
	const isOpen = rows.some((row) => isNew(row) || row.pi?.stand === "open" || (row.pi?.changed ?? false));
	const good = rows.every(({ next }) => next !== undefined);
	const choose = (model: string, one: "pi" | "saved") => {
		setChosen((now) => ({ ...now, [model]: one }));
		setTyped((now) => Object.fromEntries(Object.entries(now).filter(([name]) => !name.endsWith(` ${model}`))));
	};
	const type = (name: string, value: string) => setTyped((now) => ({ ...now, [name]: value }));
	return (
		<Section title={a("prices")}>
			<p className={desk.quiet}>{a("pricesHint")}</p>
			{waiting > 0 && (
				<p className={desk.warning} data-ai-prices-waiting={waiting}>
					{a("pricesWaiting", waiting)}
				</p>
			)}
			{noTiers && (
				<p className={desk.warning} data-ai-no-tiers="">
					{a("noTiers")}
				</p>
			)}
			<div className={styles.wide}>
				<table data-ai-prices="">
					<thead>
						<tr>
							<th scope="col">{a("model")}</th>
							{PRICES.map((of) => (
								<th key={of} scope="col">
									{a("priceOf", of)}
								</th>
							))}
						</tr>
					</thead>
					{rows.map((row) => (
						<PriceRows
							isNew={isNew(row)}
							isPis={isPis(row)}
							key={row.model}
							onChoose={choose}
							onType={type}
							row={row}
							shownAt={shownAt}
						/>
					))}
				</table>
			</div>
			<Button
				data-ai-save-prices=""
				disabled={!good || !isOpen}
				hierarchy="secondary"
				onClick={() =>
					void save({
						part: "prices",
						prices: Object.fromEntries(
							rows.flatMap(({ model, next }) => (next === undefined ? [] : [[model, next]])),
						),
						pi: Object.fromEntries(Object.entries(fromPi).map(([model, { price }]) => [model, price])),
					})
				}
			>
				{a("save")}
			</Button>
		</Section>
	);
}

function PriceRows(props: {
	readonly row: Row;
	readonly isPis: boolean;
	readonly isNew: boolean;
	readonly shownAt: (model: string, from: number, of: PriceOf, rate: Omit<Price, "tiers">) => string;
	readonly onType: (name: string, value: string) => void;
	readonly onChoose: (model: string, one: "pi" | "saved") => void;
}) {
	const { row, isPis, isNew, shownAt, onType, onChoose } = props;
	const { model, saved, pi, base } = row;
	const [a, t] = [useAiWords(), useWords()];
	const fields = (from: number, name: string, rate: Omit<Price, "tiers">, before: Omit<Price, "tiers"> | undefined) =>
		PRICES.map((of) => {
			const shown = shownAt(model, from, of, rate);
			const value = numberFrom(shown);
			const was = before?.[of] ?? null;
			const isFilled = isPis && isNew && value !== was;
			return (
				<td key={of}>
					<input
						aria-invalid={value === undefined || undefined}
						aria-label={`${name}, ${a("priceOf", of)}`}
						className={desk.input}
						data-from-pi={isFilled ? "" : undefined}
						inputMode="decimal"
						onChange={(event) => onType(nameOf(model, from, of), event.currentTarget.value)}
						value={shown}
					/>
					{isFilled && saved !== undefined && (
						<small className={desk.quiet}>{was === null ? a("priceWasEmpty") : a("priceWas", was)}</small>
					)}
				</td>
			);
		});
	const stand =
		pi === undefined ? "none" : !isPis ? "own" : !isNew ? "same" : pi.stand === "tiers" ? "tiers" : "filled";
	return (
		<tbody data-ai-price-row={model} data-stand={stand}>
			<tr>
				<th scope="row">
					<code>{model}</code>
					{pi !== undefined && (
						<>
							<small className={stand === "same" ? desk.quiet : desk.warning}>
								{a("priceStand", stand)} {pi.changed && a("priceChanged")}
							</small>
							{stand === "own" && (
								<small className={desk.quiet}>
									{a("priceInPi", pi.price.input ?? 0, pi.price.output ?? 0)}
								</small>
							)}
							{stand === "own" && (
								<Button
									data-ai-take-price=""
									density="compact"
									hierarchy="secondary"
									onClick={() => onChoose(model, "pi")}
								>
									{a("takePrice")}
								</Button>
							)}
							{stand === "filled" && saved !== undefined && (
								<Button
									data-ai-keep-price=""
									density="compact"
									hierarchy="tertiary"
									onClick={() => onChoose(model, "saved")}
								>
									{a("keepPrice")}
								</Button>
							)}
						</>
					)}
				</th>
				{fields(0, model, base, saved)}
			</tr>
			{base.tiers.map((tier) => {
				const name = a("tierFrom", t("number", tier.from, 0));
				const before = saved?.tiers.find(({ from }) => from === tier.from);
				return (
					<tr data-ai-tier={tier.from} key={tier.from}>
						<th scope="row">
							<small>{name}</small>
						</th>
						{fields(tier.from, `${model}, ${name}`, tier, before)}
					</tr>
				);
			})}
		</tbody>
	);
}
