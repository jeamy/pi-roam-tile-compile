// The AI's settings in the backend, for an owner of the Pi: each part is saved by itself, and not over what someone
// else saved meanwhile. A key is held by its field alone while it is typed; once sent the field is empty, and only
// whether there is one is ever shown.
import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { isLocal } from "../backend/address.ts";
import { visible } from "../backend/plain.ts";
import type { TableId } from "../contract.ts";
import desk from "../tiles/desk.module.css";
import { Labelled } from "../tiles/fields.tsx";
import styles from "./ai.module.css";
import type { Change, Changed, Limits, Mode, Models, Offer, Price, Seen, Settings } from "./model.ts";
import { AiSettings } from "./own.ts";
import { useOwner } from "./panels.tsx";
import { useAi, useAiWords } from "./state.tsx";

const NONE = [] as const;
const MODES = ["off", "read", "write"] as const;

export function SettingsPart({ table }: { readonly table: TableId }) {
	const a = useAiWords();
	const { backend } = useAi();
	const owner = useOwner();
	const hold = useHeld(AiSettings, owner ? { table } : undefined, NONE);
	if (!owner) return <p data-ai-owner="">{a("onlyOwner")}</p>;
	if (hold.kind === "failed") return <p role="alert">{hold.error}</p>;
	if (hold.kind !== "ready") return <p>{a(hold.kind === "loading" ? "reading" : "onlyOwner")}</p>;
	// Another backend: read anew, and what was typed for the first one is gone.
	return <Parts held={hold.held} key={backend} />;
}

/** What each press names: the settings as they stand on the page. */
const seenOf = ({ backend, stamp }: Settings): Seen => ({ backend, stamp });

type HeldSettings = Extract<ReturnType<typeof useHeld<typeof AiSettings>>, { kind: "ready" }>["held"];
type Save = (change: Change) => Promise<boolean>;

function Parts({ held }: { readonly held: HeldSettings }) {
	const a = useAiWords();
	const reading = useAction(held);
	const saving = useAction(held);
	const [settings, setSettings] = useState<Settings>();
	const [said, setSaid] = useState<Changed>();
	const { overlap } = reading;
	const { plain } = held;
	const read = async () => {
		const result = await overlap((ctx) => plain.read(ctx));
		if (result.kind === "done") setSettings(result.value);
	};
	useEffect(() => {
		let over = false;
		void overlap((ctx) => plain.read(ctx)).then((result) => {
			if (!over && result.kind === "done") setSettings(result.value);
		});
		return () => {
			over = true;
		};
	}, [plain, overlap]);
	if (settings === undefined) {
		return reading.error === undefined ? <output>{a("reading")}</output> : <ErrorLine text={reading.error} />;
	}
	const save: Save = async (change) => {
		setSaid(undefined);
		const result = await saving.run((ctx) => plain.change({ seen: seenOf(settings), change }, ctx));
		if (result.kind !== "done") return false;
		setSaid(result.value);
		// Also after a refusal: what is shown is what is saved.
		if (result.value.kind !== "refused") await read();
		return result.value.kind === "saved";
	};
	const { stamp } = settings;
	const models = [...new Set(settings.offers.flatMap(({ models }) => models))];
	return (
		<div className={styles.settings} data-ai-settings="">
			<p className={desk.quiet} data-ai-backend="">
				{a("settingsHint", settings.backend)}
			</p>
			{said !== undefined && (
				<output className={said.kind === "saved" ? desk.good : desk.warning} data-ai-changed={said.kind}>
					{a("changed", said.kind)} {said.words}
				</output>
			)}
			<ErrorLine text={saving.error ?? reading.error} />
			<ModePart save={save} settings={settings} />
			<Offers held={held} key={`offers ${stamp}`} onKey={read} save={save} settings={settings} />
			<BudgetPart key={`budget ${stamp}`} save={save} settings={settings} />
			<PricesPart key={`prices ${stamp}`} models={models} save={save} settings={settings} />
			<LimitsPart key={`limits ${stamp}`} save={save} settings={settings} />
		</div>
	);
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className={desk.pane}>
			<h3>{title}</h3>
			{children}
		</section>
	);
}

type PartProps = { readonly settings: Settings; readonly save: Save };

