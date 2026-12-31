// A card: what the AI proposes, with the tool, what it does, and each value before and after. A press takes the chosen
// values of a config card into the table's draft, where they are saved like any other change. Nothing is ticked, taken or
// sent by itself, whatever the AI wrote.

import { Button } from "@earendil-works/elanor-react";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { useState } from "react";
import { visible } from "../backend/plain.ts";
import { readValue, typedOf } from "../config/values.ts";
import { useDesk } from "../desk.tsx";
import { isProgramKey } from "../programs.ts";
import desk from "../tiles/desk.module.css";
import { shownValue, useLabel } from "../tiles/param.tsx";
import { clock, useWords } from "../words.ts";
import { ActingCard } from "./acting-card.tsx";
import styles from "./ai.module.css";
import { appliedWords, Outcome, type Said, useTalk } from "./card-parts.tsx";
import type { Card, Taken } from "./model.ts";
import { useOwner } from "./panels.tsx";
import { VALUE as LONGEST } from "./reading.ts";
import { useAi, useAiWords } from "./state.tsx";

/** The tool whose values the table takes itself. */
const CONFIG_TOOL = "tc_config_vorschlag";

export function CardView({ card }: { readonly card: Card }) {
	const a = useAiWords();
	const { tool, title, target, state, expires } = card;
	return (
		<section aria-label={title} className={styles.card} data-ai-card={card.id} data-state={state}>
			<header>
				<h5>{title || tool}</h5>
				<span className={desk.quiet}>
					{state === "waiting" && expires !== "" ? a("cardUntil", clock(expires)) : a("cardState", state)}
				</span>
			</header>
			<p>
				<code>{tool}</code>: {a("cardEffect", tool)}
				{target !== "" && ` ${a("cardTarget", target)}`}
			</p>
			{tool === CONFIG_TOOL ? <ConfigCard card={card} /> : <ActingCard card={card} />}
		</section>
	);
}

