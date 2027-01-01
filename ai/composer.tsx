// The question before it is sent: its words, what goes along with it, what it is asked with and what that costs. It goes
// out by a press on Send alone: no key sends it, and nothing is sent as the view opens or a connection comes back.
import { Button } from "@earendil-works/elanor-react";
import { useId, useRef, useState } from "react";
import { useDesk } from "../desk.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { uuidv7 } from "../shell/objects.ts";
import { ErrorLine, useAction, useHeld } from "../shell/page.ts";
import desk from "../tiles/desk.module.css";
import { shownValue } from "../tiles/param.tsx";
import { useWords } from "../words.ts";
import styles from "./ai.module.css";
import { isFree, outlookOf } from "./costs.ts";
import { ShareSubject } from "./mcp.tsx";
import { type Asked, QUESTION_BYTES, type Setup, type Usage } from "./model.ts";
import { AiTalk } from "./own.ts";
import { ReadyQuestions } from "./ready.tsx";
import { type About, Held, useAi, useAiWords } from "./state.tsx";

const READ = ["talk", "answer", "setup", "usage", "reach"] as const;

export function Composer() {
	const { where } = useAi();
	const hold = useHeld(AiTalk, where, READ);
	return <Held hold={hold}>{(held) => <Writing held={held} />}</Held>;
}

type HeldTalk = Extract<ReturnType<typeof useHeld<typeof AiTalk, typeof READ>>, { kind: "ready" }>["held"];

function Writing({ held }: { readonly held: HeldTalk }) {
	const a = useAiWords();
	const { draft, edit, renew, look, lookError, looking } = useAi();
	const { talk, answer, setup, usage, reach } = held.data;
	const sending = useAction(held);
	const stopping = useAction(held);
	const id = useId();
	const isTouched = useIsTouched();
	// A second press in the same turn comes before the button is drawn as busy.
	const out = useRef(false);
	const [said, setSaid] = useState<Asked>();
	const { text, about, once } = draft;
	const bytes = new TextEncoder().encode(text).length;
	const going = answer !== null && answer.end === "";
	const drafted = useDraftMoved(about);
	if (setup === null || usage === null) return <p className={desk.quiet}>{a("reading")}</p>;
	const free = isFree(setup);
	const outlook = outlookOf(setup, usage, talk.bytes + bytes);
	const shut =
		setup.mode === "off"
			? "off"
			: free
				? undefined
				: outlook.state === "reached" || outlook.state === "noPrice"
					? outlook.state
					: undefined;
	// The table was turned to another backend since the question was begun: its runs and its costs are others.
	const elsewhere = draft.backend !== "" && draft.backend !== setup.backend;
	const ready = about === null || (about.looked?.kind === "ready" && about.looked.backend === setup.backend);
	const canSend =
		text.trim() !== "" &&
		bytes <= QUESTION_BYTES &&
		!going &&
		shut === undefined &&
		ready &&
		!elsewhere &&
		!drafted &&
		!looking &&
		reach.state === "ready";

	const send = async () => {
		if (out.current) return;
		out.current = true;
		try {
			await sendOnce();
		} finally {
			out.current = false;
		}
	};
	const sendOnce = async () => {
		const looked = about?.looked;
		const { backend, choice } = setup;
		const { offer, model, effort } = choice;
		const question = {
			...{ once, text, conversation: talk.id },
			about:
				about === null || looked === undefined
					? null
					: { subject: about.subject, ref: looked.ref, draft: looked.draft },
			seen: { backend, offer, model, effort, free },
			language: a("language") === "de" ? ("de" as const) : ("en" as const),
		};
		setSaid(undefined);
		const result = await sending.run((ctx) => held.plain.ask(question, ctx));
		// No answer at all: pressed again it is the same question, which the server asks once.
		if (result.kind !== "done") return;
		if (result.value.kind === "asked" || result.value.kind === "repeated") return renew();
		setSaid(result.value);
		// What wasn't sent may be sent: under another name.
		edit((now) => ({ ...now, once: uuidv7() }));
	};
	return (
		<section aria-label={a("question")} className={styles.composer} data-ai-composer="">
			{about !== null && (
				<div className={styles.about} data-ai-about="">
					<div>
						<b>{about.title}</b>
						{looking && <output> {a("subjectReading")}</output>}
						<Button
							density="compact"
							hierarchy="tertiary"
							onClick={() => edit((now) => ({ ...now, about: null }))}
						>
							{a("subjectRemove")}
						</Button>
					</div>
					<Along about={about} />
					{about.looked?.kind === "ready" && setup.mode !== "off" && <ShareSubject subject={about.looked.ref} />}
					{about.subject.kind === "edit" && setup.mode !== "off" && (
						<p className={desk.quiet} data-ai-edits={setup.mode}>
							{a(setup.mode === "write" ? "editWrites" : "editReads")}
						</p>
					)}
					{(drafted || about.looked?.kind === "refused" || (!looking && about.looked === undefined)) && (
						<p className={desk.warning}>
							{drafted && a("draftMoved")}{" "}
							<Button density="compact" hierarchy="secondary" onClick={() => look(about)}>
								{a("subjectAgain")}
							</Button>
						</p>
					)}
				</div>
			)}
			<ErrorLine text={lookError} />
			{about !== null && text === "" && (
				<ReadyQuestions of={about.subject.kind} onTake={(text) => edit((now) => ({ ...now, text }))} />
			)}
			<label htmlFor={id}>{a("question")}</label>
			<textarea
				className={desk.input}
				data-ai-question=""
				id={id}
				onChange={(event) => {
					const { value } = event.currentTarget;
					edit((now) => ({ ...now, text: value }));
				}}
				placeholder={a("placeholder")}
				rows={
					isTouched ? Math.min(6, text.split("\n").length) : Math.min(14, Math.max(3, text.split("\n").length + 1))
				}
				value={text}
			/>
			{bytes > QUESTION_BYTES && <p className={desk.error}>{a("tooLong", bytes, QUESTION_BYTES)}</p>}
			<Before free={free} setup={setup} usage={usage} bytes={talk.bytes + bytes} />
			{elsewhere && (
				<div className={desk.warning} data-ai-elsewhere="">
					<p>{a("elsewhere", draft.backend, setup.backend)}</p>
					<Button
						density="compact"
						hierarchy="secondary"
						onClick={() => {
							edit((now) => ({ ...now, backend: setup.backend }));
							if (about !== null) look(about);
						}}
					>
						{a("askHere")}
					</Button>
				</div>
			)}
			{shut !== undefined && (
				<p className={desk.warning} data-ai-shut={shut}>
					{a("shut", shut)}
				</p>
			)}
			<div className={desk.actions} data-ai-decide="">
				{going ? (
					<Button
						data-ai-stop=""
						disabled={answer.stopping}
						hierarchy="secondary"
						onClick={() => void stopping.run((ctx) => held.plain.stop(ctx))}
					>
						{a(answer.stopping ? "stopping" : "stop")}
					</Button>
				) : (
					<Button
						data-ai-send=""
						disabled={!canSend}
						hierarchy="primary"
						onClick={() => void send()}
						pending={sending.pending}
					>
						{a(free ? "sendFree" : "send")}
					</Button>
				)}
				{!going && !isTouched && <span className={desk.quiet}>{a("sendHow")}</span>}
			</div>
			{said !== undefined && (
				<p className={desk.warning} data-ai-said={said.kind} role="alert">
					{a("asked", said.kind, said.code)} {said.kind !== "moved" && a("failed", said.code, said.words)}
				</p>
			)}
			<ErrorLine text={sending.error ?? stopping.error} />
		</section>
	);
}

