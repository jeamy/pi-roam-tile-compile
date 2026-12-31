// The frame around the tiles: the bar of the views, one view large, the canvas, or a phone's cards. It knows no tile by
// itself: what they are comes from `table-view.tsx`.
import { Button } from "@earendil-works/elanor-react";
import { type ReactNode, useEffect, useRef } from "react";
import type { Connection, Layout, TileName } from "./contract.ts";
import { TILE_NAMES } from "./grid/geometry.ts";
import { type Arranging, Stage, type View as StageView, type Tile } from "./grid/stage.tsx";
import type { Link } from "./grid/wires.tsx";
import styles from "./table.module.css";
import type { ExtraView, Shown } from "./table-route.ts";
import { useWords } from "./words.ts";

/** A large view that is no tile's. */
export type View = { readonly title: string; readonly body: () => ReactNode };

export function TableFrame(props: {
	readonly shown: Shown;
	readonly tiles: Readonly<Record<TileName, Tile>>;
	readonly large: Readonly<Record<TileName, () => ReactNode>>;
	readonly views: Readonly<Record<ExtraView, View>>;
	readonly links: readonly Link[];
	readonly layout: Layout;
	readonly arranging: Arranging | undefined;
	readonly camera: StageView | undefined;
	readonly onCamera: (camera: StageView) => void;
	readonly narrow: boolean;
	readonly connection: Connection;
	readonly offline: ReactNode;
	/** Spoken when it changes: errors that came. */
	readonly said: string;
	/** The run the large view is of. */
	readonly runName: string | undefined;
	readonly onOpen: (tile: TileName) => void;
	/** Opens a tile from its card on a phone. */
	readonly onCard: (tile: TileName) => void;
	readonly onTable: () => void;
}) {
	const { shown, tiles, large, views, narrow, connection, offline, said, runName, onOpen, onCard, onTable } = props;
	const t = useWords();
	const extra = shown in views ? views[shown as ExtraView] : undefined;
	return (
		<div className={styles.table} data-tile-compile="">
			{!narrow && <Bar connection={connection} onOpen={onOpen} onTable={onTable} shown={shown} />}
			{offline}
			<output className={styles.said} data-new-errors="">
				{said}
			</output>
			{shown !== "table" ? (
				<main className={styles.large} data-large={shown} key={shown}>
					<header>
						<h2>{extra?.title ?? tiles[shown as TileName].title}</h2>
						{runName !== undefined && <span className={styles.quiet}>{runName}</span>}
						<Button hierarchy="secondary" onClick={onTable}>
							{t("back")}
						</Button>
					</header>
					{(extra?.body ?? large[shown as TileName])()}
				</main>
			) : narrow ? (
				<div className={styles.phone}>
					{TILE_NAMES.map((name, at) => (
						<button
							className={styles.card}
							data-carries={at > 0 ? CARRIES[name] : undefined}
							key={name}
							data-card={name}
							onClick={() => onCard(name)}
							type="button"
						>
							<span className={styles.cardHead}>
								<b>{tiles[name].title}</b>
								<span className={tiles[name].alert ? styles.alert : styles.quiet}>{tiles[name].status}</span>
							</span>
							<span className={styles.glance}>{tiles[name].glance}</span>
						</button>
					))}
				</div>
			) : (
				<Stage
					arranging={props.arranging}
					camera={props.camera}
					layout={props.layout}
					links={props.links}
					onCamera={props.onCamera}
					onOpen={onOpen}
					tiles={tiles}
				/>
			)}
		</div>
	);
}

/** The views by name. More than fit in the line are scrolled to, the open one by itself. */
function Bar(props: {
	readonly shown: Shown;
	readonly connection: Connection;
	readonly onOpen: (tile: TileName) => void;
	readonly onTable: () => void;
}) {
	const { shown, connection, onOpen, onTable } = props;
	const t = useWords();
	const views = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: what is open is read from the page
	useEffect(() => {
		views.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [shown]);
	return (
		<nav aria-label={t("views")} className={styles.bar}>
			<div className={styles.views} ref={views}>
				{(["table", ...TILE_NAMES] as const).map((view) => (
					<button
						aria-current={view === shown ? "page" : undefined}
						key={view}
						data-view={view}
						onClick={() => {
							// The open one again: only the parameters begin anew.
							if (view === shown && view !== "parameters") return;
							if (view === "table") onTable();
							else onOpen(view);
						}}
						type="button"
					>
						{t(view)}
					</button>
				))}
			</div>
			<ConnectionWord connection={connection} />
		</nav>
	);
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
	editor: "image",
	tools: "run",
	ai: "run",
};

function ConnectionWord({ connection: { state } }: { readonly connection: Connection }) {
	const t = useWords();
	return (
		<span className={styles.connection} data-state={state}>
			<i aria-hidden="true" />
			{t(state)}
		</span>
	);
}
