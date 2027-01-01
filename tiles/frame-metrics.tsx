// Each frame's measures, one curve below the other with one pointer over all: by mouse, touch, keys or number.
import { Button } from "@earendil-works/elanor-react";
import {
	createContext,
	type KeyboardEvent,
	memo,
	type PointerEvent,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useAiWords } from "../ai/state.tsx";
import { AskAi } from "../ai/tile.tsx";
import { atCeiling, FWHM_CEILING, FWHM_UNSURE } from "../checks.ts";
import type { FrameValues, Measures, RunRef } from "../contract.ts";
import { useIsTouched } from "../mobile/shape.ts";
import { useAction } from "../shell/page.ts";
import type { Reading } from "../table-view.tsx";
import { useWords } from "../words.ts";
import { heightOf, lineOf, rangeOf, stretchesOf } from "./course.ts";
import { NotYet } from "./parts.tsx";
import { frameWord, lostGroups } from "./reasons.ts";
import styles from "./statistics.module.css";
import shared from "./tiles.module.css";

type Column = "fwhm" | "background" | "stars" | "correlation" | "weight";
const CURVES = [
	{ of: "fwhm", title: "frameFwhm", look: "run" },
	{ of: "background", title: "frameBackground", look: "config" },
	{ of: "stars", title: "frameStars", look: "plain", log: true },
	{ of: "correlation", title: "frameCorrelation", look: "frames", most: 1 },
	{ of: "weight", title: "frameWeight", look: "run" },
] as const satisfies readonly { of: Column; title: string; look: string; log?: true; most?: number }[];

/** The frame the pointer is at, for what is drawn beside it in each curve; none where a mouse points, which hides nothing. */
const Under = createContext<number | undefined>(undefined);

const [WIDTH, HEIGHT] = [1000, 74];
/** How far the page keys go. */
const PAGE = 25;

export function FrameMetrics({ measures, read }: { readonly measures: Measures; readonly read: Reading | undefined }) {
	const t = useWords();
	const { values, failed, again } = useFrames(read, measures.framesKey);
	if (measures.framesKey === "") {
		return (
			<p>
				<NotYet />
			</p>
		);
	}
	if (values !== undefined && values.fwhm.length > 0)
		return <Curves key={values.fwhm.length} run={measures.run} values={values} />;
	if (!failed) return <output>{t("framesReading")}</output>;
	return (
		<p>
			{t("framesFailed")}{" "}
			<Button hierarchy="secondary" onClick={again}>
				{t("again")}
			</Button>
		</p>
	);
}

/** The frames' values, asked for again when the run has others: too many to be told to everyone at the table. */
function useFrames(read: Reading | undefined, key: string) {
	const { overlap } = useAction(read);
	const [values, setValues] = useState<FrameValues>();
	const [failed, setFailed] = useState(false);
	const [tried, setTried] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a try is another ask
	useEffect(() => {
		if (read === undefined || key === "") return;
		let over = false;
		setFailed(false);
		void overlap((ctx) => read.frames(ctx)).then((result) => {
			if (over) return;
			if (result.kind === "done") setValues(result.value);
			else setFailed(true);
		});
		return () => {
			over = true;
		};
	}, [read, key, tried, overlap]);
	return { values, failed, again: () => setTried((n) => n + 1) };
}

/** The frame's values go along as words: the backend has no reference for a single frame. */
function AskFrame(props: {
	readonly run: RunRef;
	readonly values: FrameValues;
	readonly at: number;
	readonly state: string;
}) {
	const { run, values, at, state } = props;
	const t = useWords();
	const a = useAiWords();
	const { id, dir } = run;
	const list = CURVES.map(({ of, title }) => `${t(title)}: ${valueText(t, of, values[of][at] ?? null)}`);
	return (
		<AskAi
			subject={{ kind: "run", run: { id, dir } }}
			text={[a("textFrame", at + 1, id), ...list, state].join("\n")}
			title={t("frame", at + 1)}
		/>
	);
}

