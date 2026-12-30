// The table: on a desktop the canvas with its tiles, on a phone the tiles one below the other, and on both a tile large.
import { Button } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	type ThingViewProps,
	useAction,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import type { Connection, TableKind, TileName } from "./contract.ts";
import { DeskProvider, useDesk, useDeskOf } from "./desk.tsx";
import { linksOf } from "./flow.ts";
import { type Camera, TILE_NAMES } from "./grid/geometry.ts";
import { type Arranging, Stage, type Tile } from "./grid/stage.tsx";
import { messages } from "./messages.ts";
import styles from "./table.module.css";
import type { Shown } from "./table-route.ts";
import { CalibrationTile, calibrationState, calibrationWords } from "./tiles/calibration.tsx";
import { EndingNote, statusWith, useProtocolWords } from "./tiles/ending.tsx";
import { LightsLarge, LightsTile } from "./tiles/lights.tsx";
import { MonitorLarge, MonitorTile } from "./tiles/monitor.tsx";
import { useLabel } from "./tiles/param.tsx";
import { ParametersLarge, ParametersTile } from "./tiles/parameters.tsx";
import { AskAgain, RunIsOver } from "./tiles/parts.tsx";
import { countsLine, ProtocolLarge, type ProtocolPart, ProtocolTile, useNewErrors } from "./tiles/protocol.tsx";
import { type Choosing, Runs } from "./tiles/runs.tsx";
import { isEvaluated, NoMeasures, type Part, StatisticsLarge, StatisticsTile } from "./tiles/statistics.tsx";
import { candidateName, clock, dayTime, runWord, useWords } from "./words.ts";

export const TABLE_READ = [
	...(["address", "layout", "choice", "connection", "runs", "monitor", "measures", "comparison"] as const),
	...(["against", "protocol", "endings"] as const),
	...(["config", "draft", "lights", "scan"] as const),
] as const;

type Props = ThingViewProps<typeof TableKind, typeof TABLE_READ, Shown>;
/** What Read lets a page call. */
export type Reading = NonNullable<Props["held"]["can"]["read"]>;
/** What Arrange lets a page call. */
export type Arranger = NonNullable<Props["held"]["can"]["arrange"]>;

/** The tiles in the order of the work: the phone's. */
const ORDER: readonly TileName[] = TILE_NAMES;

