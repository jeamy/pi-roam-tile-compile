// What the editor has to say besides its picture: something new, something of someone else, something that went wrong.
import { Button } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import { useKept } from "../mobile/shape.ts";
import { phaseLabel } from "../phase-names.ts";
import { useWords, type Words } from "../words.ts";
import styles from "./editor.module.css";
import type { Chosen, Editor, Step } from "./model.ts";
import { commandOf, valuesOf } from "./operations.ts";
import { type EditorProps, type Orders, useOrders } from "./state.tsx";
import { type EditorWords, useEditorWords } from "./words.ts";

/** A step with its values, in words. */
export function useStepWords(): (step: Step) => string {
	const [e, t] = [useEditorWords(), useWords()];
	return (step) => {
		const command = commandOf(step);
		const name = command === undefined ? step.type : e("command", command.id);
		if (step.type === "curves") return name;
		const values = Object.entries(valuesOf(step)).flatMap(([key, value]) => {
			// What a command sets by itself, or leaves as it is, needs no words.
			if (command?.fixed !== undefined && key in command.fixed) return [];
			if (value === 0 && command !== undefined && command.fields.length > 1) return [];
			if (typeof value === "boolean") return value ? [e("field", key)] : [];
			if (typeof value === "string") return [e("field", value)];
			return [`${e("field", key)} ${t("number", Number(value), 2)}`];
		});
		return values.length === 0 ? name : `${name}: ${values.join(", ")}`;
	};
}

/** What made the run's picture anew: when, from which phase on, and whether it was asked for at this table. */
export type Rerun = { readonly at: string; readonly phase: string; readonly isHere: boolean };

/** Whether the run has a newer picture than the one edited: its monitor shows it, or the backend told as it wrote. */
export const isNewer = ({ offer, trouble }: Editor): boolean => offer === "same" || trouble === "resultChanged";

/** What happened, in a sentence. */
export function useRerunWords(): (rerun: Rerun | undefined) => string {
	const [e, t] = [useEditorWords(), useWords()];
	return (rerun) => {
		const { at = "", phase = "", isHere = false } = rerun ?? {};
		return e("rerun", at === "" ? "" : hourOf(at), phaseLabel(t("language"), phase), phase, isHere);
	};
}
const hourOf = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function troubleWords(e: EditorWords, { trouble, words }: Editor): string {
	// That there is a newer picture is told once, with what can be done (`NewPicture`).
	if (trouble === "none" || trouble === "resultChanged") return "";
	return trouble === "tooMany" ? e("most", words) : e("trouble", trouble, words);
}

function Note({ kind, children }: { readonly kind: string; readonly children: ReactNode }) {
	return (
		<div className={styles.note} data-note={kind}>
			{children}
		</div>
	);
}

export const memoryWords = (t: Words, bytes: number): string =>
	bytes >= 1e9 ? `${t("number", bytes / 1e9, 1)} GB` : `${t("number", Math.max(1, bytes / 1e6), 0)} MB`;

