// The table on a phone: the overview as the flow of the work or as the canvas, one step at a time over the whole width,
// and the groups of steps at the bottom, or on the left while the phone lies on its side.
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { TileName } from "../contract.ts";
import { TILE_NAMES } from "../grid/geometry.ts";
import type { Tile } from "../grid/stage.tsx";
import { PageMenu } from "../shell/page.ts";
import type { Shown } from "../table-route.ts";
import { useWords } from "../words.ts";
import { Sign } from "./icons.tsx";
import { useLine } from "./line.ts";
import styles from "./mobile.module.css";
import type { Dot, Next } from "./next.ts";
import { RunMark, type RunStand, runMark } from "./run-mark.tsx";
import { useKept } from "./shape.ts";
import { GROUP_NAMES, groupOf, stepIn, stepsOf } from "./steps.ts";
import { useMobileWords } from "./words.ts";

/** What the overview offers next, with the run or the number it is about. */
export type Offer = Next & { readonly run: string; readonly n: number; readonly detail: string };

/** An open step: its title, what stands beside it, and what it shows. */
export type Step = {
	readonly title: string;
	readonly state: string;
	readonly body: ReactNode;
	/** It shares out the height among its parts, and isn't scrolled as one. */
	readonly isWhole: boolean;
};

type Titles = Readonly<Record<TileName, Pick<Tile, "title">>>;

export function Phone(props: {
	readonly shown: Shown;
	readonly tiles: Readonly<Record<TileName, Tile>>;
	readonly dots: Readonly<Record<TileName, Dot>>;
	readonly offer: Offer | undefined;
	readonly run: RunStand;
	/** The open step; undefined for the overview. */
	readonly step: Step | undefined;
	readonly stage: ReactNode;
	readonly low: boolean;
	readonly isTyping: boolean;
	/** The page leaves room beside the table already. */
	readonly isInset: boolean;
	readonly offline: ReactNode;
	readonly onOpen: (tile: TileName) => void;
	/** Opens a tile from the overview, where the parameters begin with the open changes. */
	readonly onCard: (tile: TileName) => void;
	readonly onGo: (shown: Shown) => void;
}) {
	const { shown, tiles, dots, offer, step, stage, low, isTyping, isInset, offline } = props;
	const { onOpen, onCard, onGo } = props;
	const m = useMobileWords();
	const [view, setView] = useKept("phone-view", (one) => (one === "board" ? "board" : "flow"));
	const [last, setLast] = useKept("phone-steps", textsOf);
	const group = groupOf(shown);
	// The step a group is opened with next time. What is no tile's isn't remembered.
	useEffect(() => {
		const step = TILE_NAMES.find((name) => name === shown);
		const of = groupOf(shown);
		if (step !== undefined && of !== undefined && last[of] !== step) setLast({ ...last, [of]: step });
	}, [shown, last, setLast]);
	const body = useRef<HTMLDivElement>(null);
	const press = (to: (typeof GROUP_NAMES)[number] | undefined) => {
		const isHere = group === to && (to === undefined || stepsOf(to).some((name) => name === shown));
		if (isHere) body.current?.scrollTo({ top: 0, behavior: "smooth" });
		else if (to === undefined) onGo("table");
		else onOpen(stepIn(to, last));
	};
	return (
		<div
			className={styles.phone}
			data-inset={isInset && !low ? "" : undefined}
			data-low={low ? "" : undefined}
			data-phone=""
			data-typing={isTyping ? "" : undefined}
		>
			<div className={styles.main}>
				{offline}
				{step !== undefined ? (
					<main className={styles.step} data-large={shown} key={shown}>
						<StepHead
							state={step.state}
							title={step.title}
							before={
								<button
									aria-label={m("back")}
									className={styles.sign}
									data-back=""
									onClick={() => onGo("table")}
									type="button"
								>
									<Sign of="back" />
								</button>
							}
						/>
						<Tabs onOpen={onOpen} run={props.run} shown={shown} titles={tiles} />
						<StepBody ref={body} step={step} />
					</main>
				) : (
					<main className={styles.home} data-home-view={view}>
						<header className={styles.homeHead}>
							<h2>{m(view)}</h2>
							<fieldset className={styles.switch}>
								<legend>{m("view")}</legend>
								{(["flow", "board"] as const).map((one) => (
									<button
										aria-pressed={view === one}
										data-home={one}
										key={one}
										onClick={() => setView(one)}
										type="button"
									>
										{m(one)}
									</button>
								))}
							</fieldset>
							<PageMenu />
						</header>
						{view === "board" ? (
							stage
						) : (
							<Flow body={body} dots={dots} offer={offer} onCard={onCard} onGo={onGo} tiles={tiles} />
						)}
					</main>
				)}
			</div>
			{/* A keyboard leaves little room: what is typed needs it more. */}
			{!isTyping && (
				<nav aria-label={m("groups")} className={styles.bar}>
					{([undefined, ...GROUP_NAMES] as const).map((one) => (
						<button
							aria-current={group === one ? "page" : undefined}
							className={one === "run" ? runMark : undefined}
							data-steps={one ?? "home"}
							key={one ?? "home"}
							onClick={() => press(one)}
							type="button"
						>
							<Sign of={one ?? "home"} />
							<span className={styles.barName}>
								{one === "run" ? (
									<RunMark run={props.run}>{m("group", one)}</RunMark>
								) : (
									m("group", one ?? "home")
								)}
							</span>
							{one !== undefined && one !== "run" && stepsOf(one).some((name) => dots[name] === "going") && (
								<i className={`${styles.dot} ${styles.barDot}`} data-dot="going" />
							)}
						</button>
					))}
				</nav>
			)}
		</div>
	);
}

