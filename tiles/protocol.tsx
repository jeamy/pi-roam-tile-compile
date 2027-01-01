// The run's log: its errors and warnings by kind, and its course. Small it counts them and tells the last steps; large
// each can be searched, and each event be looked at as it was written.
import { Button, Tabs } from "@earendil-works/elanor-react";
import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SELECTION_CHARS } from "../ai/model.ts";
import { AskAi } from "../ai/tile.tsx";
import type { Monitor, RunRef } from "../contract.ts";
import { knownIn } from "../known-messages.ts";
import type { Case, Group, Protocol, Step } from "../protocol.ts";
import { SearchField, useAction } from "../shell/page.ts";
import type { Reading } from "../table-view.tsx";
import { clock, runWord, statusWord, toneOf, useWords, type Words } from "../words.ts";
import { EndingFacts, EndingNote, type ProtocolWords, useProtocolWords } from "./ending.tsx";
import styles from "./protocol.module.css";
import { LogFile } from "./run-files.tsx";

export type ProtocolPart = "errors" | "warnings" | "course";

/** How many steps the small tile tells. */
const FEW = 5;

/** What the tile's head and the phone's card say. */
export const countsLine = (p: ProtocolWords, { errorCount, warningCount }: Protocol): string =>
	`${p("errorsCount", errorCount)}, ${p("warningsCount", warningCount)}`;

export function ProtocolTile(props: {
	readonly protocol: Protocol;
	readonly monitor: Monitor;
	readonly onOpen: (part: ProtocolPart) => void;
}) {
	const { protocol, monitor, onOpen } = props;
	const [p, t] = [useProtocolWords(), useWords()];
	const { errors, warnings, errorCount, warningCount, steps, ending, cut } = protocol;
	const count = (part: "errors" | "warnings", n: number, words: string, kinds: number) => (
		<button
			className={styles.count}
			data-count={part}
			data-some={n > 0 ? "" : undefined}
			onClick={() => onOpen(part)}
			type="button"
		>
			<b>{words}</b>
			{n > 1 && <span>{p("kindsCount", kinds)}</span>}
		</button>
	);
	return (
		<>
			<div className={styles.counts}>
				{count("errors", errorCount, p("errorsCount", errorCount), errors.length)}
				{count("warnings", warningCount, p("warningsCount", warningCount), warnings.length)}
			</div>
			<p className={styles.state} data-run-state="">
				{ending === null ? `${p("runState")}: ${runWord(t, monitor)}` : <EndingNote ending={ending} />}
			</p>
			{cut && <p className={styles.quiet}>{p("cutLog")}</p>}
			<h3 className={styles.small}>{p("recent")}</h3>
			{steps.length === 0 ? (
				<p className={styles.quiet}>{p("noSteps")}</p>
			) : (
				<ol className={styles.recent}>
					{steps.slice(-FEW).map((step) => (
						<li data-tone={stepTone(step)} key={step.id}>
							<time dateTime={step.end || step.at}>{clock(step.end || step.at)}</time>
							<span>{stepName(p, step)}</span>
							<span className={styles.outcome}>{stepState(t, step)}</span>
						</li>
					))}
				</ol>
			)}
		</>
	);
}

/** In the run monitor, where the log's own tile has the rest. */
export function ProtocolLink({
	protocol,
	onOpen,
}: {
	readonly protocol: Protocol | null;
	readonly onOpen: () => void;
}) {
	const p = useProtocolWords();
	return (
		<div className={styles.link} data-protocol-link="">
			<span>{protocol === null ? p("notRead") : countsLine(p, protocol)}</span>
			<Button density="compact" hierarchy="secondary" onClick={onOpen}>
				{p("openLog")}
			</Button>
		</div>
	);
}