function Curves({ values, run }: { readonly values: FrameValues; readonly run: RunRef }) {
	const t = useWords();
	const count = values.fwhm.length;
	const lost = lostGroups(values.groups);
	const left = lost.reduce((sum, group) => sum + group.count, 0);
	const [chosen, choose] = useState(() => (lost.length === 0 ? 0 : Math.min(...lost.map(({ first }) => first)) - 1));
	const at = Math.min(chosen, count - 1);
	const group = values.groups[values.group[at] ?? -1];
	const goTo = (to: number) => choose(Math.max(0, Math.min(count - 1, to)));
	const state =
		group === undefined
			? t("frameUnknown")
			: group.used
				? frameWord(t, group)
				: `${t("frameLost")}: ${frameWord(t, group)}`;

	const ceiling = atCeiling(values.fwhm[at]) ? t("frameCeiling") : "";
	const pointed = (event: PointerEvent<HTMLElement>) => {
		const { left, width } = event.currentTarget.getBoundingClientRect();
		goTo(Math.floor(((event.clientX - left) / width) * count));
	};
	const isTouched = useIsTouched();
	const pointing = useRef(false);
	const letGo = () => {
		pointing.current = false;
	};
	const pressed = (event: KeyboardEvent) => {
		const by = event.shiftKey ? 10 : 1;
		const to = {
			...{ ArrowLeft: at - by, ArrowDown: at - by, ArrowRight: at + by, ArrowUp: at + by },
			...{ PageUp: at - PAGE, PageDown: at + PAGE, Home: 0, End: count - 1 },
		}[event.key];
		if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
		event.preventDefault();
		goTo(to);
	};
	return (
		<>
			<p className={shared.quiet}>
				{values.group.length === 0
					? t("framesCount", t("number", count, 0))
					: t("framesSummary", count, count - left, left)}{" "}
				{t("framesHow")}
			</p>
			<div className={styles.readout} data-readout="">
				<div>
					<span className={shared.quiet}>{t("frameNumber")}</span>
					<span className={styles.stepper}>
						<Button
							aria-label={t("frameBefore")}
							density="compact"
							hierarchy="secondary"
							onClick={() => goTo(at - 1)}
						>
							‹
						</Button>
						<FrameField at={at} count={count} onGo={goTo} />
						<Button
							aria-label={t("frameNext")}
							density="compact"
							hierarchy="secondary"
							onClick={() => goTo(at + 1)}
						>
							›
						</Button>
					</span>
				</div>
				{CURVES.map(({ of, title }) => (
					<span key={of}>
						<span className={shared.quiet}>{t(title)}</span>
						<b data-value={of}>{valueText(t, of, values[of][at] ?? null)}</b>
					</span>
				))}
				<span className={styles.state} data-frame-state={group?.used === false ? "lost" : "used"}>
					{state}
					{ceiling !== "" && <span className={styles.ceiling}>{ceiling}</span>}
				</span>
				<AskFrame at={at} run={run} state={state} values={values} />
			</div>
			<div className={styles.timeline}>
				<Under.Provider value={isTouched ? at : undefined}>
					<Drawn values={values} />
				</Under.Provider>
				<i
					aria-hidden="true"
					className={styles.cursor}
					style={{ insetInlineStart: `${((at + 0.5) / count) * 100}%` }}
				/>
				{/* A slider of the browser's lies unseen over the curves: it takes a screen reader's steps too, and a page
				    leaves a finger's sideways drag to it. Where the pointer is counts, not where its own thumb would be. */}
				<input
					aria-label={t("frames")}
					aria-valuetext={`${t("frame", at + 1)}, FWHM ${valueText(t, "fwhm", values.fwhm[at] ?? null)}, ${[ceiling, state].filter(Boolean).join(", ")}`}
					data-timeline=""
					max={count}
					min={1}
					onChange={(event) => {
						if (!pointing.current) goTo(Number(event.currentTarget.value) - 1);
					}}
					onKeyDown={pressed}
					onLostPointerCapture={letGo}
					onPointerCancel={letGo}
					onPointerDown={(event) => {
						pointing.current = true;
						pointed(event);
					}}
					onPointerMove={pointed}
					onPointerUp={letGo}
					type="range"
					value={at + 1}
				/>
			</div>
			<div className={styles.ends}>
				<span>{t("frame", 1)}</span>
				{left > 0 && (
					<span>
						<i aria-hidden="true" className={styles.key} /> {t("framesLost", left)}
					</span>
				)}
				<span>{t("frame", count)}</span>
			</div>
		</>
	);
}