function ModePart({ settings: { mode, effective, ceiling }, save }: PartProps) {
	const a = useAiWords();
	const allowed = (one: Mode) => MODES.indexOf(one) <= MODES.indexOf(ceiling);
	return (
		<Section title={a("modeTitle")}>
			<fieldset className={styles.modes}>
				<legend className={desk.hidden}>{a("modeTitle")}</legend>
				{MODES.map((one) => (
					<label key={one}>
						<input
							checked={mode === one}
							disabled={!allowed(one)}
							name="ai-mode"
							onChange={() => void save({ part: "mode", mode: one })}
							type="radio"
							value={one}
						/>
						<span>
							<b>{a("mode", one)}</b> {a("modeMeans", one)}
						</span>
					</label>
				))}
			</fieldset>
			{effective !== mode && <p className={desk.warning}>{a("modeCapped", a("mode", effective))}</p>}
		</Section>
	);
}

/** A number typed with a point or a comma, null for nothing, undefined for no number. */
function numberFrom(typed: string): number | null | undefined {
	const text = typed.trim().replace(",", ".");
	if (text === "") return null;
	return /^\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
}

function BudgetPart({ settings: { budget }, save }: PartProps) {
	const a = useAiWords();
	const [typed, setTyped] = useState(budget === null ? "" : String(budget));
	const value = numberFrom(typed);
	return (
		<Section title={a("budget")}>
			<Labelled hint={a("budgetHint")} label={a("budgetLabel")}>
				{(id, hint) => (
					<input
						aria-describedby={hint}
						aria-invalid={value === undefined || undefined}
						className={desk.input}
						data-ai-budget=""
						id={id}
						inputMode="decimal"
						onChange={(event) => setTyped(event.currentTarget.value)}
						value={typed}
					/>
				)}
			</Labelled>
			<Button
				data-ai-save-budget=""
				disabled={value === undefined || value === budget}
				hierarchy="secondary"
				onClick={() => value !== undefined && void save({ part: "budget", budget: value })}
			>
				{a("save")}
			</Button>
		</Section>
	);
}

const LIMITS = [
	{ of: "rounds", low: 1, high: 40 },
	{ of: "outputTokens", low: 1024, high: 64_000 },
	{ of: "seconds", low: 30, high: 1800 },
] as const;

function LimitsPart({ settings: { limits }, save }: PartProps) {
	const a = useAiWords();
	const [typed, setTyped] = useState<Readonly<Record<keyof Limits, string>>>({
		rounds: String(limits.rounds),
		outputTokens: String(limits.outputTokens),
		seconds: String(limits.seconds),
	});
	const values = LIMITS.map(({ of, low, high }) => {
		const value = Number(typed[of]);
		return /^\d+$/.test(typed[of].trim()) && value >= low && value <= high ? value : undefined;
	});
	const good = values.every((value) => value !== undefined);
	return (
		<Section title={a("limits")}>
			{LIMITS.map(({ of, low, high }, at) => (
				<Labelled hint={a("range", low, high)} key={of} label={a("limit", of)}>
					{(id, hint) => (
						<input
							aria-describedby={hint}
							aria-invalid={values[at] === undefined || undefined}
							className={desk.input}
							data-ai-limit={of}
							id={id}
							inputMode="numeric"
							onChange={(event) => {
								const { value } = event.currentTarget;
								setTyped((now) => ({ ...now, [of]: value }));
							}}
							value={typed[of]}
						/>
					)}
				</Labelled>
			))}
			<p className={desk.quiet}>{a("limitsHint")}</p>
			<Button
				data-ai-save-limits=""
				disabled={!good}
				hierarchy="secondary"
				onClick={() => {
					const [rounds, outputTokens, seconds] = values;
					if (rounds === undefined || outputTokens === undefined || seconds === undefined) return;
					void save({ part: "limits", limits: { rounds, outputTokens, seconds } });
				}}
			>
				{a("save")}
			</Button>
		</Section>
	);
}

const PRICES = ["input", "output", "cacheWrite", "cacheRead"] as const satisfies readonly (keyof Price)[];

