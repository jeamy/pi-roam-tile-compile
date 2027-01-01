// The AI's tile, small and large, what a folded one and the phone's card say, and the button other tiles ask with.
import { Button, Tabs } from "@earendil-works/elanor-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { TableId } from "../contract.ts";
import type { Link } from "../grid/wires.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { useAction, useHeld } from "../shell/page.ts";
import desk from "../tiles/desk.module.css";
import { clock } from "../words.ts";
import styles from "./ai.module.css";
import { Composer } from "./composer.tsx";
import { Conversation } from "./conversation.tsx";
import { Learning } from "./learning.tsx";
import type { Reach, Subject } from "./model.ts";
import { AiTalk } from "./own.ts";
import { ModelChoice, Spent, Talks } from "./panels.tsx";
import { SettingsPart } from "./settings.tsx";
import { type AiAt, type AiWords, Held, useAi, useAiWords, useAskAbout } from "./state.tsx";

/** In the tile's head: what was spent, for whoever may see it. */
export function aiStatus(a: AiWords, { brief }: AiAt): string {
	if (brief === undefined || brief.state !== "ready") return "";
	if (brief.mode === "off") return a("mode", "off");
	const spent =
		brief.budget === null
			? a("money", brief.spent)
			: a("spentShort", a("money", brief.spent), a("money", brief.budget));
	return brief.going ? `${a("answering")} ${spent}` : spent;
}

export function aiGlance(a: AiWords, { brief, refused }: AiAt): string {
	if (refused) return a("onlyAdmin");
	if (brief === undefined || brief.state === "reading") return a("reading");
	if (brief.state === "failed") return a("away");
	return brief.last === "" ? a("talkEmpty") : brief.last;
}

/** The wires of the AI: what was last asked about from each tile, and its last proposal. */
export function aiLinks(a: AiWords, { brief }: AiAt): Omit<Link, "title">[] {
	const from = (
		of: Link["from"],
		id: string,
		carries: Link["carries"],
		kinds: readonly string[],
	): Omit<Link, "title"> => {
		const asked = kinds.flatMap((kind) => brief?.subjects[kind] ?? []).sort((x, y) => x.at.localeCompare(y.at));
		const last = asked.at(-1);
		return {
			...{ id, from: of, to: "ai", carries, label: a("wireSubject"), why: a("wireSubjectWhy") },
			last: last === undefined ? a("wireNone") : `${a("subject", last.form)}, ${clock(last.at)}`,
			stamp: last?.at ?? "",
			idle: last === undefined,
		};
	};
	return [
		from("parameters", "ai-config", "config", ["config"]),
		from("monitor", "ai-picture", "run", ["artefakt", "live"]),
		from("statistics", "ai-statistics", "run", ["lauf", "phase", "scan"]),
		from("protocol", "ai-log", "run", ["log"]),
		{
			...{ id: "ai-proposal", from: "ai", to: "parameters", carries: "config", label: a("wireProposal") },
			last: brief === undefined || brief.proposal === "" ? a("wireNoProposal") : brief.proposal,
			why: a("wireProposalWhy"),
			stamp: brief?.proposal ?? "",
			idle: brief === undefined || brief.waiting === 0,
		},
	];
}

const SMALL = ["usage", "talk", "answer", "reach", "brief"] as const;

export function AiTile({ onOpen }: { readonly onOpen: () => void }) {
	const a = useAiWords();
	const { where } = useAi();
	const hold = useHeld(AiTalk, where, SMALL);
	return (
		<Held hold={hold}>
			{({ data: { usage, talk, answer, reach, brief } }) => {
				const live = answer !== null && !answer.stored ? answer.parts : undefined;
				const parts = live ?? talk.entries.findLast(({ by }) => by !== "person")?.parts ?? [];
				const text = parts.findLast((part) => part.kind === "text");
				return (
					<>
						<Away reach={reach} />
						{brief.mode === "off" && reach.state === "ready" && (
							<p className={desk.warning}>{a("shut", "off")}</p>
						)}
						{usage !== null && <Spent detailed={false} usage={usage} />}
						<div className={styles.last} data-ai-last="">
							{brief.last !== "" && <p className={desk.quiet}>{brief.last}</p>}
							{brief.going && <output>{a("answering")}</output>}
							{text?.kind === "text" && (
								<p>{text.text.length > 280 ? `${text.text.slice(0, 280)} …` : text.text}</p>
							)}
							{brief.last === "" && !brief.going && <p className={desk.quiet}>{a("talkEmpty")}</p>}
						</div>
						{brief.waiting > 0 && <p className={desk.warning}>{a("cardsWait", brief.waiting)}</p>}
						<div className={desk.actions}>
							<Button data-ai-open="" hierarchy="secondary" onClick={onOpen}>
								{a("openTalk")}
							</Button>
						</div>
					</>
				);
			}}
		</Held>
	);
}

/** Why there is nothing new of the AI to be had. */
function Away({ reach }: { readonly reach: Reach }) {
	const a = useAiWords();
	if (reach.state !== "failed") return null;
	return (
		<output className={desk.warning} data-ai-away="">
			{a(reach.closed ? "closed" : "away")}
		</output>
	);
}

const PARTS = ["talk", "talks", "learning", "settings"] as const;
type Part = (typeof PARTS)[number];

