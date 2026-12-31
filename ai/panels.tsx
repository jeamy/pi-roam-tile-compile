// Beside the conversation: what it is asked with and what that costs, always in sight, and the backend's conversations.
import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { TableId } from "../contract.ts";
import desk from "../tiles/desk.module.css";
import { Labelled } from "../tiles/fields.tsx";
import { dayTime, useWords } from "../words.ts";
import styles from "./ai.module.css";
import { priceOf } from "./costs.ts";
import { type Choice, EFFORTS, type Found, type Price, type Setup, type Usage } from "./model.ts";
import { AiSettings, AiTalk } from "./own.ts";
import { useAi, useAiWords } from "./state.tsx";

const NONE = [] as const;

/** Whether the reader is an owner of the Pi. The server decides it again. */
export function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** What was spent of the month's budget. */
export function Spent({ usage, detailed }: { readonly usage: Usage; readonly detailed: boolean }) {
	const a = useAiWords();
	const t = useWords();
	const { spent, reserved, budget, month, unpriced, models } = usage;
	const share = budget === null || budget === 0 ? null : Math.min(1, spent / budget);
	const line =
		budget === null
			? a("spentNoBudget", a("money", spent), month)
			: a("spent", a("money", spent), a("money", budget), month);
	return (
		<div data-ai-spent="">
			<p className={share !== null && share >= 0.9 ? desk.warning : undefined}>{line}</p>
			{share !== null && (
				<span
					aria-label={a("budget")}
					aria-valuemax={100}
					aria-valuemin={0}
					aria-valuenow={Math.round(share * 100)}
					className={styles.meter}
					data-high={share >= 0.9 ? "" : undefined}
					role="progressbar"
				>
					<b style={{ inlineSize: `${share * 100}%` }} />
				</span>
			)}
			{reserved > 0 && <p className={desk.quiet}>{a("reserved", a("money", reserved))}</p>}
			{unpriced && <p className={desk.warning}>{a("unpriced")}</p>}
			{detailed && models.length > 0 && (
				<details>
					<summary>{a("byModel")}</summary>
					<ul className={desk.plain}>
						{models.map(({ offer, model, rounds, input, output, cost }) => (
							<li key={`${offer} ${model}`}>
								<code>{model}</code> ({offer}): {a("money", cost)},{" "}
								{a("tokens", t("number", input, 0), t("number", output, 0), rounds)}
							</li>
						))}
					</ul>
				</details>
			)}
		</div>
	);
}

export const priceWords = (a: ReturnType<typeof useAiWords>, price: Price | undefined): string =>
	price === undefined || price.input === null || price.output === null
		? a("priceNone")
		: a("price", price.input, price.output);

/** The price of the model asked with, its tiers, and how it stands to the one Pi lists. */
function PriceNote({ setup }: { readonly setup: Setup }) {
	const [a, t] = [useAiWords(), useWords()];
	const { model } = setup.choice;
	const price = priceOf(setup, model);
	const pi = Object.hasOwn(setup.fromPi, model) ? setup.fromPi[model] : undefined;
	const { stand, changed, dearer } = pi ?? { stand: "same", changed: false, dearer: false };
	const hint = changed ? "changed" : stand === "open" ? "open" : dearer ? "dearer" : "";
	return (
		<>
			<p className={desk.quiet} data-ai-price="">
				{model}: {priceWords(a, price)}
				{price?.tiers.map(({ from, input, output }) => (
					<span className={desk.block} key={from}>
						{a("priceTier", t("number", from, 0), input ?? 0, output ?? 0)}
					</span>
				))}
			</p>
			{hint !== "" && (
				<p className={desk.warning} data-ai-price-hint={hint}>
					{a("priceHint", hint)}
				</p>
			)}
		</>
	);
}

