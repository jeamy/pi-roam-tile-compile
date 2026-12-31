// What the editor has to say besides its picture: something new, something of someone else, something that went wrong.
import { Button } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import type { Monitor } from "../contract.ts";
import { useWords, type Words } from "../words.ts";
import styles from "./editor.module.css";
import type { Chosen, Editor, Step } from "./model.ts";
import { commandOf, valuesOf } from "./operations.ts";
import type { Orders } from "./state.tsx";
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

export function troubleWords(e: EditorWords, { trouble, words }: Editor): string {
	if (trouble === "none") return "";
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
	readonly monitor: Monitor | null;
	/** Undefined for a reader. */
	readonly orders: Orders | undefined;
	readonly busy: boolean;
};

export function Notes({ editor, monitor, orders, busy }: Props) {
	const e = useEditorWords();
	const stepWords = useStepWords();
	const { phase, picture: seen, steps, theirs, asides, unknownCopy } = editor;
	const { offer } = editor;
	const news = offer === "same" || offer === "other" ? offer : undefined;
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
			{news !== undefined && (
				<Note kind="new">
					<p>
						<b>{e("newResult")}</b> {news === "same" ? e("newSame") : e("newOf", monitor!.run.name)}
					</p>
					{orders !== undefined && phase !== "conflict" && (
						<div className={styles.choices}>
							{news === "same" && (phase === "open" || (phase === "paused" && steps.length > 0)) ? (
								<Button
									data-restart=""
									disabled={busy}
									hierarchy="secondary"
									onClick={() => void orders.give({ kind: "restart", seen, sure: false })}
								>
									{e(steps.length === 0 ? "fromResult" : "restart")}
								</Button>
							) : (
								news === "other" && (
									<Button
										data-edit-new=""
										disabled={busy}
										hierarchy="secondary"
										onClick={() => void orders.give({ kind: "open", sure: false })}
									>
										{e("editNew")}
									</Button>
								)
							)}
							{news === "other" && steps.length > 0 && (
								<span className={styles.quiet}>
									{e("editNewKeeps")} {phase === "paused" && e("goOnWith", editor.run!.name)}
								</span>
							)}
						</div>
					)}
				</Note>
			)}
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
			{asides.map((aside) => (
				<Note key={aside.id} kind="aside">
					<p>
						<b>{e(aside.foreign ? "asideForeign" : "aside", aside.run, aside.steps.length)}</b>
						<br />
						{list(aside.steps)}
					</p>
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
				</Note>
			))}
		</>
	);
}