function PricesPart({ settings: { prices }, models, save }: PartProps & { readonly models: readonly string[] }) {
	const a = useAiWords();
	// A price for a model no offer has stays as it is.
	const listed = [...new Set([...models, ...Object.keys(prices)])];
	const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
	const shownAt = (model: string, of: keyof Price) =>
		typed[`${of} ${model}`] ?? (Object.hasOwn(prices, model) ? prices[model]?.[of]?.toString() : undefined) ?? "";
	const next = Object.fromEntries(
		listed.map((model) => [model, Object.fromEntries(PRICES.map((of) => [of, numberFrom(shownAt(model, of))]))]),
	);
	const good = Object.values(next).every((price) => Object.values(price).every((value) => value !== undefined));
	return (
		<Section title={a("prices")}>
			<p className={desk.quiet}>{a("pricesHint")}</p>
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
					<tbody>
						{listed.map((model) => (
							<tr key={model}>
								<th scope="row">{model}</th>
								{PRICES.map((of) => (
									<td key={of}>
										<input
											aria-invalid={numberFrom(shownAt(model, of)) === undefined || undefined}
											aria-label={`${model}, ${a("priceOf", of)}`}
											className={desk.input}
											inputMode="decimal"
											onChange={(event) => {
												const { value } = event.currentTarget;
												setTyped((now) => ({ ...now, [`${of} ${model}`]: value }));
											}}
											value={shownAt(model, of)}
										/>
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<Button
				data-ai-save-prices=""
				disabled={!good || Object.keys(typed).length === 0}
				hierarchy="secondary"
				// Cast: `good` says that every value is a number or null.
				onClick={() => void save({ part: "prices", prices: next as Record<string, Price> })}
			>
				{a("save")}
			</Button>
		</Section>
	);
}

const NEW_OFFER = {
	anthropic: { address: "https://api.anthropic.com", needsKey: true, images: true },
	openai: { address: "http://127.0.0.1:11434/v1", needsKey: false, images: false },
} as const;

function Offers(props: PartProps & { readonly held: HeldSettings; readonly onKey: () => Promise<void> }) {
	const { settings, save, held, onKey } = props;
	const a = useAiWords();
	const { offers } = settings;
	const [added, setAdded] = useState<Offer>();
	const add = (api: Offer["api"]) => {
		let id: string = api;
		for (let n = 2; offers.some((offer) => offer.id === id); n += 1) id = `${api}_${n}`;
		const name = api === "anthropic" ? "Anthropic" : a("openaiName");
		setAdded({ id, name, api, models: [], effortField: "", eagerInput: true, ...NEW_OFFER[api] });
	};
	const put = (offer: Offer) => {
		const others = offers.some(({ id }) => id === offer.id)
			? offers.map((one) => (one.id === offer.id ? offer : one))
			: [...offers, offer];
		return save({ part: "offers", offers: others });
	};
	return (
		<Section title={a("offers")}>
			{offers.map((offer) => (
				<OfferForm
					held={held}
					key={offer.id}
					offer={offer}
					onKey={onKey}
					onPut={put}
					onRemove={() => save({ part: "offers", offers: offers.filter(({ id }) => id !== offer.id) })}
					saved={settings.keys[offer.id]}
					seen={seenOf(settings)}
				/>
			))}
			{added !== undefined && (
				<OfferForm
					held={held}
					offer={added}
					onKey={onKey}
					onPut={put}
					onRemove={async () => {
						setAdded(undefined);
						return true;
					}}
					saved={undefined}
					seen={seenOf(settings)}
				/>
			)}
			{added === undefined && (
				<div className={desk.actions}>
					<Button data-ai-add="anthropic" hierarchy="secondary" onClick={() => add("anthropic")}>
						{a("addOffer", "Anthropic")}
					</Button>
					<Button data-ai-add="openai" hierarchy="secondary" onClick={() => add("openai")}>
						{a("addOffer", a("openaiName"))}
					</Button>
				</div>
			)}
		</Section>
	);
}

function OfferForm(props: {
	readonly seen: Seen;
	readonly offer: Offer;
	/** Its key as the backend has it, undefined while the offer isn't saved. */
	readonly saved: Settings["keys"][string] | undefined;
	readonly held: HeldSettings;
	readonly onPut: (offer: Offer) => Promise<boolean>;
	readonly onRemove: () => Promise<boolean>;
	readonly onKey: () => Promise<void>;
}) {
	const { offer, saved, seen, held, onPut, onRemove, onKey } = props;
	const a = useAiWords();
	const [now, setNow] = useState(offer);
	const [models, setModels] = useState(offer.models.join("\n"));
	const [removing, setRemoving] = useState(false);
	const set = (fields: Partial<Offer>) => setNow((one) => ({ ...one, ...fields }));
	const listed = [...new Set(models.split("\n").map((line) => line.trim()))].filter(Boolean);
	const next = { ...now, models: listed };
	const changed = saved === undefined || JSON.stringify(next) !== JSON.stringify(offer);
	const check = (of: "needsKey" | "images" | "eagerInput") => (
		<label className={desk.switchLine}>
			<input checked={now[of]} onChange={(event) => set({ [of]: event.currentTarget.checked })} type="checkbox" />
			{a("offerFlag", of)}
		</label>
	);
	return (
		<fieldset className={styles.offer} data-ai-offer-form={offer.id}>
			<legend>
				{offer.name} <code>{offer.id}</code>
			</legend>
			<Labelled label={a("offerName")}>
				{(id) => (
					<input
						className={desk.input}
						id={id}
						maxLength={80}
						onChange={(event) => set({ name: event.currentTarget.value })}
						value={now.name}
					/>
				)}
			</Labelled>
			<Labelled hint={a("addressHint", offer.api)} label={a("offerAddress")}>
				{(id, hint) => (
					<input
						aria-describedby={hint}
						className={desk.input}
						data-ai-address=""
						id={id}
						inputMode="url"
						maxLength={500}
						onChange={(event) => set({ address: event.currentTarget.value.trim() })}
						value={now.address}
					/>
				)}
			</Labelled>
			<Labelled hint={a("modelsHint")} label={a("models")}>
				{(id, hint) => (
					<textarea
						aria-describedby={hint}
						className={desk.input}
						data-ai-models=""
						id={id}
						onChange={(event) => setModels(event.currentTarget.value)}
						rows={Math.min(8, listed.length + 2)}
						value={models}
					/>
				)}
			</Labelled>
			{saved !== undefined && (
				<ProviderModels
					held={held}
					listed={listed}
					offer={offer.id}
					onAdd={(model) => setModels([...listed, model].join("\n"))}
					seen={seen}
				/>
			)}
			{offer.api === "openai" ? (
				<>
					{check("needsKey")}
					{check("images")}
					<Labelled hint={a("effortFieldHint")} label={a("effortField")}>
						{(id, hint) => (
							<input
								aria-describedby={hint}
								className={desk.input}
								id={id}
								maxLength={40}
								onChange={(event) => set({ effortField: event.currentTarget.value.trim() })}
								value={now.effortField}
							/>
						)}
					</Labelled>
				</>
			) : (
				check("eagerInput")
			)}
			<div className={desk.actions}>
				<Button data-ai-save-offer="" disabled={!changed} hierarchy="primary" onClick={() => void onPut(next)}>
					{a("save")}
				</Button>
				{removing ? (
					<>
						<Button data-ai-remove-offer-now="" hierarchy="secondary" onClick={() => void onRemove()}>
							{a("removeNow")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => setRemoving(false)}>
							{a("cancel")}
						</Button>
					</>
				) : (
					<Button hierarchy="tertiary" onClick={() => setRemoving(true)}>
						{a("removeOffer")}
					</Button>
				)}
			</div>
			{saved === undefined ? (
				<p className={desk.quiet}>{a("saveFirst")}</p>
			) : (
				<>
					<KeyField
						address={offer.address}
						changed={next.address !== offer.address}
						held={held}
						offer={offer.id}
						onKey={onKey}
						saved={saved}
						seen={seen}
					/>
					<Probe held={held} models={offer.models} offer={offer.id} seen={seen} />
				</>
			)}
		</fieldset>
	);
}

function KeyField(props: {
	readonly offer: string;
	readonly seen: Seen;
	/** The provider's address as saved: the backend binds the key to it. */
	readonly address: string;
	readonly saved: Settings["keys"][string];
	/** The address isn't the saved one: a key would be bound to that. */
	readonly changed: boolean;
	readonly held: HeldSettings;
	readonly onKey: () => Promise<void>;
}) {
	const { offer, seen, address, saved, changed, held, onKey } = props;
	const a = useAiWords();
	const action = useAction(held);
	const [key, setKey] = useState("");
	// The server refuses it as well; here it isn't even typed.
	const far = !isLocal(seen.backend);
	const [said, setSaid] = useState<Changed>();
	const done = async (result: Awaited<ReturnType<typeof action.run<Changed>>>) => {
		if (result.kind !== "done") return;
		setSaid(result.value);
		await onKey();
	};
	const set = () => {
		const typed = key;
		// Gone from the page as it is sent, whatever comes of it.
		setKey("");
		void action.run((ctx) => held.plain.setKey({ seen, offer, key: typed }, ctx)).then(done);
	};
	return (
		<div data-ai-key={saved.state}>
			<Labelled
				hint={far ? a("keyFar") : a("keyHint", visible(seen.backend), visible(address))}
				label={`${a("key")}: ${a("keyState", saved.state, saved.variable)}`}
			>
				{(id, hint) => (
					<input
						aria-describedby={hint}
						autoComplete="off"
						className={desk.input}
						data-ai-key-field=""
						disabled={far}
						id={id}
						onChange={(event) => setKey(event.currentTarget.value)}
						type="password"
						value={key}
					/>
				)}
			</Labelled>
			{changed && <p className={desk.warning}>{a("keyAddress")}</p>}
			<div className={desk.actions}>
				<Button
					data-ai-set-key=""
					disabled={key.trim() === "" || changed || far}
					hierarchy="secondary"
					onClick={set}
					pending={action.pending}
				>
					{a("setKey")}
				</Button>
				{saved.state === "stored" && (
					<Button
						data-ai-remove-key=""
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() => void action.run((ctx) => held.plain.removeKey({ seen, offer }, ctx)).then(done)}
					>
						{a("removeKey")}
					</Button>
				)}
			</div>
			{said !== undefined && (
				<output className={said.kind === "saved" ? desk.good : desk.warning}>
					{a("changed", said.kind)} {said.words}
				</output>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** The models the provider names, asked for by a press: it costs nothing. */
function ProviderModels(props: {
	readonly seen: Seen;
	readonly offer: string;
	readonly listed: readonly string[];
	readonly held: HeldSettings;
	readonly onAdd: (model: string) => void;
}) {
	const { seen, offer, listed, held, onAdd } = props;
	const a = useAiWords();
	const action = useAction(held);
	const [found, setFound] = useState<Models>();
	const load = async () => {
		const result = await action.run((ctx) => held.plain.models({ seen, offer }, ctx));
		if (result.kind === "done") setFound(result.value);
	};
	return (
		<div className={desk.actions}>
			<Button
				data-ai-load-models=""
				density="compact"
				hierarchy="secondary"
				onClick={() => void load()}
				pending={action.pending}
			>
				{a("loadModels")}
			</Button>
			{found?.ok && (
				<select
					aria-label={a("addModel")}
					className={desk.input}
					data-ai-add-model=""
					onChange={(event) => event.currentTarget.value !== "" && onAdd(event.currentTarget.value)}
					value=""
				>
					<option value="">{a("addModel")}</option>
					{found.models
						.filter(({ id }) => !listed.includes(id))
						.map(({ id, name }) => (
							<option key={id} value={id}>
								{name === "" || name === id ? id : `${id} (${name})`}
							</option>
						))}
				</select>
			)}
			{found?.ok === false && <output className={desk.warning}>{a("failed", found.code, found.words)}</output>}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** Tries the connection with a question of its own: it costs a few tokens, so it is asked for twice. */
function Probe(props: {
	readonly seen: Seen;
	readonly offer: string;
	readonly models: readonly string[];
	readonly held: HeldSettings;
}) {
	const { seen, offer, models, held } = props;
	const a = useAiWords();
	const action = useAction(held);
	const [asked, setAsked] = useState(false);
	const [model, setModel] = useState(models[0] ?? "");
	const [said, setSaid] = useState<{ readonly good: boolean; readonly words: string }>();
	const probe = async () => {
		const result = await action.run((ctx) => held.plain.probe({ seen, offer, model, confirmed: true }, ctx));
		setAsked(false);
		if (result.kind !== "done") return;
		const { ok, code, words, ms } = result.value;
		setSaid({ good: ok, words: ok ? a("probeOk", ms) : a("failed", code, words) });
	};
	return (
		<div data-ai-probe="">
			{asked ? (
				<fieldset className={styles.confirm}>
					<legend>{a("probeAsk")}</legend>
					<select
						aria-label={a("model")}
						className={desk.input}
						onChange={(event) => setModel(event.currentTarget.value)}
						value={model}
					>
						{models.map((one) => (
							<option key={one} value={one}>
								{one}
							</option>
						))}
					</select>
					<div className={desk.actions}>
						<Button
							data-ai-probe-now=""
							disabled={model === ""}
							hierarchy="primary"
							onClick={() => void probe()}
							pending={action.pending}
						>
							{a("probeNow")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => setAsked(false)}>
							{a("cancel")}
						</Button>
					</div>
				</fieldset>
			) : (
				<Button data-ai-probe-open="" density="compact" hierarchy="secondary" onClick={() => setAsked(true)}>
					{a("probe")}
				</Button>
			)}
			{said !== undefined && <output className={said.good ? desk.good : desk.warning}>{said.words}</output>}
			<ErrorLine text={action.error} />
		</div>
	);
}
