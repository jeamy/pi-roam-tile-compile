// The free canvas: it pans and zooms, its tiles are dragged by their heads, and the wires between them follow. Where a
// tile is belongs to the table and is saved; where the view is belongs to the page.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { AddIcon, ErrorLine, ExpandLessIcon, ExpandMoreIcon, OpenInFullIcon } from "@earendil-works/pi-roam/v1/web";
import {
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	type SyntheticEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { Layout, TileName } from "../contract.ts";
import { useWords } from "../words.ts";
import {
	type Box,
	type Camera,
	fit,
	opening,
	STEP,
	snap,
	TILE_NAMES,
	TILE_ROOM,
	TILE_WIDTH,
	zoomed,
} from "./geometry.ts";
import styles from "./stage.module.css";
import { type Link, Wires } from "./wires.tsx";

/** Where the view is: at a camera, or fitted to all tiles, also as they grow. */
export type View = Camera | "all";

export type Tile = {
	readonly title: string;
	/** In the head: how it stands. */
	readonly status: string;
	/** What a folded tile still says. */
	readonly glance: ReactNode;
	readonly body: ReactNode;
	/** Something in it asks to be looked at. */
	readonly alert?: boolean;
};

/** What an Editor may do to the layout; undefined for a reader. */
export type Arranging = {
	readonly move: (tile: TileName, x: number, y: number) => Promise<unknown>;
	readonly fold: (tile: TileName, folded: boolean) => void;
	/** Puts the tiles in order, which are as high as `heights` says. */
	readonly tidy: (heights: Record<string, number>) => Promise<unknown>;
	readonly error: string;
};

const KINDS = { frames: "kindFrames", config: "kindConfig", run: "kindRun", image: "kindImage" } as const;

type Spot = { readonly x: number; readonly y: number };
type Sizes = Readonly<Partial<Record<TileName, { readonly width: number; readonly height: number }>>>;
type Drag = { readonly from: Spot; readonly at: Spot; readonly tile: TileName | undefined };

const ARROWS: Readonly<Record<string, Spot>> = {
	ArrowLeft: { x: -1, y: 0 },
	ArrowRight: { x: 1, y: 0 },
	ArrowUp: { x: 0, y: -1 },
	ArrowDown: { x: 0, y: 1 },
};

/** How far what lies from `low` to `high` has to move to be well inside `from` to `to`. */
function reach(low: number, high: number, from: number, to: number): number {
	if (low < from) return from + 40 - low;
	return high > to ? Math.max(to - 40 - high, from + 40 - low) : 0;
}

export function Stage(props: {
	readonly tiles: Readonly<Record<TileName, Tile>>;
	readonly links: readonly Link[];
	readonly layout: Layout;
	readonly arranging: Arranging | undefined;
	readonly onOpen: (tile: TileName) => void;
	/** Where the view was left, undefined as it opens. The page keeps it while a tile is open large. */
	readonly camera: View | undefined;
	readonly onCamera: (camera: View) => void;
}) {
	const { tiles, links, layout, arranging, onOpen, camera: kept, onCamera } = props;
	const t = useWords();
	const stage = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ width: 0, height: 0 });
	const [sizes, setSizes] = useState<Sizes>({});
	const [drag, setDrag] = useState<Drag>();
	// Where the dragged tile was put last: letting go may come before that is drawn.
	const dropped = useRef<Spot>(undefined);
	// Where tiles were put here and the server hasn't said yet.
	const [moved, setMoved] = useState<Readonly<Partial<Record<TileName, Spot>>>>({});

	const boxes = useMemo(() => {
		const boxOf = (name: TileName): Box => {
			const { x, y } = moved[name] ?? layout[name];
			return { x, y, width: TILE_WIDTH[name], height: sizes[name]?.height ?? 0 };
		};
		// Cast: `TILE_NAMES` has the name of every tile.
		return Object.fromEntries(TILE_NAMES.map((name) => [name, boxOf(name)])) as Record<TileName, Box>;
	}, [layout, moved, sizes]);
	const measured = TILE_NAMES.every((name) => sizes[name] !== undefined) && size.width > 0;
	// Fitted to the tiles as they will be: one that fills up later would move the others under the pointer.
	const roomOf = (name: TileName): Box =>
		layout[name].folded ? boxes[name] : { ...boxes[name], height: Math.max(boxes[name].height, TILE_ROOM[name]) };
	// Cast: `TILE_NAMES` has the name of every tile.
	const roomy = Object.fromEntries(TILE_NAMES.map((name) => [name, roomOf(name)])) as Record<TileName, Box>;
	const camera =
		typeof kept === "object" ? kept : kept === "all" ? fit(Object.values(roomy), size) : opening(roomy, size);

	useLayoutEffect(() => {
		const element = stage.current!;
		const observer = new ResizeObserver((entries) => {
			for (const { target, borderBoxSize } of entries) {
				const { inlineSize: width, blockSize: height } = borderBoxSize[0]!;
				const name = (target as HTMLElement).dataset.tile as TileName | undefined;
				if (name === undefined) setSize({ width, height });
				else setSizes((now) => ({ ...now, [name]: { width, height } }));
			}
		});
		observer.observe(element);
		for (const tile of element.querySelectorAll("[data-tile]")) observer.observe(tile);
		return () => observer.disconnect();
	}, []);

	const look = useRef({ camera, onCamera });
	useLayoutEffect(() => {
		look.current = { camera, onCamera };
	});
	useEffect(() => {
		// React listens to the wheel passively: only a listener of our own may keep the page from scrolling along.
		const element = stage.current!;
		let scrolled = Number.NEGATIVE_INFINITY;
		const onWheel = (event: WheelEvent) => {
			const zooms = event.ctrlKey || event.metaKey;
			if (!zooms && scrollsIn(event, element)) {
				scrolled = event.timeStamp;
				return;
			}
			event.preventDefault();
			// What was meant for a list doesn't run on into the canvas as the list ends.
			if (!zooms && event.timeStamp - scrolled < RUN_ON_MS) {
				scrolled = event.timeStamp;
				return;
			}
			const { camera, onCamera } = look.current;
			if (zooms) {
				const { left, top } = element.getBoundingClientRect();
				const zoom = camera.zoom * Math.exp(-event.deltaY * 0.002);
				onCamera(zoomed(camera, zoom, event.clientX - left, event.clientY - top));
			} else onCamera({ ...camera, x: camera.x - event.deltaX, y: camera.y - event.deltaY });
		};
		element.addEventListener("wheel", onWheel, { passive: false });
		return () => element.removeEventListener("wheel", onWheel);
	}, []);

	const zoomBy = (by: number) => onCamera(zoomed(camera, camera.zoom * by, size.width / 2, size.height / 2));

	const put = (tile: TileName, spot: Spot) => setMoved((now) => ({ ...now, [tile]: spot }));
	/** Saves where `tile` was put; refused, it goes back. */
	const settle = useCallback(
		async (tile: TileName, spot: Spot) => {
			await arranging?.move(tile, spot.x, spot.y);
			setMoved((now) => {
				if (now[tile] !== spot) return now; // moved on meanwhile
				const { [tile]: _settled, ...others } = now;
				return others;
			});
		},
		[arranging],
	);

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		const target = event.target as Element;
		if (!isOn(event) || event.button !== 0 || target.closest("[data-still]") !== null) return;
		const head = target.closest("[data-head]");
		const tile = target.closest<HTMLElement>("[data-tile]")?.dataset.tile as TileName | undefined;
		// A tile's body is for its content: its text can be selected.
		if (tile !== undefined && (head === null || arranging === undefined)) return;
		const at = tile === undefined ? camera : boxes[tile];
		setDrag({ from: { x: event.clientX, y: event.clientY }, at: { x: at.x, y: at.y }, tile });
	};
	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		if (drag === undefined) return;
		// Let go where the canvas wasn't told.
		if (event.buttons === 0) return onPointerEnd();
		const by = { x: event.clientX - drag.from.x, y: event.clientY - drag.from.y };
		if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
			// Taken only once it is moved: a press that stays is one of what is pressed, and two of them open a tile.
			if (Math.hypot(by.x, by.y) < DRAGS_FROM) return;
			event.currentTarget.setPointerCapture(event.pointerId);
		}
		if (drag.tile === undefined) onCamera({ ...camera, x: drag.at.x + by.x, y: drag.at.y + by.y });
		else if (by.x !== 0 || by.y !== 0) {
			dropped.current = { x: snap(drag.at.x + by.x / camera.zoom), y: snap(drag.at.y + by.y / camera.zoom) };
			put(drag.tile, dropped.current);
		}
	};
	const onPointerEnd = () => {
		if (drag?.tile !== undefined && dropped.current !== undefined) void settle(drag.tile, dropped.current);
		dropped.current = undefined;
		setDrag(undefined);
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
		const arrow = ARROWS[event.key];
		if (arrow !== undefined) onCamera({ ...camera, x: camera.x - arrow.x * 60, y: camera.y - arrow.y * 60 });
		else if (event.key === "+") zoomBy(1.25);
		else if (event.key === "-") zoomBy(0.8);
		else if (event.key === "0") onCamera("all");
		else return;
		event.preventDefault();
	};

	return (
		<div className={styles.frame}>
			<section
				aria-label={t("canvas")}
				className={styles.stage}
				data-panning={drag !== undefined && drag.tile === undefined ? "" : undefined}
				data-stage=""
				onKeyDown={onKeyDown}
				onLostPointerCapture={onPointerEnd}
				onPointerCancel={onPointerEnd}
				onPointerDown={onPointerDown}
				// Who works in the view keeps it: it fits itself to the tiles only until then.
				onPointerDownCapture={(event) => isOn(event) && typeof kept !== "object" && onCamera(camera)}
				onPointerMove={onPointerMove}
				onPointerUp={onPointerEnd}
				onFocusCapture={(event) => {
					if (!isOn(event)) return;
					const { currentTarget, target } = event;
					// By keys any tile is reached: the view goes to it. A pointer only reaches what is in sight.
					if (target === currentTarget || !target.matches(":focus-visible")) return;
					const [frame, box] = [currentTarget.getBoundingClientRect(), target.getBoundingClientRect()];
					const by = {
						x: reach(box.left, box.right, frame.left, frame.right),
						y: reach(box.top, box.bottom, frame.top, frame.bottom),
					};
					if (by.x !== 0 || by.y !== 0) onCamera({ ...camera, x: camera.x + by.x, y: camera.y + by.y });
				}}
				ref={stage}
				style={{
					backgroundPosition: `${camera.x}px ${camera.y}px`,
					backgroundSize: `${24 * camera.zoom}px ${24 * camera.zoom}px`,
				}}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: the canvas pans and zooms by keys
				tabIndex={0}
			>
				<div
					className={styles.world}
					data-measured={measured ? "" : undefined}
					style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}
				>
					<Wires boxes={boxes} links={links} stage={stage} />
					{TILE_NAMES.map((name) => (
						<TileFrame
							arranging={arranging}
							folded={layout[name].folded}
							key={name}
							name={name}
							onOpen={onOpen}
							onPut={(spot) => put(name, spot)}
							onSettle={(spot) => void settle(name, spot)}
							ports={portsOf(name, links)}
							spot={boxes[name]}
							tile={tiles[name]}
						/>
					))}
				</div>
			</section>
			<div className={styles.zoom} data-still="">
				<IconButton aria-label={t("zoomOut")} onClick={() => zoomBy(0.8)}>
					<span aria-hidden="true" className={styles.minus} />
				</IconButton>
				<Button data-show-all="" density="compact" hierarchy="tertiary" onClick={() => onCamera("all")}>
					{t("showAll")}
				</Button>
				<IconButton aria-label={t("zoomIn")} onClick={() => zoomBy(1.25)}>
					<AddIcon />
				</IconButton>
				{arranging !== undefined && (
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => {
							const heights = TILE_NAMES.map((name) => [name, Math.round(boxes[name].height)] as const);
							const known = Object.fromEntries(heights.filter(([, height]) => height > 0 && height <= 5000));
							void arranging.tidy(known).then(() => onCamera("all"));
						}}
					>
						{t("tidy")}
					</Button>
				)}
			</div>
			<ul aria-label={t("legend")} className={styles.legend}>
				{(["frames", "config", "run", "image"] as const).map((kind) => (
					<li data-carries={kind} key={kind}>
						<i aria-hidden="true" />
						{t(KINDS[kind])}
					</li>
				))}
			</ul>
			{arranging !== undefined && arranging.error !== "" && (
				<div className={styles.error}>
					<ErrorLine text={arranging.error} />
				</div>
			)}
		</div>
	);
}