/** Asks before a session is begun beside a run, or one that takes much memory. */
export function OpenQuestion({ orders, busy }: { readonly orders: Orders; readonly busy: boolean }) {
	const [e, t] = [useEditorWords(), useWords()];
	const { asked, dismiss, give } = orders;
	if (asked === undefined) return null;
	const { bytes, beside, files, choice } = asked.done;
	const { order } = asked;
	if (choice !== null && (order.kind === "open" || order.kind === "takeTheirs")) {
		const all: readonly Chosen["way"][] = ["rebuild", "keep", "fresh"];
		const ways = all.filter((way) => way === "fresh" || (way === "rebuild" ? choice.canRebuild : choice.canKeep));
		return (
			<Note kind="choice">
				<p className={styles.warning} role="alert">
					{e("choice", choice.reason, choice.steps, choice.whole)}
				</p>
				{choice.failedStep > 0 && <p>{e("choiceFailed", choice.failedStep, choice.failedWords)}</p>}
				<div className={styles.choices}>
					{ways.map((way) => (
						<Button
							data-choose={way}
							disabled={busy}
							hierarchy="secondary"
							key={way}
							onClick={() => void give({ ...order, chosen: { way, token: choice.token } })}
						>
							{e("choose", way)}
						</Button>
					))}
					<Button hierarchy="secondary" onClick={dismiss}>
						{e("cancel")}
					</Button>
				</div>
				<p>{e("choiceKept")}</p>
			</Note>
		);
	}
	return (
		<Note kind="ask">
			<p className={styles.warning} role="alert">
				{e("askOpen", memoryWords(t, bytes), beside)}
			</p>
			{files.length > 0 && <p data-other-files="">{e("askFiles", files.join(", "))}</p>}
			<div className={styles.row}>
				<Button data-open-sure="" disabled={busy} hierarchy="primary" onClick={() => void give(asked.order)}>
					{e("openSure")}
				</Button>
				<Button hierarchy="secondary" onClick={dismiss}>
					{e("cancel")}
				</Button>
			</div>
		</Note>
	);
}

/** Says of each session that can't be ended what it holds, and how that is freed. */
export function LeftNotes({ left }: Pick<Editor, "left">) {
	const [e, t] = [useEditorWords(), useWords()];
	return left.map(({ name, bytes, at, why, words }) => (
		<Note key={at} kind="left">
			<p>{e("left", name, memoryWords(t, bytes), why, words)}</p>
		</Note>
	));
}

type Props = {
	readonly editor: Editor;
	/** The computation the new picture is of, as far as it is known. */
	readonly rerun: Rerun | undefined;
	/** Undefined for a reader. */
	readonly orders: Orders | undefined;
	readonly busy: boolean;
};

/** Says that the picture is edited on another device, and goes on with it here. */
export function Elsewhere({ editor: { elsewhere }, arrange }: Pick<EditorProps, "editor" | "arrange">) {
	const e = useEditorWords();
	const orders = useOrders(arrange);
	if (elsewhere === null) return null;
	return (
		<Note kind="elsewhere">
			<p>{e("elsewhere", elsewhere)}</p>
			{orders !== undefined && (
				<div className={styles.row}>
					<Button
						data-take-over=""
						hierarchy="primary"
						onClick={() => void orders.give({ kind: "takeOver" })}
						pending={orders.pending}
					>
						{e("takeOver")}
					</Button>
				</div>
			)}
			{orders !== undefined && orders.said !== "" && <p role="alert">{orders.said}</p>}
		</Note>
	);
}

export function Notes({ editor, rerun, orders, busy }: Props) {
	const e = useEditorWords();
	const stepWords = useStepWords();
	const { phase, picture: seen, steps, theirs, unknownCopy } = editor;
	const { offer } = editor;
	const trouble = troubleWords(e, editor);
	const list = (of: readonly Step[]) => (of.length === 0 ? e("none") : of.map(stepWords).join("; "));
	return (
		<>
			{trouble !== "" && (
				<Note kind="trouble">
					<p className={styles.warning} role="alert">
						{trouble}
					</p>
				</Note>
			)}
			{orders !== undefined && orders.said !== "" && (
				<Note kind="said">
					<p className={styles.warning} role="alert">
						{orders.said}
					</p>
				</Note>
			)}
			{orders !== undefined && <OpenQuestion busy={busy} orders={orders} />}
			<LeftNotes left={editor.left} />
			{phase === "conflict" && theirs !== null && (
				<Note kind="conflict">
					<p>{e("conflictSaid")}</p>
					<dl>
						<dt>{e("theirs")}</dt>
						<dd>{list(theirs)}</dd>
						<dt>{e("mine")}</dt>
						<dd>{list(steps)}</dd>
					</dl>
					{orders !== undefined && (
						<div className={styles.choices}>
							<Button
								data-take="theirs"
								disabled={busy}
								hierarchy="secondary"
								onClick={() => void orders.give({ kind: "takeTheirs", shown: theirs, sure: false })}
							>
								{e("takeTheirs")}
							</Button>
							<span className={styles.quiet}>{e("takeTheirsKeeps")}</span>
							<Button
								data-take="mine"
								disabled={busy}
								hierarchy="secondary"
								onClick={() => void orders.give({ kind: "takeMine", shown: theirs, sure: false })}
							>
								{e("takeMine")}
							</Button>
							<span className={styles.quiet}>{e("takeMineLoses")}</span>
						</div>
					)}
				</Note>
			)}
			{offer === "unclear" && (
				<Note kind="unclear">
					<p>{e("unclearResult")}</p>
				</Note>
			)}
			{isNewer(editor) && <NewPicture busy={busy} editor={editor} orders={orders} rerun={rerun} />}
			{unknownCopy && phase === "open" && (
				<Note kind="copy">
					<p>{e(steps.length === 0 ? "unknownCopy" : "unknownSteps")}</p>
					{orders !== undefined && (
						<Button
							data-from-result=""
							disabled={busy}
							hierarchy="secondary"
							onClick={() => void orders.give({ kind: "reset", seen })}
						>
							{e("fromResult")}
						</Button>
					)}
				</Note>
			)}
		</>
	);
}