/** What was kept on this device, if it is names by names. */
function textsOf(stored: unknown): Readonly<Record<string, string>> {
	const pairs = typeof stored === "object" && stored !== null ? Object.entries(stored) : [];
	return Object.fromEntries(pairs.filter((pair): pair is [string, string] => typeof pair[1] === "string"));
}

export function StepHead(props: {
	readonly title: string;
	readonly state: string;
	readonly before?: ReactNode;
	readonly after?: ReactNode;
}) {
	return (
		<header className={styles.stepHead}>
			{props.before}
			<div>
				<h2>{props.title}</h2>
				{props.state !== "" && <p>{props.state}</p>}
			</div>
			{props.after}
		</header>
	);
}

export function StepBody({ step, ref }: { readonly step: Step; readonly ref?: RefObject<HTMLDivElement | null> }) {
	return (
		<div className={styles.body} data-step-body="" data-whole={step.isWhole ? "" : undefined} ref={ref}>
			{step.body}
		</div>
	);
}

/** All steps in the order of the work, scrolled sideways. The open one comes to the middle. */
function Tabs(props: {
	readonly titles: Titles;
	readonly shown: Shown;
	readonly run: RunStand;
	readonly onOpen: (tile: TileName) => void;
}) {
	const { titles, shown, run, onOpen } = props;
	const m = useMobileWords();
	// What is no tile's is of a run.
	const near = TILE_NAMES.find((name) => name === shown) ?? "monitor";
	const tabs = useLine<HTMLElement>("steps", near, `[data-step-tab=${near}]`);
	return (
		<nav aria-label={m("steps")} className={styles.tabs} ref={tabs}>
			{TILE_NAMES.map((name) => (
				<button
					aria-current={name === shown ? "page" : undefined}
					className={name === "monitor" ? runMark : undefined}
					data-step-tab={name}
					key={name}
					onClick={() => name !== shown && onOpen(name)}
					type="button"
				>
					{name === "monitor" ? <RunMark run={run}>{titles[name].title}</RunMark> : titles[name].title}
				</button>
			))}
		</nav>
	);
}

/** Where the overview was left: coming back from a step it stands there again. */
let left = 0;

/** What a tile gets from the one above it. */
const CARRIES: Readonly<Record<TileName, string>> = {
	...{ lights: "frames", calibration: "frames", parameters: "config", monitor: "run", protocol: "run" },
	...{ statistics: "run", runs: "run", editor: "image", tools: "run", ai: "config" },
};

/** The tiles one below the other in the order of the work, each with how it stands, along a line of what flows. */
function Flow(props: {
	readonly tiles: Readonly<Record<TileName, Tile>>;
	readonly dots: Readonly<Record<TileName, Dot>>;
	readonly offer: Offer | undefined;
	readonly body: RefObject<HTMLDivElement | null>;
	readonly onCard: (tile: TileName) => void;
	readonly onGo: (shown: Shown) => void;
}) {
	const { tiles, dots, offer, body, onCard, onGo } = props;
	const [m, t] = [useMobileWords(), useWords()];
	useLayoutEffect(() => {
		const list = body.current;
		if (list === null) return;
		list.scrollTop = left;
		return () => {
			left = list.scrollTop;
		};
	}, [body]);
	return (
		<div className={styles.flow} data-flow="" ref={body}>
			{offer !== undefined && (
				<section aria-label={m("next")} className={styles.next} data-next={offer.code}>
					<h3>{m("nextTitle", offer.code, offer.run, offer.n)}</h3>
					{offer.detail !== "" && <p>{offer.detail}</p>}
					<button
						data-next-go=""
						onClick={() => (offer.code === "changes" ? onCard("parameters") : onGo(offer.to))}
						type="button"
					>
						{m("nextAction", offer.code)}
					</button>
				</section>
			)}
			<ol>
				{TILE_NAMES.map((name, at) => {
					const { title, status, glance, alert } = tiles[name];
					const dot = alert ? "bad" : dots[name];
					const below = TILE_NAMES[at + 1];
					return (
						<li data-below={below && CARRIES[below]} data-carries={CARRIES[name]} key={name}>
							<button className={styles.card} data-card={name} onClick={() => onCard(name)} type="button">
								<span className={styles.cardHead}>
									<b>{title}</b>
									<i className={styles.dot} data-dot={dot} />
									<span className={styles.hidden}>{m("dot", dot)}</span>
								</span>
								{status !== "" && !isSaidBy(glance, status) && (
									<span className={alert ? styles.alert : undefined}>{status}</span>
								)}
								<span className={styles.glance}>{glance}</span>
								<Sign of="forward" />
							</button>
						</li>
					);
				})}
			</ol>
			<p className={styles.legend}>
				{(["frames", "config", "run", "image"] as const).map((kind) => (
					<span data-carries={kind} key={kind}>
						{t(KINDS[kind])}
					</span>
				))}
			</p>
		</div>
	);
}

/** What a tile says in short often begins with the word in its head, or holds it: once is enough. */
const isSaidBy = (glance: ReactNode, status: string): boolean =>
	typeof glance === "string" && glance.toLowerCase().includes(status.toLowerCase());

const KINDS = { frames: "kindFrames", config: "kindConfig", run: "kindRun", image: "kindImage" } as const;