/**
 * Whether `event` is of the canvas itself. React hands on those of a sheet that a tile opened too, though it lies over
 * the page: taken for a pan, a press on its buttons would never reach them.
 */
const isOn = ({ currentTarget, target }: SyntheticEvent) => currentTarget.contains(target as Node);

/** So far, in pixels, a press may slip without being a drag. */
const DRAGS_FROM = 4;
/** A turn of the wheel goes on for as long as no pause in it is longer. */
const RUN_ON_MS = 200;
/** Whether something in the canvas under the pointer, such as a long list in a tile, scrolls by this turn of the wheel. */
function scrollsIn({ target, deltaX, deltaY }: WheelEvent, stage: Element): boolean {
	const isDown = Math.abs(deltaY) >= Math.abs(deltaX);
	const by = isDown ? deltaY : deltaX;
	for (let at = target as Element | null; at !== null && at !== stage; at = at.parentElement) {
		const { overflowX, overflowY } = getComputedStyle(at);
		if (!/auto|scroll/.test(isDown ? overflowY : overflowX)) continue;
		const [place, room] = isDown
			? [at.scrollTop, at.scrollHeight - at.clientHeight]
			: [at.scrollLeft, at.scrollWidth - at.clientWidth];
		// Less than a pixel is what rounding leaves at the end.
		if (by > 0 ? place < room - 1 : by < 0 && place > 1) return true;
	}
	return false;
}