export function ProtocolLarge(props: {
	readonly protocol: Protocol;
	readonly monitor: Monitor;
	readonly read: Reading | undefined;
	readonly part: ProtocolPart;
	readonly onPart: (part: ProtocolPart) => void;
}) {
	const { protocol, monitor, read, part, onPart } = props;
	const [p, t] = [useProtocolWords(), useWords()];
	const [query, setQuery] = useState("");
	const { run, errors, warnings, errorCount, warningCount, steps, ending, cut } = protocol;
	const looked = query.trim().toLowerCase();
	const live = monitor.state !== "ended";
	const groups = (all: readonly Group[], none: string) => (
		<Groups groups={all} live={live} looked={looked} none={none} read={read} run={run} />
	);
	return (
		<div className={styles.large}>
			{ending === null ? (
				<p className={styles.state} data-run-state="">
					{p("runState")}: {runWord(t, monitor)}
				</p>
			) : (
				<EndingFacts ending={ending} />
			)}
			<LogFile run={run} />
			<section className={styles.panel}>
				<Tabs.Root onValueChange={(value) => onPart(value as ProtocolPart)} value={part}>
					<div className={styles.controls}>
						<Tabs.List aria-label={p("views")}>
							<Tabs.Tab data-part="errors" value="errors">
								{p("tab", p("errors"), errorCount)}
							</Tabs.Tab>
							<Tabs.Tab data-part="warnings" value="warnings">
								{p("tab", p("warnings"), warningCount)}
							</Tabs.Tab>
							<Tabs.Tab data-part="course" value="course">
								{p("course")}
							</Tabs.Tab>
							<Tabs.Indicator />
						</Tabs.List>
						<SearchField
							autoFocus={false}
							clearLabel={p("clear")}
							data={{ "data-protocol-search": "" }}
							onChange={setQuery}
							placeholder={p("search")}
							value={query}
						/>
					</div>
					{cut && <p className={styles.quiet}>{p("cutLog")}</p>}
					<Tabs.Panel value="errors">{groups(errors, p("noErrors"))}</Tabs.Panel>
					<Tabs.Panel value="warnings">{groups(warnings, p("noWarnings"))}</Tabs.Panel>
					<Tabs.Panel value="course">
						<Steps live={live} looked={looked} read={read} run={run} steps={steps} />
					</Tabs.Panel>
				</Tabs.Root>
			</section>
		</div>
	);
}

