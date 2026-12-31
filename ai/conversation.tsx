// The conversation the table shows: questions, answers with the tools they called, cards, and what each cost. The answer
// under way stands below what is stored, until the backend has it.

import { Button } from "@earendil-works/elanor-react";
import { partyKey } from "@earendil-works/pi-roam/v1";
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { memo, type ReactNode, useLayoutEffect, useRef } from "react";
import desk from "../tiles/desk.module.css";
import { dayTime, useWords } from "../words.ts";
import styles from "./ai.module.css";
import { CardView } from "./card.tsx";
import { Guard } from "./guard.tsx";
import type { Answer, Card, Cost, Entry, Part, Talk } from "./model.ts";
import { useAi, useAiWords } from "./state.tsx";
import { AiText } from "./text.tsx";

export function Conversation({ talk, answer }: { readonly talk: Talk; readonly answer: Answer | null }) {
	const a = useAiWords();
	const { state, entries, cards, cut } = talk;
	const shown = answer !== null && !answer.stored ? answer : null;
	const end = useRef<HTMLDivElement>(null);
	const count = entries.length;
	const asked = shown?.once;
	// To the newest question as it comes; while its answer grows, the reader stays where they are.
	// biome-ignore lint/correctness/useExhaustiveDependencies: as the conversation gets longer
	useLayoutEffect(() => {
		end.current?.scrollIntoView?.({ block: "nearest" });
	}, [count, asked]);
	const broken = (
		<p className={desk.warning} data-ai-broken="">
			{a("entryBroken")}
		</p>
	);
	if (state === "reading") return <output>{a("talkReading")}</output>;
	if (state === "failed" || state === "gone")
		return <p className={desk.warning}>{a(state === "gone" ? "talkGone" : "talkFailed")}</p>;
	return (
		<div className={styles.talk} data-ai-talk={talk.id}>
			{entries.length === 0 && shown === null && <p className={desk.quiet}>{a("talkEmpty")}</p>}
			{cut && <p className={desk.quiet}>{a("talkCut")}</p>}
			{entries.map((entry) => (
				<Guard instead={broken} key={entry.id} of={entry}>
					<EntryView cards={cards} entry={entry} />
				</Guard>
			))}
			{answer !== null && (
				<Guard instead={broken} of={answer}>
					<AnswerView answer={answer} cards={cards} />
				</Guard>
			)}
			<div ref={end} />
		</div>
	);
}

const EntryView = memo(function EntryView({
	entry,
	cards,
}: {
	readonly entry: Entry;
	readonly cards: readonly Card[];
}) {
	const a = useAiWords();
	const { by, at, parts, subject, resolved, notes, cost, broken, model } = entry;
	return (
		<article className={styles.entry} data-ai-entry={by}>
			<header>
				<b>{a("speaker", by)}</b>
				<span className={desk.quiet}>
					{[at === "" ? "" : dayTime(at), by === "model" ? model : ""].filter(Boolean).join(", ")}
				</span>
			</header>
			{subject !== "" && <SubjectLine form={subject} resolved={resolved} />}
			{by === "person" ? <Typed parts={parts} /> : <Parts cards={cards} parts={parts} />}
			{notes.length > 0 && (
				<details className={desk.quiet}>
					<summary>{a("notes", notes.length)}</summary>
					{notes.map((note) => (
						<p key={note}>{note}</p>
					))}
				</details>
			)}
			{broken && <p className={desk.warning}>{a("broken")}</p>}
			{cost !== null && <CostLine cost={cost} />}
		</article>
	);
});

/** What went along with a question besides its words. */
export function SubjectLine({ form, resolved }: { readonly form: string; readonly resolved: string }) {
	const a = useAiWords();
	const line = a("subject", form);
	if (resolved === "") return <p className={desk.quiet}>{line}</p>;
	return (
		<details className={styles.subject}>
			<summary>{line}</summary>
			<pre data-selectable="">{resolved}</pre>
		</details>
	);
}