/** Whether the parameter asked about has another open change by now than the one that would go along. */
function useDraftMoved(about: About | null): boolean {
	const { draft } = useDesk();
	if (about?.looked === undefined || about.subject.kind !== "param") return false;
	return (draft.edits[about.subject.path]?.json ?? null) !== about.looked.draft;
}

/** What goes along with the question, before it goes. */
function Along({ about: { looked } }: { readonly about: About }) {
	const a = useAiWords();
	const t = useWords();
	if (looked === undefined) return null;
	if (looked.kind === "refused") {
		return (
			<p className={desk.warning} data-ai-look={looked.code}>
				{a("lookRefused")} {a("failed", looked.code, looked.words)}
			</p>
		);
	}
	return (
		<>
			{looked.draft !== null && (
				<p data-ai-draft="">
					{a("draftAlong")}: <b>{shownValue(t, looked.draft)}</b>
				</p>
			)}
			<details className={styles.subject}>
				<summary>{a("along", looked.form)}</summary>
				<pre data-ai-along="" data-selectable="">
					{looked.resolved}
				</pre>
				<p className={desk.quiet}>{a("alongHint")}</p>
			</details>
		</>
	);
}

/** What the question would be asked with, and what that takes of the budget. */
function Before(props: {
	readonly setup: Setup;
	readonly usage: Usage;
	readonly free: boolean;
	readonly bytes: number;
}) {
	const { setup, usage, free, bytes } = props;
	const a = useAiWords();
	const { model, effort } = setup.choice;
	const isTouched = useIsTouched();
	if (setup.mode === "off") return null;
	if (free) return <p className={desk.quiet}>{a("beforeFree")}</p>;
	const { state, left, round, rounds } = outlookOf(setup, usage, bytes);
	const all = (
		<p className={state === "enough" || state === "none" ? desk.quiet : desk.warning} data-ai-outlook={state}>
			{a("beforeWith", model, effort === "" ? "" : a("effort", effort), setup.backend)}{" "}
			{round !== null && a("beforeRound", a("money", round), setup.limits.rounds)}{" "}
			{left !== null && a("beforeLeft", a("money", left))}{" "}
			{state === "nearly" && rounds !== null && a("beforeNearly", rounds)}
		</p>
	);
	// Little room: the model and the price in one line, all of it on a press. What asks for a look is never folded.
	return isTouched && (state === "enough" || state === "none") ? (
		<details className={styles.short}>
			<summary>
				{a("beforeShort", model, round === null ? "" : a("money", round), left === null ? "" : a("money", left))}
			</summary>
			{all}
		</details>
	) : (
		all
	);
}