/** The run has a newer picture than the one here: what happened, and the three ways to go on. */
function NewPicture({ editor, rerun, orders, busy }: Props) {
	const e = useEditorWords();
	const tell = useRerunWords();
	const { phase, run, source, steps, picture: seen } = editor;
	// Who stays with the picture isn't asked again until another one is there.
	const about = `${run?.dir} ${source} ${rerun?.at ?? ""}`;
	const [stays, stay] = useKept("picture-stays", (one) => (typeof one === "string" ? one : ""));
	if (stays === about) return null;
	const begin = (fresh: boolean) =>
		void orders?.give({ kind: "restart", seen, sure: false, ...(fresh ? { fresh } : {}) });
	return (
		<Note kind="new">
			<p>
				<b>{tell(rerun)}</b> {e("newSame")}
			</p>
			{orders !== undefined && phase !== "conflict" && (phase === "open" || steps.length > 0) && (
				<div className={styles.choices}>
					{steps.length > 0 && (
						<Button data-restart="" disabled={busy} hierarchy="primary" onClick={() => begin(false)}>
							{e("restart", steps.length)}
						</Button>
					)}
					<Button data-restart-fresh="" disabled={busy} hierarchy="secondary" onClick={() => begin(true)}>
						{e("freshStart")}
					</Button>
					<Button data-stay="" hierarchy="tertiary" onClick={() => stay(about)}>
						{e("stay")}
					</Button>
				</div>
			)}
		</Note>
	);
}

/** Steps remembered from before, folded up: each list can be applied here or deleted. */
export function Remembered({ editor, orders, busy }: Omit<Props, "rerun">) {
	const e = useEditorWords();
	const stepWords = useStepWords();
	const { asides, phase, picture: seen } = editor;
	return asides.map((aside) => (
		<details className={styles.remembered} data-aside={aside.id} key={aside.id}>
			<summary>{e(aside.foreign ? "asideForeign" : "aside", aside.run, aside.steps.length)}</summary>
			<ol className={styles.steps}>
				{aside.steps.map((step, n) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a step is its place among the others
					<li key={n}>{stepWords(step)}</li>
				))}
			</ol>
			{orders !== undefined && (
				<div className={styles.row}>
					{phase === "open" && (
						<Button
							data-reuse=""
							disabled={busy}
							hierarchy="secondary"
							onClick={() => void orders.give({ kind: "reuse", seen, id: aside.id })}
						>
							{e("reuse")}
						</Button>
					)}
					<Button
						data-drop=""
						disabled={busy}
						hierarchy="tertiary"
						onClick={() => void orders.give({ kind: "dropAside", id: aside.id })}
					>
						{e("drop")}
					</Button>
				</div>
			)}
		</details>
	));
}