function ConfigCard({ card }: { readonly card: Card }) {
	const a = useAiWords();
	const t = useWords();
	const label = useLabel();
	const { byPath, savedOf, draft, doing, machine } = useDesk();
	const { edit } = useAi();
	const { calls, action } = useTalk();
	const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
	const [said, setSaid] = useState<Said>();
	const [confirming, setConfirming] = useState<string>();
	const owner = useOwner();
	const { changes, state, locked } = card;
	// Values of a card that ran out are as good for a draft as any.
	const open = state === "waiting" || state === "expired";
	const allowed = (path: string, json: string) => {
		const param = byPath.get(path);
		return param !== undefined && readValue(param, typedOf(json)).ok;
	};
	// The server decides both again.
	const canTake = (path: string, json: string) =>
		locked === "" && allowed(path, json) && (owner || !isProgramKey(path));
	const canSave = locked === "" && changes.every(({ path, json }) => allowed(path, json) && !isProgramKey(path));
	const chosen = changes.filter(({ path, json }) => !left.has(path) && canTake(path, json));
	const drafted = Object.keys(draft.edits).length > 0;

	const take = async () => {
		const paths = chosen.map(({ path }) => path);
		const result = await action.run((ctx) => calls!.take({ card: card.id, paths }, ctx));
		if (result.kind !== "done") return;
		setSaid(takenWords(a, result.value));
		if (result.value.kind !== "taken" && result.value.kind !== "open") return;
		// The backend tells the AI that the card was dismissed. What became of its values goes along where it is seen.
		const list = chosen.map(({ path, json }) => `${path} = ${visible(typedOf(json))}`).join(", ");
		edit((now) => ({
			...now,
			text: [now.text.trimEnd(), a("takenNote", card.title, list)].filter(Boolean).join("\n\n"),
		}));
	};
	const apply = async (once: string) => {
		const result = await action.run((ctx) => calls!.apply({ card: card.id, once }, ctx));
		if (result.kind !== "done") return;
		setConfirming(undefined);
		setSaid(appliedWords(a, result.value));
	};
	const dismiss = async () => {
		const result = await action.run((ctx) => calls!.dismiss({ card: card.id }, ctx));
		if (result.kind === "done") setSaid(appliedWords(a, result.value));
	};
	const canAct = calls !== undefined && doing !== undefined && machine;
	return (
		<>
			<div className={styles.wide}>
				<table className={styles.values} data-card-changes="">
					<thead>
						<tr>
							<th scope="col">{a("parameter")}</th>
							<th scope="col">{a("saved")}</th>
							<th scope="col">{a("draft")}</th>
							<th scope="col">{a("proposed")}</th>
						</tr>
					</thead>
					<tbody>
						{changes.map(({ path, json, why, long }, at) => {
							const takes = canTake(path, json);
							const program = isProgramKey(path) && !owner;
							return (
								// biome-ignore lint/suspicious/noArrayIndexKey: a card may name a path twice, and never changes
								<tr data-change={path} key={at}>
									<th scope="row">
										<label>
											<input
												checked={takes && !left.has(path)}
												disabled={!open || !takes || !canAct}
												onChange={(event) => {
													const { checked } = event.currentTarget;
													setLeft((now) => {
														const next = new Set(now);
														if (checked) next.delete(path);
														else next.add(path);
														return next;
													});
												}}
												type="checkbox"
											/>{" "}
											{visible(label(path))}
										</label>
										{label(path) !== path && <code>{visible(path)}</code>}
										{why !== "" && <span className={desk.quiet}>{why}</span>}
										{byPath.size > 0 && locked === "" && !takes && (
											<span className={desk.warning}>{a(program ? "programOwner" : "cannotTake")}</span>
										)}
									</th>
									<td>{shownValue(t, savedOf(path))}</td>
									<td>{path in draft.edits ? shownValue(t, draft.edits[path]!.json) : "–"}</td>
									<td>
										{long ? (
											<span className={desk.warning}>{a("tooLongValue", LONGEST)}</span>
										) : (
											<b>{shownValue(t, json)}</b>
										)}
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
			{locked !== "" && (
				<p className={desk.warning} data-card-locked={locked}>
					{a("locked", locked)}
				</p>
			)}
			{open && canAct && confirming === undefined && (
				<div className={desk.actions}>
					<Button
						data-card-take=""
						disabled={chosen.length === 0}
						hierarchy="primary"
						onClick={() => void take()}
						pending={action.pending}
					>
						{a("take", chosen.length)}
					</Button>
					{state === "waiting" && (
						<>
							<Button
								data-card-apply=""
								disabled={drafted || !canSave || action.pending}
								hierarchy="secondary"
								onClick={() => setConfirming(uuidv7())}
							>
								{a("applyCard")}
							</Button>
							<Button
								data-card-dismiss=""
								disabled={action.pending}
								hierarchy="tertiary"
								onClick={() => void dismiss()}
							>
								{a("dismiss")}
							</Button>
						</>
					)}
				</div>
			)}
			{open && canAct && locked === "" && (
				<p className={desk.quiet}>
					{a(state !== "waiting" ? "takeHint" : drafted ? "applyDrafted" : canSave ? "takeHint" : "applyNotAll")}
				</p>
			)}
			{open && canSave && confirming !== undefined && (
				<fieldset className={styles.confirm} data-card-confirm="">
					<legend>{a("applyAsk", changes.length)}</legend>
					<ul className={desk.plain}>
						{changes.map(({ path, json }) => (
							<li key={path}>
								<code>{visible(path)}</code>: {shownValue(t, savedOf(path))} → <b>{shownValue(t, json)}</b>
							</li>
						))}
					</ul>
					<div className={desk.actions}>
						<Button
							data-card-apply-now=""
							hierarchy="primary"
							onClick={() => void apply(confirming)}
							pending={action.pending}
						>
							{a("applyNow")}
						</Button>
						<Button disabled={action.pending} hierarchy="tertiary" onClick={() => setConfirming(undefined)}>
							{a("cancel")}
						</Button>
					</div>
				</fieldset>
			)}
			<Outcome error={action.error} said={said} />
		</>
	);
}

type AiT = ReturnType<typeof useAiWords>;
function takenWords(a: AiT, { kind, code, words }: Taken): Said {
	const good = kind === "taken" || kind === "open";
	if (kind === "notWaiting") return { good, words: a("cardNow", code) };
	return { good, words: `${a("takenAs", kind)} ${a("failed", code, words)}`.trim() };
}
