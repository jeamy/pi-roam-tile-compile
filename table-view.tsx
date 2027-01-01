// The table: on a desktop the canvas with its tiles, on a phone the tiles one below the other, and on both a tile large.
import { Button } from "@earendil-works/elanor-react";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { CarriedNote, type Carrying, CarryProvider, type Exporting } from "./ai/acting-card.tsx";
import { useCarried } from "./ai/carried-store.ts";
import { SideChat } from "./ai/side.tsx";
import { AiProvider, useAiAt, useAiWords } from "./ai/state.tsx";
import { AiLarge, AiTile, aiGlance, aiLinks, aiStatus } from "./ai/tile.tsx";
import type { Connection, Device, TableKind, TileName } from "./contract.ts";
import { DeskProvider, useDesk, useDeskOf } from "./desk.tsx";
import { followOf, followWord } from "./editor/follow.tsx";
import { EditorLarge } from "./editor/large.tsx";
import { rerunOf } from "./editor/rerun.ts";
import { EditorTile, editorLinks, editorState, offerWord } from "./editor/tile.tsx";
import { useEditorWords } from "./editor/words.ts";
import { linksOf } from "./flow.ts";
import { isShaped, isUntouched } from "./grid/arranged.ts";
import { useDevice } from "./grid/device.ts";
import { startOn } from "./grid/geometry.ts";
import type { Arranging, View as StageView, Standing, Tile } from "./grid/stage.tsx";
import { messages } from "./messages.ts";
import { dotsOf, nextOf } from "./mobile/next.ts";
import type { Offer } from "./mobile/phone.tsx";
import { useIsPhone } from "./mobile/shape.ts";
import type { PreviewKind } from "./preview/model.ts";
import { PreviewLarge } from "./preview/view.tsx";
import { usePreviewWords } from "./preview/words.ts";
import { keyOf } from "./run-key.ts";
import {
	ErrorLine,
	type ThingViewProps,
	useAction,
	useMayDelete,
	useMe,
	useMessages,
	useNarrowViewport,
	useOwnView,
	useSheet,
} from "./shell/page.ts";
import styles from "./table.module.css";
import { TableFrame, type View } from "./table-frame.tsx";
import type { ExtraView, Shown } from "./table-route.ts";
import { CalibrationTile, calibrationCounts, calibrationState, calibrationWords } from "./tiles/calibration.tsx";
import { EndingNote, statusWith, useProtocolWords } from "./tiles/ending.tsx";
import { LaunchLarge } from "./tiles/launch.tsx";
import { type Launching, LaunchNote, LaunchProvider, NewRun, useLaunchWords } from "./tiles/launching.tsx";
import { LightsLarge, LightsTile } from "./tiles/lights.tsx";
import { MonitorLarge, MonitorTile } from "./tiles/monitor.tsx";
import { useLabel } from "./tiles/param.tsx";
import { ParametersLarge, ParametersTile } from "./tiles/parameters.tsx";
import { AskAgain, RunIsOver } from "./tiles/parts.tsx";
import { countsLine, ProtocolLarge, type ProtocolPart, ProtocolTile, useNewErrors } from "./tiles/protocol.tsx";
import { ResumeLarge } from "./tiles/resume.tsx";
import { type Controlling, ControlProvider, useResumeWords } from "./tiles/run-control.tsx";
import { type Choosing, Runs } from "./tiles/runs.tsx";
import { selectionOf } from "./tiles/selection.ts";
import { isEvaluated, NoMeasures, type Part, StatisticsLarge, StatisticsTile } from "./tiles/statistics.tsx";
import { ToolsLarge } from "./tools/large.tsx";
import { ToolsProvider } from "./tools/state.tsx";
import { ToolsTile, toolLinks, toolsGlance, toolsState } from "./tools/tile.tsx";
import { useToolWords } from "./tools/words.ts";
import { candidateName, clock, dayTime, runWord, toneOf, useWords } from "./words.ts";

export const TABLE_READ = [
	...([
		"address",
		"layout",
		"touchLayouts",
		"choice",
		"connection",
		"runs",
		"monitor",
		"measures",
		"comparison",
	] as const),
	...(["against", "protocol", "endings"] as const),
	...(["config", "draft", "lights", "scan", "control", "previews", "editor", "tools", "launches"] as const),
] as const;