export function AiLarge({ table }: { readonly table: TableId }) {
	const a = useAiWords();
	const { where } = useAi();
	const [part, setPart] = useState<Part>("talk");
	const hold = useHeld(AiTalk, where, ["reach"]);
	// Under a finger each part is scrolled by itself: the question stays at the lower edge.
	const isTouched = useIsTouched();
	const panel = isTouched ? styles.partScrolled : undefined;
	return (
		<Held hold={hold}>
			{({ data: { reach } }) => (
				<div className={isTouched ? styles.whole : undefined}>
					<Away reach={reach} />
					<Tabs.Root onValueChange={(next) => setPart(PARTS.find((one) => one === next) ?? "talk")} value={part}>
						<Tabs.List aria-label={a("views")} className={styles.tabs}>
							{PARTS.map((one) => (
								<Tabs.Tab data-ai-part={one} key={one} value={one}>
									{a("part", one)}
								</Tabs.Tab>
							))}
						</Tabs.List>
						<Tabs.Panel className={isTouched ? styles.partTalk : undefined} value="talk">
							<TalkPart table={table} />
						</Tabs.Panel>
						<Tabs.Panel className={panel} value="talks">
							<Talks onOpened={() => setPart("talk")} />
						</Tabs.Panel>
						<Tabs.Panel className={panel} value="learning">
							<Learning />
						</Tabs.Panel>
						<Tabs.Panel className={panel} value="settings">
							<SettingsPart table={table} />
						</Tabs.Panel>
					</Tabs.Root>
				</div>
			)}
		</Held>
	);
}

/** The talk scrolled above the question. It follows an answer that grows for who stands at its end. */
function Chat(props: { readonly talk: unknown; readonly answer: unknown; readonly children: ReactNode }) {
	const { talk, answer, children } = props;
	const list = useRef<HTMLDivElement>(null);
	const isAtEnd = useRef(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs as the talk grows
	useLayoutEffect(() => {
		const element = list.current;
		if (element !== null && isAtEnd.current) element.scrollTop = element.scrollHeight;
	}, [talk, answer]);
	return (
		<>
			<div
				className={styles.chat}
				data-ai-chat=""
				onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
					isAtEnd.current = scrollHeight - scrollTop - clientHeight < 40;
				}}
				ref={list}
			>
				{children}
			</div>
			<div className={styles.ask}>
				<Composer />
			</div>
		</>
	);
}

const LARGE = ["talk", "answer", "setup", "usage"] as const;

export function TalkPart({ table, isNarrow = false }: { readonly table: TableId; readonly isNarrow?: boolean }) {
	const a = useAiWords();
	const { where } = useAi();
	const hold = useHeld(AiTalk, where, LARGE);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const isTouched = useIsTouched();
	return (
		<Held hold={hold}>
			{({ data: { talk, answer, setup, usage }, plain }) => {
				const head = (
					<div className={styles.head}>
						<h3>{talk.title || a("newTalk")}</h3>
						<Button
							data-ai-refresh=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => void action.overlap((ctx) => plain.refresh(ctx))}
						>
							{a("refresh")}
						</Button>
						<Button
							data-ai-new=""
							density="compact"
							disabled={talk.id === "" || (answer !== null && answer.end === "")}
							hierarchy="secondary"
							onClick={() => void action.overlap((ctx) => plain.open({ conversation: "" }, ctx))}
						>
							{a("startNew")}
						</Button>
					</div>
				);
				const asked = (
					<>
						<h3>{a("costs")}</h3>
						{usage !== null && <Spent detailed usage={usage} />}
						<h3>{a("askedWith")}</h3>
						{setup !== null && (
							<>
								<p className={desk.quiet}>
									{a("mode", setup.mode)}: {a("modeMeans", setup.mode)}
								</p>
								<ModelChoice setup={setup} table={table} />
							</>
						)}
						<p className={desk.quiet}>{a("sharedHint")}</p>
					</>
				);
				return isTouched || isNarrow ? (
					<Chat answer={answer} talk={talk}>
						{usage !== null && <Spent detailed={false} usage={usage} />}
						<details className={styles.askedWith} data-ai-asked-with="">
							<summary>{a("askedWith")}</summary>
							{asked}
						</details>
						{head}
						<Conversation answer={answer} talk={talk} />
					</Chat>
				) : (
					<div className={styles.columns}>
						<section className={desk.pane}>
							{head}
							<Conversation answer={answer} talk={talk} />
							<Composer />
						</section>
						<aside aria-label={a("askedWith")} className={desk.pane}>
							{asked}
						</aside>
					</div>
				);
			}}
		</Held>
	);
}

/** Takes what it stands beside into the question. It opens the AI and sends nothing. */
export function AskAi(props: {
	readonly subject: Subject | null;
	readonly title: string;
	readonly text?: string;
	readonly label?: string;
}) {
	const { subject, title, text, label } = props;
	const a = useAiWords();
	const ask = useAskAbout();
	if (ask === undefined) return null;
	return (
		<Button
			aria-label={`${label ?? a("askAbout")}: ${title}`}
			data-ask-ai={subject?.kind ?? "text"}
			density="compact"
			hierarchy="tertiary"
			onClick={() => ask({ subject, title, ...(text === undefined ? {} : { text }) })}
		>
			{label ?? a("askAbout")}
		</Button>
	);
}