/** The frame's number, to be typed: taken with Enter or as the field is left. */
function FrameField(props: { readonly at: number; readonly count: number; readonly onGo: (at: number) => void }) {
	const { at, count, onGo } = props;
	const t = useWords();
	const [typed, setTyped] = useState<string>();
	const take = () => {
		const number = Number(typed);
		if (typed !== undefined && typed.trim() !== "" && Number.isInteger(number)) onGo(number - 1);
		setTyped(undefined);
	};
	return (
		<input
			aria-label={t("frameNumber")}
			data-frame-number=""
			inputMode="numeric"
			max={count}
			min={1}
			onBlur={take}
			onChange={(event) => setTyped(event.currentTarget.value)}
			onKeyDown={(event) => event.key === "Enter" && take()}
			value={typed ?? at + 1}
		/>
	);
}

function valueText(t: ReturnType<typeof useWords>, of: Column, value: number | null): string {
	if (value === null) return t("notMeasured");
	// A small value keeps its digits: measured as 0.004, it is not 0.
	const text = t("number", value, of === "stars" ? 0 : Math.abs(value) < 0.1 ? 4 : 2);
	return of === "fwhm" ? t("px", text) : text;
}

/** A curve's value where the finger is, beside it: the finger hides the place, and the numbers above may be out of sight. */
function ValueUnder({ of, values }: { readonly of: Column; readonly values: FrameValues }) {
	const t = useWords();
	const at = useContext(Under);
	if (at === undefined) return null;
	const part = (at + 0.5) / values.fwhm.length;
	const side = part > 0.5 ? { insetInlineEnd: `${(1 - part) * 100}%` } : { insetInlineStart: `${part * 100}%` };
	return (
		<span aria-hidden="true" className={styles.under} data-under={of} style={side}>
			{of === "fwhm" && <small>{t("frame", at + 1)}</small>}
			{valueText(t, of, values[of][at] ?? null)}
		</span>
	);
}

/** The curves alone: drawn once, however the pointer moves. */
const Drawn = memo(function Drawn({ values }: { readonly values: FrameValues }) {
	const t = useWords();
	const count = values.fwhm.length;
	const lost = useMemo(
		() => stretchesOf(values.group.length, (at) => values.groups[values.group[at]!]?.used === false),
		[values],
	);
	return CURVES.map((curve) => {
		const { of, title, look } = curve;
		const log = "log" in curve;
		const range = rangeOf(values[of], "most" in curve ? curve.most : undefined);
		const ceiling = of === "fwhm" && values.fwhm.some(atCeiling) && range !== null && range.high >= FWHM_UNSURE;
		return (
			<div className={styles.curve} key={of}>
				<div>
					<span>
						{t(title)}
						{log && ` ${t("logScale")}`}
					</span>
					{range !== null && (
						<span>
							{t("range", valueText(t, of, range.low), valueText(t, of, range.high))}
							{range.cut && ` ${t("rangeCut")}`}
						</span>
					)}
				</div>
				{range === null ? (
					<p>
						<NotYet />
					</p>
				) : (
					<div className={styles.plot}>
						<svg aria-hidden="true" data-curve={of} preserveAspectRatio="none" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
							{lost.map(([from, to]) => (
								<rect
									height={HEIGHT}
									key={from}
									width={((to - from + 1) / count) * WIDTH}
									x={(from / count) * WIDTH}
									y={0}
								/>
							))}
							{ceiling && (
								<path
									d={`M0 ${heightOf(FWHM_UNSURE, range, HEIGHT).toFixed(1)}H${WIDTH}`}
									data-ceiling=""
									data-look="ceiling"
								/>
							)}
							<path d={lineOf(values[of], range, WIDTH, HEIGHT, log)} data-look={look} />
						</svg>
						<ValueUnder of={of} values={values} />
					</div>
				)}
				{of === "fwhm" && range !== null && (
					<p className={shared.quiet}>
						{ceiling && `${t("ceilingLine", t("number", FWHM_UNSURE, 1), t("number", FWHM_CEILING, 1))} `}
						{t("frameFwhmHelp")}
					</p>
				)}
			</div>
		);
	});
});