type Props = ThingViewProps<typeof TableKind, typeof TABLE_READ, Shown>;
/** What Read lets a page call. */
export type Reading = NonNullable<Props["held"]["can"]["read"]>;
/** What Arrange lets a page call. */
export type Arranger = NonNullable<Props["held"]["can"]["arrange"]>;
/** What Manage lets a page call. */
export type Manager = NonNullable<Props["held"]["can"]["manage"]>;

/** Large views of the shown run, whose name stands beside their title. */
const OF_RUN: readonly Shown[] = ["monitor", "protocol", "statistics", "resume", "bgePreview", "hmsPreview"];

export function TableScreen({ held, route, workspace, thing }: Props) {
	const { t } = useMessages(messages);
	const {
		address,
		layout: ownLayout,
		touchLayouts,
		choice,
		connection,
		runs,
		monitor,
		measures,
		comparison,
		against,
	} = held.data;
	const { config, draft, lights, scan, protocol, endings, control, previews, editor, tools, launches } = held.data;
	const p = useProtocolWords();
	const e = useEditorWords();
	const w = useToolWords();
	const { read, arrange, manage } = held.can;
	const narrow = useNarrowViewport();
	const device = useDevice();
	const layout = device === "desktop" ? ownLayout : (touchLayouts[device] ?? startOn(device));
	const [camera, setCamera] = useState<StageView>();
	// Nobody arranged the tiles: each page puts them in order for itself, and saves nothing of it.
	const standings = useRef<Partial<Record<Device, Standing>>>({});
	const isOwn = isShaped(device) && isUntouched(device === "desktop" ? ownLayout : touchLayouts[device], device);
	standings.current[device] ??= { arranged: undefined };
	const standing = isOwn ? standings.current[device] : undefined;
	// Where tiles are and which runs are shown may be the reader's own, where nothing else may be changed.
	const mover = useOwnView(arrange);
	const moving = useAction(held);
	const picking = useAction(held);
	const shown = route.value;
	const asking = useAction(read);
	const askAgain = read && (() => void asking.overlap((ctx) => read.askAgain(ctx)));

	// The parameter the large view begins with: `""` for the open changes, undefined for the search.
	const [start, setStart] = useState<string>();
	const { go } = route;
	const [part, setPart] = useState<Part>("summary");
	const openStatistics = (at: Part) => {
		setPart(at);
		go("statistics");
	};
	// The run as its ending proves it, so that every tile has the same word for it.
	const known = monitor && { ...monitor, status: statusWith(monitor.status, protocol?.ending) };
	const stopped = protocol?.ending?.kind === "stopped";
	const openParameters = useCallback(
		(path?: string) => {
			setStart(path);
			go("parameters");
		},
		[go],
	);
	// Undefined: the errors when there are some, else the course.
	const [logPart, setLogPart] = useState<ProtocolPart>();
	const news = useNewErrors(protocol, shown === "protocol");
	const openProtocol = (part?: ProtocolPart) => {
		setLogPart(part);
		news.seen();
		go("protocol");
	};
	const openTile = (tile: TileName) => {
		if (tile === "parameters") openParameters();
		else if (tile === "protocol") openProtocol();
		// The statistics begin with their summary, however they were left.
		else if (tile === "statistics") openStatistics("summary");
		else go(tile);
	};
	const desk = useDeskOf({
		...{ config, draft, lights, scan, address, read, arrange },
		runs:
			connection.state !== "online"
				? "unknown"
				: runs.some(({ status }) => status === "running")
					? "running"
					: "none",
		open: openParameters,
	});

	const a = useAiWords();
	const ai = useAiAt(workspace, thing, desk.machine);
	// Beside a view the talk comes to it; from the table and from the AI's own view it is that view.
	// A sheet of the route, so that the phone's way back shuts it like any page over the table.
	const chat = useSheet();
	const isChatOpen = chat.isOpen("chat");
	const setChatOpen = (next: boolean) => (next ? chat.open("chat") : chat.close());
	const openAi = useCallback(() => {
		if (shown === "table" || shown === "ai") go("ai");
		else chat.open("chat");
	}, [go, shown, chat.open]);

	// What the resume is to take over stays here: going back and forth keeps it.
	// So does the card of the AI a look was opened from, until something else opens one.
	const [carried, setCarried] = useCarried(thing);
	const [selection, setSelection] = useState(() =>
		carried?.want.kind === "resume" ? selectionOf(carried.run, carried.want.from, {}) : selectionOf(""),
	);
	const resumeWords = useResumeWords();
	const previewWords = usePreviewWords();
	const [starts, setStarts] = useState(0);
	const [exporting, setExporting] = useState<Exporting>();
	const carrying: Carrying = {
		...{ runs, shown: monitor?.run ?? null, carried, drop: () => setCarried(undefined) },
		toResume: (card) => {
			setSelection(selectionOf(card.run, card.want.from, {}));
			setCarried(card);
			go("resume");
		},
		toStart: (card) => {
			setCarried(card);
			setStarts((n) => n + 1);
			go("start");
		},
		exporting,
		toExport: (next) => {
			setExporting(next);
			if (next !== undefined) go("editor");
		},
	};
	const controlling: Controlling = {
		control,
		arrange: desk.machine ? arrange : undefined,
		resumable: connection.state === "online" && monitor?.state === "ended" && monitor.phases.length > 0,
		open: ({ from, all, picked }) => {
			setCarried(undefined);
			setSelection(selectionOf(monitor === null ? "" : keyOf(monitor.run), from, all ? null : (picked ?? {})));
			go("resume");
		},
		openPreview: (kind) => go(kind === "bge" ? "bgePreview" : "hmsPreview"),
	};
	const preview = (kind: PreviewKind) => () =>
		monitor === null ? (
			nothing
		) : (
			<PreviewLarge
				key={`${kind} ${keyOf(monitor.run)}`}
				kind={kind}
				monitor={monitor}
				previews={previews}
				read={read}
			/>
		);

	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const mayDelete = useMayDelete(owner);
	const launchWords = useLaunchWords();
	const launching: Launching = {
		launches,
		arrange: desk.machine ? arrange : undefined,
		owning: owner ? arrange : undefined,
		deleting: mayDelete ? arrange : undefined,
		online: connection.state === "online",
		open: () => {
			setCarried(undefined);
			setStarts((n) => n + 1);
			go("start");
		},
	};

	const arranging = useMemo<Arranging | undefined>(
		() =>
			mover && {
				move: (tile, x, y, from) =>
					moving.overlap((ctx) => mover.move({ tile, x, y, on: device, ...(from && { from }) }, ctx)),
				fold: (tile, folded, from) =>
					void moving.overlap((ctx) => mover.fold({ tile, folded, on: device, ...(from && { from }) }, ctx)),
				tidy: (heights, size) => moving.overlap((ctx) => mover.tidy({ heights, size, on: device }, ctx)),
				error: moving.error ?? "",
			},
		[mover, device, moving],
	);
	const choosing =
		mover &&
		({
			watch: (run) => void picking.overlap((ctx) => mover.watchRun({ run }, ctx)),
			compare: (run, on) => void picking.overlap((ctx) => mover.compare({ run, on }, ctx)),
		} satisfies Choosing);

	const nothingWords = t(connection.state === "online" && runs.length === 0 ? "noRuns" : "waiting");
	const nothing = <p className={styles.quiet}>{nothingWords}</p>;
	const noRun = (
		<>
			{nothing}
			<NewRun />
			<LaunchNote monitor={null} />
		</>
	);
	const runsTile = (large: boolean) => (
		<>
			{runs.length === 0 ? (
				nothing
			) : (
				<Runs
					choice={choice}
					choosing={choosing}
					endings={endings}
					large={large}
					monitor={monitor}
					onAll={() => route.go("runs")}
					onCompare={() => openStatistics("comparison")}
					runs={runs}
				/>
			)}
			<ErrorLine text={picking.error} />
		</>
	);
	const selected = measures?.selected ?? null;
	const deviating = desk.deviations?.length ?? 0;
	const edits = Object.keys(draft.edits).length;
	const follow = followOf(editor, monitor);
	const rerun = rerunOf(monitor, protocol, control.resume);
	const editorWord = followWord(e, editor, monitor) ?? (offerWord(e, editor) || editorState(e, editor));
	const tiles: Readonly<Record<TileName, Tile>> = {
		lights: {
			title: t("lights"),
			status: desk.found === null ? "" : t("framesCount", t("number", desk.found.frames, 0)),
			glance: [lights.object, lights.input].filter(Boolean).join(", ") || t("noInput"),
			body: (
				<OnlyShown>
					<LightsTile onOpen={() => go("lights")} />
				</OnlyShown>
			),
		},
		calibration: {
			title: t("calibration"),
			status: desk.params.length === 0 ? "" : calibrationState(t, desk),
			glance: calibrationWords(t, desk),
			body: (
				<OnlyShown>
					<CalibrationTile />
				</OnlyShown>
			),
		},
		parameters: {
			title: t("parameters"),
			status: desk.params.length === 0 ? "" : t("changesCount", edits),
			glance: edits === 0 ? t("noChanges") : <ChangedNames />,
			body: (
				<OnlyShown>
					<ParametersTile onSearch={() => openParameters()} />
				</OnlyShown>
			),
		},
		monitor: {
			title: t("monitor"),
			status: known === null ? "" : runWord(t, known),
			busy: known?.status === "running",
			glance:
				monitor === null ? (
					nothingWords
				) : protocol?.ending ? (
					<>
						{monitor.run.name}
						<br />
						<EndingNote ending={protocol.ending} />
					</>
				) : selected === null ? (
					monitor.run.name
				) : (
					`${monitor.run.name}, ${candidateName(t, selected)} ${t("chosen")}`
				),
			body:
				monitor === null ? (
					noRun
				) : (
					<>
						<MonitorTile ending={protocol?.ending ?? null} monitor={monitor} />
						{deviating > 0 && (
							<p className={styles.deviates} data-deviates="">
								{t("deviates", deviating)} {t("deviatesWhen")}
							</p>
						)}
					</>
				),
		},
		protocol: {
			title: t("protocol"),
			status: protocol === null ? "" : news.n > 0 ? p("newErrors", news.n) : countsLine(p, protocol),
			alert: news.n > 0,
			glance:
				protocol === null || monitor === null ? (
					nothingWords
				) : protocol.ending !== null ? (
					<EndingNote ending={protocol.ending} />
				) : (
					`${countsLine(p, protocol)}, ${runWord(t, monitor)}`
				),
			body:
				monitor === null ? (
					nothing
				) : protocol === null ? (
					<p className={styles.quiet}>{p("notRead")}</p>
				) : (
					<ProtocolTile monitor={monitor} onOpen={openProtocol} protocol={protocol} />
				),
		},
		runs: {
			title: t("runs"),
			status: runs.length === 0 ? "" : t("runsCount", runs.length),
			glance: runs[0] === undefined ? nothingWords : `${runs[0].name}, ${dayTime(runs[0].modified)}`,
			body: runsTile(false),
		},
		statistics: {
			title: t("statistics"),
			status: isEvaluated(monitor, measures) ? t("evaluated") : "",
			glance: measures === null ? t("noMeasures") : <Glance measures={measures} />,
			body:
				measures === null || known === null ? (
					<NoMeasures />
				) : (
					<StatisticsTile
						against={against}
						measures={measures}
						monitor={known}
						onOpen={() => openStatistics("summary")}
						stopped={stopped}
					/>
				),
		},
		editor: {
			title: t("editor"),
			status: editorWord,
			alert: editor.phase === "conflict" && follow === "own",
			glance: [(monitor?.run ?? editor.run)?.name, editorWord].filter(Boolean).join(", "),
			body: (
				<EditorTile
					arrange={arrange}
					editor={editor}
					monitor={monitor}
					online={connection.state === "online"}
					onOpen={() => go("editor")}
					rerun={rerun}
					read={read}
				/>
			),
		},
		tools: {
			title: t("tools"),
			status: toolsState(t, w, tools),
			glance: toolsGlance(w, tools),
			body: <ToolsTile onOpen={() => go("tools")} />,
		},
		ai: {
			title: t("ai"),
			status: aiStatus(a, ai),
			glance: aiGlance(a, ai),
			body: ai.refused ? <p className={styles.quiet}>{a("onlyAdmin")}</p> : <AiTile onOpen={openAi} />,
		},
	};
	const large: Readonly<Record<TileName, () => ReactNode>> = {
		lights: () => <LightsLarge />,
		calibration: () => (
			<div className={styles.narrowed}>
				<CalibrationTile />
			</div>
		),
		parameters: () => <ParametersLarge start={start} />,
		monitor: () =>
			monitor === null ? (
				noRun
			) : (
				<MonitorLarge
					measures={measures}
					monitor={monitor}
					onProtocol={() => openProtocol()}
					online={connection.state === "online"}
					protocol={protocol}
					read={read}
				/>
			),
		protocol: () =>
			monitor === null ? (
				nothing
			) : protocol === null ? (
				<p className={styles.quiet}>{p("notRead")}</p>
			) : (
				<ProtocolLarge
					monitor={monitor}
					onPart={setLogPart}
					part={
						logPart ??
						(protocol.errorCount > 0
							? "errors"
							: // A phone shows one part at a time: what asks for a look comes first.
								narrow && protocol.warningCount > 0
								? "warnings"
								: "course")
					}
					protocol={protocol}
					read={read}
				/>
			),
		runs: () => runsTile(true),
		statistics: () => (
			<StatisticsLarge
				against={against}
				comparison={comparison}
				measures={measures}
				monitor={known}
				onPart={setPart}
				online={connection.state === "online"}
				part={part}
				read={read}
				stopped={stopped}
			/>
		),
		editor: () => (
			<EditorLarge
				arrange={arrange}
				editor={editor}
				monitor={monitor}
				online={connection.state === "online"}
				read={read}
				rerun={rerun}
			/>
		),
		tools: () => <ToolsLarge />,
		ai: () => (ai.refused ? <p className={styles.quiet}>{a("onlyAdmin")}</p> : <AiLarge table={thing} />),
	};

	const views: Readonly<Record<ExtraView, View>> = {
		resume: {
			title: resumeWords("resume"),
			body: () =>
				monitor === null ? (
					nothing
				) : carried?.want.kind === "resume" && selection.run !== keyOf(monitor.run) ? (
					// The card's run is on its way to the table, or someone chose another one since.
					<>
						<p className={styles.quiet} data-carried-other="">
							{a("carriedOther", monitor.run.name)}
						</p>
						<CarriedNote carried={carried} />
					</>
				) : (
					<ResumeLarge
						key={keyOf(monitor.run)}
						monitor={monitor}
						onSelect={setSelection}
						onStarted={() => go("monitor")}
						selection={selection.run === keyOf(monitor.run) ? selection : selectionOf(keyOf(monitor.run))}
					/>
				),
		},
		start: {
			title: launchWords("title"),
			body: () => <LaunchLarge key={starts} onLights={() => go("lights")} onStarted={() => go("monitor")} />,
		},
		bgePreview: { title: previewWords("title", "bge"), body: preview("bge") },
		hmsPreview: { title: previewWords("title", "hms"), body: preview("hms") },
	};
	/** Whose large view names the run it is of; what isn't here is of no run, or of the one shown. */
	const runName =
		shown === "editor"
			? (monitor?.run ?? editor.run)?.name
			: OF_RUN.some((view) => view === shown)
				? monitor?.run.name
				: undefined;

	const online = connection.state === "online";
	const dots = dotsOf({
		...{ input: lights.input, scan: scan.state, foundAt: desk.found?.at ?? "", edits },
		...calibrationCounts(desk),
		run: known === null ? undefined : toneOf(known.status),
		...{ errors: protocol?.errorCount ?? 0, warnings: protocol?.warningCount ?? 0, hasLog: protocol !== null },
		...{ hasMeasures: isEvaluated(monitor, measures), hasRuns: runs.length > 0, isRunning: desk.runs === "running" },
		editor:
			monitor?.state === "live"
				? "going"
				: follow !== "own"
					? follow === "ready"
						? "good"
						: "quiet"
					: editor.phase === "conflict"
						? "bad"
						: editor.phase === "open"
							? "going"
							: "quiet",
		isToolGoing: toolsState(t, w, tools) !== "",
		isAnswering: ai.brief?.going === true,
	});
	const next = nextOf({
		connection: connection.state,
		isRead: desk.params.length > 0 && (monitor === null || monitor.state !== "reading"),
		may: arrange === undefined ? "read" : desk.machine ? "start" : "edit",
		...{ input: lights.input, scan: scan.state, foundAt: desk.found?.at ?? "", edits, monitor: known },
		isSent: [launches.launch?.state, control.resume?.state].some(
			(state) => state === "sending" || state === "unclear",
		),
		ending: protocol?.ending?.kind ?? null,
	});
	const offer: Offer | undefined = next && {
		...{ ...next, run: known?.run.name ?? "", n: edits },
		detail:
			next.code === "live" && known !== null
				? [known.phase, t("percent", known.progress)].filter(Boolean).join(", ")
				: next.code === "ready" && desk.found !== null
					? t("framesCount", t("number", desk.found.frames, 0))
					: "",
	};
	const frame = (
		<TableFrame
			arranging={arranging}
			camera={camera}
			connection={connection}
			device={device}
			large={large}
			links={linksOf(t, p, { measures, monitor, comparison, connection, protocol }, desk, [
				...editorLinks(e, monitor, online),
				...aiLinks(a, ai),
				...toolLinks(w, monitor, online),
			])}
			dots={dots}
			layout={layout}
			narrow={narrow}
			offer={offer}
			offline={<Offline address={address} connection={connection} read={read} />}
			onCamera={setCamera}
			onCard={(name) => (name === "parameters" ? openParameters("") : openTile(name))}
			onGo={(to) => (to === "start" ? launching.open() : to === "statistics" ? openStatistics("summary") : go(to))}
			onOpen={openTile}
			onTable={() => go("table")}
			chat={
				ai.where === undefined
					? undefined
					: {
							label: a("chat"),
							isOpen: isChatOpen,
							set: setChatOpen,
							body: (isDesk) => <SideChat isDesk={isDesk} onClose={() => setChatOpen(false)} table={thing} />,
						}
			}
			runName={runName}
			runPart={monitor?.state === "live" ? monitor.progress : undefined}
			said={news.n > 0 ? p("newErrors", news.n) : ""}
			shown={shown}
			standing={standing}
			tiles={tiles}
			views={views}
		/>
	);
	const isOver = monitor?.state === "ended" && measures?.afterEnd === true;
	const act = desk.machine ? arrange : undefined;
	const using = { tools, address, monitor, read, edit: arrange, act, manage };
	// What the tiles share, the outermost first: one line each.
	const around: readonly ((inside: ReactNode) => ReactNode)[] = [
		(inside) => <DeskProvider desk={desk}>{inside}</DeskProvider>,
		(inside) => <ControlProvider value={controlling}>{inside}</ControlProvider>,
		(inside) => <LaunchProvider value={launching}>{inside}</LaunchProvider>,
		(inside) => <ToolsProvider value={using}>{inside}</ToolsProvider>,
		(inside) => (
			<AiProvider at={ai} backend={address} onOpen={openAi}>
				{inside}
			</AiProvider>
		),
		(inside) => <CarryProvider value={carrying}>{inside}</CarryProvider>,
		(inside) => <AskAgain value={askAgain}>{inside}</AskAgain>,
		(inside) => <RunIsOver value={isOver}>{inside}</RunIsOver>,
	];
	return around.reduceRight<ReactNode>((inside, wrap) => wrap(inside), frame);
}