export function TableScreen({ held, route }: Props) {
	const { t } = useMessages(messages);
	const { address, layout, choice, connection, runs, monitor, measures, comparison, against } = held.data;
	const { config, draft, lights, scan, protocol, endings } = held.data;
	const p = useProtocolWords();
	const { read, arrange } = held.can;
	const narrow = useNarrowViewport();
	const [camera, setCamera] = useState<Camera>();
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

	const arranging = useMemo<Arranging | undefined>(
		() =>
			arrange && {
				move: (tile, x, y) => moving.overlap((ctx) => arrange.move({ tile, x, y }, ctx)),
				fold: (tile, folded) => void moving.overlap((ctx) => arrange.fold({ tile, folded }, ctx)),
				tidy: () => moving.overlap((ctx) => arrange.tidy(ctx)),
				error: moving.error ?? "",
			},
		[arrange, moving],
	);
	const choosing =
		arrange &&
		({
			watch: (run) => void picking.overlap((ctx) => arrange.watchRun({ run }, ctx)),
			compare: (run, on) => void picking.overlap((ctx) => arrange.compare({ run, on }, ctx)),
		} satisfies Choosing);

	const nothingWords = t(connection.state === "online" && runs.length === 0 ? "noRuns" : "waiting");
	const nothing = <p className={styles.quiet}>{nothingWords}</p>;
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
	const tiles: Readonly<Record<TileName, Tile>> = {
		lights: {
			title: t("lights"),
			status: desk.found === null ? "" : t("framesCount", t("number", desk.found.frames, 0)),
			glance: [lights.object, lights.input].filter(Boolean).join(", ") || t("noInput"),
			body: <LightsTile />,
		},
		calibration: {
			title: t("calibration"),
			status: desk.params.length === 0 ? "" : calibrationState(t, desk),
			glance: calibrationWords(t, desk),
			body: <CalibrationTile />,
		},
		parameters: {
			title: t("parameters"),
			status: desk.params.length === 0 ? "" : t("changesCount", edits),
			glance: edits === 0 ? t("noChanges") : <ChangedNames />,
			body: <ParametersTile onSearch={() => openParameters()} />,
		},
		monitor: {
			title: t("monitor"),
			status: known === null ? "" : runWord(t, known),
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
					nothing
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
				nothing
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
					part={logPart ?? (protocol.errorCount > 0 ? "errors" : "course")}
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
	};

	return (
		<DeskProvider desk={desk}>
			<AskAgain value={askAgain}>
				<RunIsOver value={monitor?.state === "ended" && measures?.afterEnd === true}>
					<div className={styles.table} data-tile-compile="">
						{!narrow && (
							<nav aria-label={t("views")} className={styles.bar}>
								{(["table", ...TILE_NAMES] as const).map((view) => (
									<button
										aria-current={view === shown ? "page" : undefined}
										key={view}
										data-view={view}
										onClick={() => {
											if (view === "table") {
												if (view !== shown) go(view);
											} else if (view === "parameters" || view !== shown) openTile(view);
										}}
										type="button"
									>
										{t(view)}
									</button>
								))}
								<ConnectionWord connection={connection} />
							</nav>
						)}
						<Offline address={address} connection={connection} read={read} />
						<output className={styles.said} data-new-errors="">
							{news.n > 0 && p("newErrors", news.n)}
						</output>
						{shown !== "table" ? (
							<main className={styles.large} data-large={shown} key={shown}>
								<header>
									<h2>{t(shown)}</h2>
									{(shown === "monitor" || shown === "protocol" || shown === "statistics") && (
										<span className={styles.quiet}>{monitor?.run.name}</span>
									)}
									<Button hierarchy="secondary" onClick={() => route.go("table")}>
										{t("back")}
									</Button>
								</header>
								{large[shown]()}
							</main>
						) : narrow ? (
							<div className={styles.phone}>
								{ORDER.map((name, at) => (
									<button
										className={styles.card}
										data-carries={at > 0 ? CARRIES[name] : undefined}
										key={name}
										data-card={name}
										onClick={() => (name === "parameters" ? openParameters("") : openTile(name))}
										type="button"
									>
										<span className={styles.cardHead}>
											<b>{tiles[name].title}</b>
											<span className={tiles[name].alert ? styles.alert : styles.quiet}>
												{tiles[name].status}
											</span>
										</span>
										<span className={styles.glance}>{tiles[name].glance}</span>
									</button>
								))}
							</div>
						) : (
							<Stage
								arranging={arranging}
								camera={camera}
								layout={layout}
								links={linksOf(t, p, { measures, monitor, comparison, connection, protocol }, desk)}
								onCamera={setCamera}
								onOpen={openTile}
								tiles={tiles}
							/>
						)}
					</div>
				</RunIsOver>
			</AskAgain>
		</DeskProvider>
	);
}

/** The names of the changed parameters. */
function ChangedNames() {
	const label = useLabel();
	return Object.keys(useDesk().draft.edits).map(label).join(", ");
}

/** What a tile on the phone gets from the one above it. */
const CARRIES: Readonly<Record<TileName, string>> = {
	lights: "frames",
	calibration: "frames",
	parameters: "config",
	monitor: "config",
	protocol: "run",
	statistics: "run",
	runs: "run",
};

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

function ConnectionWord({ connection: { state } }: { readonly connection: Connection }) {
	const t = useWords();
	return (
		<span className={styles.connection} data-state={state}>
			<i aria-hidden="true" />
			{t(state)}
		</span>
	);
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