/** The model everyone asks with, tile_compile's own page included: the backend knows one choice alone. */
export function ModelChoice({ setup, table }: { readonly setup: Setup; readonly table: TableId }) {
	const a = useAiWords();
	const owner = useOwner();
	const hold = useHeld(AiSettings, owner ? { table } : undefined, NONE);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [said, setSaid] = useState("");
	const { offers, choice } = setup;
	const offer = offers.find(({ id }) => id === choice.offer);
	const models = offer?.models ?? [];
	const listed = choice.model === "" || models.includes(choice.model) ? models : [choice.model, ...models];
	const choose = async (next: Choice) => {
		setSaid("");
		const result = await action.run(async (ctx) => {
			// Read for its stamp: whoever chose something else meanwhile isn't written over.
			const now = await held!.plain.read(ctx);
			const { backend, stamp, choice: chosen } = now;
			const { offer, model, effort } = chosen;
			if (backend !== setup.backend) return { kind: "moved" as const, words: "" };
			if (offer !== choice.offer || model !== choice.model || effort !== choice.effort) {
				return { kind: "moved" as const, words: "" };
			}
			return held!.plain.change({ seen: { backend, stamp }, change: { part: "choice", choice: next } }, ctx);
		});
		if (result.kind === "done" && result.value.kind !== "saved") {
			setSaid(`${a("changed", result.value.kind)} ${result.value.words}`);
		}
	};
	const disabled = held === undefined || action.pending;
	return (
		<div data-ai-choice="">
			<Labelled label={a("offer")}>
				{(id) => (
					<select
						className={desk.input}
						data-ai-offer=""
						disabled={disabled}
						id={id}
						onChange={(event) => {
							const next = offers.find(({ id }) => id === event.currentTarget.value);
							if (next !== undefined) void choose({ ...choice, offer: next.id, model: next.models[0] ?? "" });
						}}
						value={choice.offer}
					>
						{offers.map(({ id, name, key, needsKey }) => (
							<option key={id} value={id}>
								{name}
								{needsKey && key === "missing" ? ` (${a("keyState", "missing")})` : ""}
							</option>
						))}
					</select>
				)}
			</Labelled>
			<Labelled label={a("model")}>
				{(id) => (
					<select
						className={desk.input}
						data-ai-model=""
						disabled={disabled}
						id={id}
						onChange={(event) => void choose({ ...choice, model: event.currentTarget.value })}
						value={choice.model}
					>
						{listed.length === 0 && <option value="">{a("noModel")}</option>}
						{listed.map((model) => (
							<option key={model} value={model}>
								{model} ({priceWords(a, priceOf(setup, model))})
							</option>
						))}
					</select>
				)}
			</Labelled>
			{choice.model !== "" && <PriceNote setup={setup} />}
			<Labelled label={a("effortLabel")}>
				{(id) => (
					<select
						className={desk.input}
						data-ai-effort=""
						disabled={disabled}
						id={id}
						onChange={(event) => {
							const effort = EFFORTS.find((one) => one === event.currentTarget.value) ?? "";
							void choose({ ...choice, effort });
						}}
						value={choice.effort}
					>
						{EFFORTS.map((effort) => (
							<option key={effort} value={effort}>
								{a("effort", effort)}
							</option>
						))}
					</select>
				)}
			</Labelled>
			<p className={desk.quiet}>{a(owner ? "choiceGlobal" : "choiceOwner")}</p>
			{said !== "" && <output className={desk.warning}>{said}</output>}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** The backend's conversations: searched, opened for everyone at the table, and deleted after a second press. */
export function Talks({ onOpened }: { readonly onOpened: () => void }) {
	const a = useAiWords();
	const { where } = useAi();
	const hold = useHeld(AiTalk, where, ["brief"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const plain = held?.plain;
	const finding = useAction(held);
	const acting = useAction(held);
	const [query, setQuery] = useState("");
	const [found, setFound] = useState<Found>();
	const [asked, setAsked] = useState("");
	const [again, setAgain] = useState(0);
	const { overlap } = finding;
	const current = held?.data.brief.conversation ?? "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again once one was deleted
	useEffect(() => {
		if (plain === undefined) return;
		let over = false;
		const wait = setTimeout(() => {
			void overlap((ctx) => plain.find({ query, from: "" }, ctx)).then((result) => {
				if (!over && result.kind === "done") setFound(result.value);
			});
		}, 250);
		return () => {
			over = true;
			clearTimeout(wait);
		};
	}, [plain, query, overlap, again]);
	if (plain === undefined) return <p>{a("reading")}</p>;
	const more = async () => {
		const result = await finding.overlap((ctx) => plain.find({ query, from: found!.next }, ctx));
		if (result.kind !== "done") return;
		const { items, next } = result.value;
		setFound((now) => ({ items: [...(now?.items ?? []), ...items], next }));
	};
	const open = async (conversation: string) => {
		const result = await acting.run((ctx) => plain.open({ conversation }, ctx));
		if (result.kind === "done") onOpened();
	};
	const remove = async (conversation: string) => {
		const result = await acting.run((ctx) => plain.remove({ conversation }, ctx));
		setAsked("");
		if (result.kind === "done") setAgain((n) => n + 1);
	};
	return (
		<section className={desk.pane} data-ai-talks="">
			<div className={desk.actions}>
				<input
					aria-label={a("talksSearch")}
					className={desk.input}
					data-ai-search=""
					maxLength={200}
					onChange={(event) => setQuery(event.currentTarget.value)}
					placeholder={a("talksSearch")}
					type="search"
					value={query}
				/>
			</div>
			<p className={desk.quiet}>{a("talksHint")}</p>
			<ErrorLine text={finding.error ?? acting.error} />
			{found === undefined && finding.error === undefined && <output>{a("reading")}</output>}
			{found?.items.length === 0 && <p className={desk.quiet}>{a("talksNone")}</p>}
			<ul className={styles.rows}>
				{found?.items.map(({ id, title, at }) => (
					<li data-ai-row={id} data-current={id === current ? "" : undefined} key={id}>
						<button
							aria-current={id === current ? "true" : undefined}
							className={desk.link}
							disabled={acting.pending}
							onClick={() => void open(id)}
							type="button"
						>
							{title || a("untitled")}
						</button>
						<span className={desk.quiet}>{dayTime(at)}</span>
						{asked === id ? (
							<span className={desk.actions}>
								<Button
									data-ai-remove-now=""
									density="compact"
									hierarchy="primary"
									onClick={() => void remove(id)}
									pending={acting.pending}
								>
									{a("removeNow")}
								</Button>
								<Button density="compact" hierarchy="tertiary" onClick={() => setAsked("")}>
									{a("cancel")}
								</Button>
							</span>
						) : (
							<Button
								aria-label={a("removeTalk", title || a("untitled"))}
								data-ai-remove=""
								density="compact"
								hierarchy="tertiary"
								onClick={() => setAsked(id)}
							>
								{a("remove")}
							</Button>
						)}
					</li>
				))}
			</ul>
			{found !== undefined && found.next !== "" && (
				<Button density="compact" hierarchy="secondary" onClick={() => void more()}>
					{a("more")}
				</Button>
			)}
		</section>
	);
}
