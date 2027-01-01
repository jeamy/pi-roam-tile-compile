// The frame around the tiles: the bar of the views, one view large and the canvas; on a tablet both at once, on a phone
// what `mobile/phone.tsx` makes of them. It knows no tile by itself: what they are comes from `table-view.tsx`.
import { Button } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import type { Connection, Device, Layout, TileName } from "./contract.ts";
import { TILE_NAMES } from "./grid/geometry.ts";
import { type Arranging, Stage, type View as StageView, type Standing, type Tile } from "./grid/stage.tsx";
import type { Link } from "./grid/wires.tsx";
import { useLine } from "./mobile/line.ts";
import type { Dot } from "./mobile/next.ts";
import { type Offer, Phone, type Step } from "./mobile/phone.tsx";
import { RunMark, type RunStand, runMark } from "./mobile/run-mark.tsx";
import { ShapeProvider, useShape } from "./mobile/shape.ts";
import { Tablet } from "./mobile/tablet.tsx";
import { PageMenu } from "./shell/page.ts";
import styles from "./table.module.css";
import type { ExtraView, Shown } from "./table-route.ts";
import { useWords } from "./words.ts";

/** A large view that is no tile's. */
export type View = { readonly title: string; readonly body: () => ReactNode };

/** Steps that share out the height among their parts, instead of being scrolled as one. */
export type Chat = {
	readonly label: string;
	readonly isOpen: boolean;
	readonly set: (isOpen: boolean) => void;
	readonly body: (isDesk: boolean) => ReactNode;
};

const WHOLE: ReadonlySet<Shown> = new Set(["editor", "ai", "bgePreview", "hmsPreview"]);

export function TableFrame(props: {
	readonly shown: Shown;
	readonly tiles: Readonly<Record<TileName, Tile>>;
	readonly large: Readonly<Record<TileName, () => ReactNode>>;
	readonly views: Readonly<Record<ExtraView, View>>;
	readonly links: readonly Link[];
	readonly layout: Layout;
	readonly device: Device;
	readonly arranging: Arranging | undefined;
	readonly camera: StageView | undefined;
	readonly onCamera: (camera: StageView) => void;
	/** Where the page put the tiles by itself, undefined once somebody arranged them. */
	readonly standing: Standing | undefined;
	readonly narrow: boolean;
	/** How each tile stands, and what makes sense next: for a phone's overview. */
	readonly dots: Readonly<Record<TileName, Dot>>;
	readonly offer: Offer | undefined;
	/** How much of the run shown is computed, undefined while it isn't. */
	readonly runPart: number | undefined;
	readonly connection: Connection;
	readonly offline: ReactNode;
	/** Spoken when it changes: errors that came. */
	readonly said: string;
	/** The run the large view is of. */
	readonly runName: string | undefined;
	/** The AI's talk beside a view, where somebody may ask. */
	readonly chat: Chat | undefined;
	readonly onOpen: (tile: TileName) => void;
	/** Opens a tile from its card on a phone. */
	readonly onCard: (tile: TileName) => void;
	readonly onTable: () => void;
	readonly onGo: (shown: Shown) => void;
}) {
	const { shown, tiles, large, views, narrow, connection, offline, said, runName, onOpen, onCard, onTable } = props;
	const chat = props.shown === "table" || props.shown === "ai" ? undefined : props.chat;
	const t = useWords();
	const extra = shown in views ? views[shown as ExtraView] : undefined;
	const { ref, shape, low, covered, isTyping, isInset } = useShape(narrow);
	const run = { dot: props.dots.monitor, part: props.runPart };
	const title = shown === "table" ? "" : (extra?.title ?? tiles[shown as TileName].title);
	const bodyOf = () => <ShapeProvider value={shape}>{(extra?.body ?? large[shown as TileName])()}</ShapeProvider>;
	const stage = (
		<ShapeProvider value={shape}>
			<Stage
				arranging={props.arranging}
				camera={props.camera}
				device={props.device}
				layout={props.layout}
				links={props.links}
				onCamera={props.onCamera}
				isAlone={shown === "table"}
				onOpen={onOpen}
				standing={props.standing}
				tiles={tiles}
			/>
		</ShapeProvider>
	);
	const step: Step | undefined =
		shape === "desktop" || shown === "table"
			? undefined
			: {
					title,
					state: runName ?? tiles[shown as TileName]?.status ?? "",
					body: bodyOf(),
					isWhole: WHOLE.has(shown),
				};
	return (
		<div
			className={styles.table}
			data-shape={shape}
			data-tile-compile=""
			ref={ref}
			style={covered > 0 ? { paddingBlockEnd: covered } : undefined}
		>
			<output className={styles.said} data-new-errors="">
				{said}
			</output>
			{shape === "phone" ? (
				<Phone
					dots={props.dots}
					isInset={isInset}
					isTyping={isTyping}
					low={low}
					offer={props.offer}
					run={run}
					offline={offline}
					onCard={onCard}
					onGo={props.onGo}
					onOpen={onOpen}
					shown={shown}
					stage={stage}
					step={step}
					tiles={tiles}
				/>
			) : (
				<>
					<Bar connection={connection} run={run} onOpen={onOpen} onTable={onTable} shown={shown} />
					{offline}
					{shape !== "desktop" ? (
						<Tablet as={shape} onClose={onTable} shown={shown} stage={stage} step={step} />
					) : shown === "table" ? (
						stage
					) : (
						<div className={styles.beside}>
							<main className={styles.large} data-large={shown} key={shown}>
								<header>
									<h2>{title}</h2>
									{runName !== undefined && <span className={styles.quiet}>{runName}</span>}
									<div className={styles.headButtons}>
										{chat !== undefined && (
											<Button
												aria-expanded={chat.isOpen}
												data-ai-side-toggle=""
												hierarchy="tertiary"
												onClick={() => chat.set(!chat.isOpen)}
											>
												{chat.label}
											</Button>
										)}
										<Button hierarchy="secondary" onClick={onTable}>
											{t("back")}
										</Button>
									</div>
								</header>
								{bodyOf()}
							</main>
							{chat?.isOpen === true && chat.body(true)}
						</div>
					)}
				</>
			)}
			{shape !== "desktop" && chat?.isOpen === true && (
				<ShapeProvider value={shape}>{chat.body(false)}</ShapeProvider>
			)}
		</div>
	);
}

/** The views by name. More than fit in the line are scrolled to, the open one by itself. */
function Bar(props: {
	readonly shown: Shown;
	readonly connection: Connection;
	readonly run: RunStand;
	readonly onOpen: (tile: TileName) => void;
	readonly onTable: () => void;
}) {
	const { shown, connection, run, onOpen, onTable } = props;
	const t = useWords();
	const views = useLine<HTMLDivElement>("views", shown, "[aria-current]");
	return (
		<nav aria-label={t("views")} className={styles.bar}>
			<div className={styles.views} ref={views}>
				{(["table", ...TILE_NAMES] as const).map((view) => (
					<button
						aria-current={view === shown ? "page" : undefined}
						key={view}
						className={view === "monitor" ? runMark : undefined}
						data-view={view}
						onClick={() => {
							// The open one again: only the parameters begin anew.
							if (view === shown && view !== "parameters") return;
							if (view === "table") onTable();
							else onOpen(view);
						}}
						type="button"
					>
						{view === "monitor" ? <RunMark run={run}>{t(view)}</RunMark> : t(view)}
					</button>
				))}
			</div>
			<ConnectionWord connection={connection} />
			<PageMenu />
		</nav>
	);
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