type Port = { readonly side: "in" | "out"; readonly carries: Link["carries"] };

/** Where wires end at a tile, in the colour of the first one there. */
function portsOf(name: TileName, links: readonly Link[]): Port[] {
	const into = links.find(({ to }) => to === name);
	const out = links.find(({ from }) => from === name);
	return [
		...(into === undefined ? [] : [{ side: "in" as const, carries: into.carries }]),
		...(out === undefined ? [] : [{ side: "out" as const, carries: out.carries }]),
	];
}

function TileFrame(props: {
	readonly name: TileName;
	readonly tile: Tile;
	readonly ports: readonly Port[];
	readonly spot: Spot;
	readonly folded: boolean;
	readonly arranging: Arranging | undefined;
	readonly onOpen: (tile: TileName) => void;
	readonly onPut: (spot: Spot) => void;
	readonly onSettle: (spot: Spot) => void;
}) {
	const { name, tile, ports, spot, folded, arranging, onOpen, onPut, onSettle } = props;
	const t = useWords();
	const { title, status, glance, body, alert = false } = tile;
	// Keys pressed on end in one save, when they are let go.
	const keyed = useRef<Spot>(undefined);
	const onKeyDown = (event: KeyboardEvent) => {
		const arrow = ARROWS[event.key];
		if (arrow === undefined || arranging === undefined) return;
		event.preventDefault();
		const step = event.shiftKey ? STEP * 5 : STEP;
		const from = keyed.current ?? spot;
		keyed.current = { x: snap(from.x + arrow.x * step), y: snap(from.y + arrow.y * step) };
		onPut(keyed.current);
	};
	const onDoubleClick = ({ target }: SyntheticEvent) => {
		// Two quick presses on a button of the head are two of that button's.
		if ((target as Element).closest("[data-still]") === null) onOpen(name);
	};
	const save = () => {
		if (keyed.current !== undefined) onSettle(keyed.current);
		keyed.current = undefined;
	};
	return (
		<article
			aria-label={title}
			className={styles.tile}
			data-alert={alert ? "" : undefined}
			data-tile={name}
			style={{ left: spot.x, top: spot.y, width: TILE_WIDTH[name] }}
		>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: a double press is a shortcut of the button beside it */}
			<header className={styles.head} data-head="" onDoubleClick={onDoubleClick}>
				<h2>
					<button
						aria-label={arranging === undefined ? t("open", title) : t("move", title)}
						className={styles.grip}
						onBlur={save}
						// Only by keys: with a pointer the head is what the tile is dragged by.
						onClick={(event) => event.detail === 0 && onOpen(name)}
						onKeyDown={onKeyDown}
						onKeyUp={save}
						type="button"
					>
						{title}
					</button>
				</h2>
				<span className={styles.status}>{status}</span>
				<span className={styles.controls} data-still="">
					{arranging !== undefined && (
						<IconButton
							aria-expanded={!folded}
							aria-label={folded ? t("unfold", title) : t("fold", title)}
							onClick={() => arranging.fold(name, !folded)}
						>
							{folded ? <ExpandMoreIcon /> : <ExpandLessIcon />}
						</IconButton>
					)}
					<IconButton aria-label={t("open", title)} onClick={() => onOpen(name)}>
						<OpenInFullIcon />
					</IconButton>
				</span>
			</header>
			<div className={styles.body}>{folded ? glance : body}</div>
			{ports.map(({ side, carries }) => (
				<span aria-hidden="true" className={styles.port} data-carries={carries} data-side={side} key={side} />
			))}
		</article>
	);
}