/** Keeps a list at its end while it grows, for who stands there: who scrolled up stays where they read. */
function useFollow(grown: unknown, live: boolean): RefObject<HTMLDivElement | null> {
	const list = useRef<HTMLDivElement>(null);
	// A run in progress is read from its end, one that is over from its beginning.
	const atEnd = useRef(live);
	useLayoutEffect(() => {
		const element = list.current;
		if (element === null) return;
		const onScroll = () => {
			atEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
		};
		element.addEventListener("scroll", onScroll, { passive: true });
		return () => element.removeEventListener("scroll", onScroll);
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs as the list grows
	useLayoutEffect(() => {
		const element = list.current;
		if (element !== null && atEnd.current) element.scrollTop = element.scrollHeight;
	}, [grown]);
	return list;
}

function List({
	grown,
	live,
	children,
}: {
	readonly grown: unknown;
	readonly live: boolean;
	readonly children: ReactNode;
}) {
	const list = useFollow(grown, live);
	const p = useProtocolWords();
	return (
		// biome-ignore lint/a11y/useSemanticElements: a scrolling region, reached and scrolled by keys
		<div
			aria-label={p("views")}
			className={styles.list}
			data-protocol-list=""
			data-selectable=""
			ref={list}
			role="region"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls by keys
			tabIndex={0}
		>
			{children}
		</div>
	);
}

type Looking = { readonly looked: string; readonly run: RunRef; readonly read: Reading | undefined };

/** What a message of the runner means, `""` for one the table has no words for. */
function inWords(p: ProtocolWords, text: string): string {
	const known = knownIn(text);
	return known === undefined ? "" : p("known", known);
}

const has = (looked: string, ...texts: readonly string[]) => texts.some((text) => text.toLowerCase().includes(looked));

function Groups(props: Looking & { readonly groups: readonly Group[]; readonly live: boolean; readonly none: string }) {
	const { groups, looked, live, none, run, read } = props;
	const p = useProtocolWords();
	const found = useMemo(
		() =>
			groups.flatMap((group) => {
				const cases = group.cases.filter(({ at, phase, text }) =>
					has(looked, text, inWords(p, text), phase, clock(at)),
				);
				return cases.length === 0 ? [] : [{ group, cases }];
			}),
		[groups, looked, p],
	);
	if (groups.length === 0) return <p className={styles.quiet}>{none}</p>;
	return (
		<List grown={groups} live={live}>
			{found.length === 0 && <p className={styles.quiet}>{p("noneFound")}</p>}
			<ul className={styles.entries}>
				{found.map(({ group, cases }) => {
					const { key, title, count } = group;
					if (count === 1) return <CaseRow key={key} live={live} one={cases[0]!} read={read} run={run} />;
					return (
						<li data-group={count} key={key}>
							<details open={looked !== "" ? true : undefined}>
								<summary>
									<b>{looked === "" ? p("times", count) : p("timesOf", cases.length, count)}</b>
									<span>{inWords(p, title) || title}</span>
									<span className={styles.quiet}>
										{p("span", clock(cases[0]!.at), clock(cases.at(-1)!.at))}
									</span>
								</summary>
								{group.cases.length < count && (
									<p className={styles.quiet}>{p("lastCases", group.cases.length, count)}</p>
								)}
								<ul className={styles.entries}>
									{cases.map((one, at) => (
										<CaseRow key={`${one.raw} ${at}`} live={live} one={one} read={read} run={run} />
									))}
								</ul>
							</details>
						</li>
					);
				})}
			</ul>
		</List>
	);
}

function CaseRow(props: { readonly one: Case; readonly live: boolean } & Omit<Looking, "looked">) {
	const { one, live, run, read } = props;
	const { at, phase, text, raw } = one;
	const words = inWords(useProtocolWords(), text);
	return (
		<li className={styles.entry} data-case="">
			<time dateTime={at}>{clock(at)}</time>
			<div>
				{phase !== "" && !text.startsWith(phase) && <code>{phase}</code>}{" "}
				{words !== "" && (
					<span className={styles.text} data-known="">
						{words}
					</span>
				)}
				<span className={words === "" ? styles.text : styles.detail}>{text}</span>
			</div>
			<AskEntry live={live} one={one} run={run} />
			<RawEvent event={raw} read={read} run={run} />
		</li>
	);
}

/** Of a run in progress the log grows, and a reference to it is stale at once: then the entry goes along as text. */
function AskEntry(props: { readonly one: Case; readonly run: RunRef; readonly live: boolean }) {
	const { one, run, live } = props;
	const { at, phase, text } = one;
	const { id, dir } = run;
	const line = [clock(at), phase, text].filter(Boolean).join(" ");
	return live ? (
		<AskAi subject={{ kind: "run", run: { id, dir } }} text={line} title={line.slice(0, 120)} />
	) : (
		<AskAi
			subject={{ kind: "log", run: { id, dir }, text: text.slice(0, SELECTION_CHARS) }}
			title={line.slice(0, 120)}
		/>
	);
}

function Steps({
	steps,
	looked,
	live,
	run,
	read,
}: Looking & { readonly steps: readonly Step[]; readonly live: boolean }) {
	const [p, t] = [useProtocolWords(), useWords()];
	const found = steps.filter((step) =>
		has(looked, stepName(p, step), stepState(t, step), step.text, step.substep, clock(step.at), clock(step.end)),
	);
	if (steps.length === 0) return <p className={styles.quiet}>{p("noSteps")}</p>;
	return (
		<List grown={steps} live={live}>
			{found.length === 0 && <p className={styles.quiet}>{p("noneFound")}</p>}
			<ol className={styles.entries}>
				{found.map((step) => {
					const { id, at, end, text, substep, progress, kind, status, raw } = step;
					const open = kind === "phase" && end === "";
					const state = [progress === null ? "" : t("percent", progress), substep].filter(Boolean).join(", ");
					return (
						<li className={styles.entry} data-step={kind} data-tone={stepTone(step)} key={id}>
							<time dateTime={at}>{end === "" ? clock(at) : p("span", clock(at), clock(end))}</time>
							<div>
								<span className={kind === "phase" ? styles.phase : undefined}>{stepName(p, step)}</span>{" "}
								<span className={styles.outcome}>{stepState(t, step)}</span>
								{open && status !== "running" && state !== "" && (
									<span className={styles.detail}>{p("lastState", state)}</span>
								)}
								{open && status === "running" && substep !== "" && (
									<span className={styles.detail}>{substep}</span>
								)}
								{kind !== "other" && kind !== "exit" && text !== "" && (
									<span className={styles.detail}>{briefly(p, text)}</span>
								)}
							</div>
							{raw !== "" && <RawEvent event={raw} read={read} run={run} />}
						</li>
					);
				})}
			</ol>
		</List>
	);
}

/** For a step, whose message stands in full among the errors. */
function briefly(p: ProtocolWords, text: string): string {
	const known = knownIn(text);
	return known === undefined ? text : p("knownBrief", known);
}

function stepName(p: ProtocolWords, { kind, phase, text }: Step): string {
	switch (kind) {
		case "phase":
			return phase;
		case "resume":
			return p("resume", phase);
		case "end":
			return phase === "" ? p("end") : p("resumeEnd", phase);
		case "exit":
			return p("exit", text);
		case "other":
			return [phase, text].filter(Boolean).join(" ");
		default:
			return p(kind);
	}
}

/** How a step went: a phase's outcome with what it took, or how far it is. */
function stepState(t: Words, { kind, status, seconds, progress }: Step): string {
	if (kind === "start" || kind === "resume" || kind === "stop" || kind === "exit" || status === "") return "";
	if (status === "running")
		return progress === null ? statusWord(t, status) : t("statusRunningAt", t("percent", progress));
	return [statusWord(t, status), seconds === null ? "" : t("duration", seconds)].filter(Boolean).join(", ");
}

const stepTone = ({ kind, status }: Step) => (kind === "phase" || kind === "end" ? toneOf(status) : undefined);

type Raw = { readonly kind: "closed" | "reading" | "failed" } | { readonly kind: "shown"; readonly text: string };

/** The event as it was written, read when someone asks for it. */
function RawEvent({ event, run, read }: { readonly event: string } & Omit<Looking, "looked">) {
	const p = useProtocolWords();
	const action = useAction(read);
	const [raw, setRaw] = useState<Raw>({ kind: "closed" });
	if (read === undefined) return null;
	const toggle = async () => {
		if (raw.kind !== "closed") return setRaw({ kind: "closed" });
		setRaw({ kind: "reading" });
		const { id, dir } = run;
		const result = await action.overlap((ctx) => read.rawEvent({ run: { id, dir }, event }, ctx));
		// Closed again meanwhile: it stays closed.
		setRaw((now) => {
			if (now.kind !== "reading") return now;
			return result.kind === "done" ? { kind: "shown", text: result.value } : { kind: "failed" };
		});
	};
	return (
		<>
			<button
				aria-expanded={raw.kind !== "closed"}
				className={styles.raw}
				data-raw=""
				onClick={toggle}
				type="button"
			>
				{p("raw")}
			</button>
			{raw.kind === "failed" && <p className={styles.quiet}>{p("rawFailed")}</p>}
			{raw.kind === "shown" &&
				(raw.text === "" ? (
					<p className={styles.quiet}>{p("rawGone")}</p>
				) : (
					<pre className={styles.json}>{raw.text}</pre>
				))}
		</>
	);
}

/** How many errors came since the reader looked: those there at first, and those seen large, aren't new. */
export function useNewErrors(protocol: Protocol | null, looking: boolean): { n: number; seen: () => void } {
	const run = protocol === null ? "" : JSON.stringify([protocol.run.id, protocol.run.dir]);
	const count = protocol?.errorCount ?? 0;
	const [known, setKnown] = useState({ run: "", count: 0 });
	const stale = protocol !== null && (known.run !== run || (looking && known.count !== count) || known.count > count);
	if (stale) setKnown({ run, count });
	return { n: stale || protocol === null ? 0 : count - known.count, seen: () => setKnown({ run, count }) };
}