/** A person's words as they were typed: no Markdown is read into them. */
const Typed = ({ parts }: { readonly parts: readonly Part[] }) =>
	parts.map((part, at) =>
		part.kind === "text" ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: a question's parts have no other name
			<p className={styles.typed} data-selectable="" key={at}>
				{part.text}
			</p>
		) : null,
	);

function Parts({ parts, cards }: { readonly parts: readonly Part[]; readonly cards: readonly Card[] }) {
	const a = useAiWords();
	return parts.map((part, at): ReactNode => {
		if (part.kind === "text") {
			// biome-ignore lint/suspicious/noArrayIndexKey: parts are only ever added
			return <AiText key={at} text={part.text} />;
		}
		if (part.kind === "card") {
			const card = cards.find(({ id }) => id === part.card);
			if (card === undefined) return null;
			const instead = (
				<p className={desk.warning} data-ai-broken="">
					{a("entryBroken")}
				</p>
			);
			return (
				<Guard instead={instead} key={part.card} of={card}>
					<CardView card={card} />
				</Guard>
			);
		}
		const { tool, code, input, words } = part;
		return (
			// biome-ignore lint/suspicious/noArrayIndexKey: as above
			<details className={styles.tool} data-ai-tool={tool} data-code={code} key={at}>
				<summary>
					<code>{tool}</code>{" "}
					<span className={code === "" || code === "OK" ? desk.quiet : desk.warning}>
						{code === "" ? a("toolCalled") : code === "OK" ? a("toolDone") : a("toolFailed", code)}
					</span>
				</summary>
				<p className={desk.quiet}>{a("toolInput")}</p>
				<pre data-selectable="">{input}</pre>
				{words !== "" && (
					<>
						<p className={desk.quiet}>{a("toolResult")}</p>
						<pre data-selectable="">{words}</pre>
					</>
				)}
			</details>
		);
	});
}

function CostLine({ cost }: { readonly cost: Cost }) {
	const a = useAiWords();
	const t = useWords();
	const count = (value: number) => t("number", value, 0);
	return (
		<p className={desk.quiet} data-ai-cost="">
			{cost.cost === null ? a("costUnknown") : a("cost", a("money", cost.cost), cost.estimated)},{" "}
			{a("tokens", count(cost.input), count(cost.output), cost.rounds)}
		</p>
	);
}

/** The last question asked at the table: its answer as it comes, and how it ended. */
function AnswerView({ answer, cards }: { readonly answer: Answer; readonly cards: readonly Card[] }) {
	const a = useAiWords();
	const me = useMe();
	const { edit } = useAi();
	const { by, question, subject, free, parts, cost, stopping, end, code, words, stored } = answer;
	const mine = me?.kind === "person" && partyKey({ kind: "person", person: me.person }) === by;
	const good = end === "" || end === "done" || end === "program";
	const said = (
		<output className={good ? desk.quiet : desk.warning} data-ai-end={end} data-code={code}>
			{end === "" ? a(stopping ? "stopping" : parts.length === 0 ? "waiting" : "answering") : a("end", end)}{" "}
			{end === "failed" && a("failed", code, words)}
		</output>
	);
	if (stored) return good ? null : <div className={styles.entry}>{said}</div>;
	return (
		<>
			{question !== "" && (
				<article className={styles.entry} data-ai-entry="person">
					<header>
						<b>{a(mine ? "you" : "other")}</b>
					</header>
					{subject !== "" && <SubjectLine form={subject} resolved="" />}
					<p className={styles.typed}>{question}</p>
				</article>
			)}
			<article className={styles.entry} data-ai-answer="">
				<header>
					<b>{a("speaker", free ? "program" : "model")}</b>
				</header>
				<Parts cards={cards} parts={parts} />
				{said}
				{cost !== null && <CostLine cost={cost} />}
				{!good && question !== "" && (
					<Button
						data-ai-again=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => edit((now) => ({ ...now, text: question }))}
					>
						{a("putBack")}
					</Button>
				)}
			</article>
		</>
	);
}