/** On a phone a tile tells its values, and its step changes them: a finger that moves the canvas must set nothing. */
function OnlyShown({ children }: { readonly children: ReactNode }) {
	const desk = useDesk();
	const isPhone = useIsPhone();
	return isPhone ? <DeskProvider desk={{ ...desk, doing: undefined }}>{children}</DeskProvider> : children;
}

/** The names of the changed parameters. */
function ChangedNames() {
	const label = useLabel();
	return Object.keys(useDesk().draft.edits).map(label).join(", ");
}

function Glance({
	measures: { starWidth, framesUsed, framesTotal },
}: {
	readonly measures: NonNullable<Props["held"]["data"]["measures"]>;
}) {
	const t = useWords();
	const words = [
		starWidth === null ? "" : `FWHM ${t("px", t("number", starWidth, 2))}`,
		framesUsed === null || framesTotal === null
			? ""
			: `${t("ofFrames", t("number", framesUsed, 0), t("number", framesTotal, 0))} Frames`,
	].filter(Boolean);
	return words.length === 0 ? t("noMeasures") : words.join(", ");
}

/** Says that the backend doesn't answer, from when what is shown is, and when it is tried again. */
function Offline(props: {
	readonly connection: Connection;
	readonly address: string;
	readonly read: Reading | undefined;
}) {
	const { connection, address, read } = props;
	const { state, problem, seenAt, nextAt } = connection;
	const t = useWords();
	const action = useAction(read);
	if (state !== "offline") return null;
	const why = {
		timeout: "problemTimeout",
		badAnswer: "problemAnswer",
		refused: "problemRefused",
		tooLarge: "problemTooLarge",
		badDefault: "problemDefault",
	} as const;
	const key = problem in why ? why[problem as keyof typeof why] : "offlineAt";
	return (
		<div className={styles.offline} data-offline="">
			<output>
				<b>{t("offline")}.</b> {key === "problemDefault" ? t(key) : t(key, address)}{" "}
				{key === "offlineAt" && t("startIt")} {seenAt !== "" && t("asOf", clock(seenAt))}{" "}
				{nextAt !== "" && t("nextTry", clock(nextAt))}
			</output>
			{read !== undefined && key !== "problemDefault" && (
				<Button hierarchy="secondary" onClick={() => action.overlap((ctx) => read.askAgain(ctx))}>
					{t("tryNow")}
				</Button>
			)}
		</div>
	);
}
