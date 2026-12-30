// The table: on a desktop the canvas with its tiles, on a phone the tiles one below the other, and on both a tile large.
import { Button } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	type ThingViewProps,
	useAction,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import type { Connection, TableKind, TileName } from "./contract.ts";
import { linksOf } from "./flow.ts";
import type { Camera } from "./grid/geometry.ts";
import { type Arranging, Stage, type Tile } from "./grid/stage.tsx";
import { messages } from "./messages.ts";
import styles from "./table.module.css";
import type { Shown } from "./table-route.ts";
import { MonitorLarge, MonitorTile } from "./tiles/monitor.tsx";
import { AskAgain, RunIsOver } from "./tiles/parts.tsx";
import { type Choosing, Runs } from "./tiles/runs.tsx";
import { NoMeasures, StatisticsLarge, StatisticsTile } from "./tiles/statistics.tsx";
import { candidateName, clock, dayTime, runWord, useWords } from "./words.ts";

export const TABLE_READ = [
	...(["address", "layout", "choice", "connection", "runs", "monitor", "measures", "comparison"] as const),
] as const;

type Props = ThingViewProps<typeof TableKind, typeof TABLE_READ, Shown>;
/** What Read lets a page call. */
export type Reading = NonNullable<Props["held"]["can"]["read"]>;

/** The tiles in the order of the work: the phone's. */
const ORDER: readonly TileName[] = ["monitor", "statistics", "runs"];

export function TableScreen({ held, route }: Props) {
	const { t } = useMessages(messages);
	const { address, layout, choice, connection, runs, monitor, measures, comparison } = held.data;
	const { read, arrange } = held.can;
	const narrow = useNarrowViewport();
	const [camera, setCamera] = useState<Camera>();
	const moving = useAction(held);
	const picking = useAction(held);
	const shown = route.value;
	const asking = useAction(read);
	const askAgain = read && (() => void asking.overlap((ctx) => read.askAgain(ctx)));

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
					large={large}
					monitor={monitor}
					onAll={() => route.go("runs")}
					onCompare={() => route.go("statistics")}
					runs={runs}
				/>
			)}
			<ErrorLine text={picking.error} />
		</>
	);
	const selected = measures?.selected ?? null;
	const tiles: Readonly<Record<TileName, Tile>> = {
		monitor: {
			title: t("monitor"),
			status: monitor === null ? "" : runWord(t, monitor),
			glance:
				monitor === null
					? nothingWords
					: selected === null
						? monitor.run.name
						: `${monitor.run.name}, ${candidateName(t, selected)} ${t("chosen")}`,
			body: monitor === null ? nothing : <MonitorTile monitor={monitor} />,
		},
		runs: {
			title: t("runs"),
			status: runs.length === 0 ? "" : t("runsCount", runs.length),
			glance: runs[0] === undefined ? nothingWords : `${runs[0].name}, ${dayTime(runs[0].modified)}`,
			body: runsTile(false),
		},
		statistics: {
			title: t("statistics"),
			status: measures === null ? "" : (monitor?.run.name ?? ""),
			glance: measures === null ? t("noMeasures") : <Glance measures={measures} />,
			body:
				measures === null ? (
					<NoMeasures />
				) : (
					<StatisticsTile measures={measures} onOpen={() => route.go("statistics")} />
				),
		},
	};
	const large: Readonly<Record<TileName, () => ReactNode>> = {
		monitor: () =>
			monitor === null ? (
				nothing
			) : (
				<MonitorLarge online={connection.state === "online"} measures={measures} monitor={monitor} read={read} />
			),
		runs: () => runsTile(true),
		statistics: () => <StatisticsLarge comparison={comparison} measures={measures} monitor={monitor} />,
	};

	return (
		<AskAgain value={askAgain}>
			<RunIsOver value={monitor?.state === "ended" && measures !== null}>
				<div className={styles.table} data-tile-compile="">
					{!narrow && (
						<nav aria-label={t("views")} className={styles.bar}>
							{(["table", "monitor", "statistics", "runs"] as const).map((view) => (
								<button
									aria-current={view === shown ? "page" : undefined}
									key={view}
									onClick={() => view !== shown && route.go(view)}
									type="button"
								>
									{t(view)}
								</button>
							))}
							<ConnectionWord connection={connection} />
						</nav>
					)}
					<Offline address={address} connection={connection} read={read} />
					{shown !== "table" ? (
						<main className={styles.large} data-large={shown} key={shown}>
							<header>
								<h2>{t(shown)}</h2>
								{shown !== "runs" && <span className={styles.quiet}>{monitor?.run.name}</span>}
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
									data-carries={at > 0 ? "" : undefined}
									key={name}
									onClick={() => route.go(name)}
									type="button"
								>
									<span className={styles.cardHead}>
										<b>{tiles[name].title}</b>
										<span className={styles.quiet}>{tiles[name].status}</span>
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
							links={linksOf(t, { measures, monitor, comparison, connection })}
							onCamera={setCamera}
							onOpen={(tile) => route.go(tile)}
							tiles={tiles}
						/>
					)}
				</div>
			</RunIsOver>
		</AskAgain>
	);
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
