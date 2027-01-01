// The free canvas: it pans and zooms, its tiles are dragged by their heads, and the wires between them follow. Where a
// tile is belongs to the table and is saved; where the view is belongs to the page.
import { Button, IconButton } from "@earendil-works/elanor-react";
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
import type { Device, Layout, TileName } from "../contract.ts";
import { AddIcon, ErrorLine, ExpandLessIcon, ExpandMoreIcon, OpenInFullIcon } from "../shell/page.ts";
import { useWords } from "../words.ts";
import { type Arranged, arranged, grown } from "./arranged.ts";
import { listenToFingers } from "./fingers.ts";
import {
	type Box,
	type Camera,
	fit,
	isFar,
	kept,
	type Size,
	STEP,
	snap,
	TILE_NAMES,
	TILE_ROOM,
	TILE_WIDTH,
	zoomed,
} from "./geometry.ts";
import { Arrow, Mover } from "./mover.tsx";
import styles from "./stage.module.css";
import { type Link, Wires } from "./wires.tsx";

/**
 * Where the view is: at a camera, or fitted to all tiles, also as they grow. Who only works in a view that was fitted
 * keeps it as it is, until the stage has another `size`.
 */
export type View = Camera | { readonly at: Camera; readonly size: Size } | "all";

/** Where a page put the tiles by itself. It outlives the stage, which is gone while a tile is open large. */
export type Standing = { arranged: Arranged | undefined };

export type Tile = {
	readonly title: string;
	/** In the head: how it stands. */
	readonly status: string;
	/** What a folded tile still says. */
	readonly glance: ReactNode;
	readonly body: ReactNode;
	/** Something in it asks to be looked at. */
	readonly alert?: boolean;
	/** Something in it is at work. */
	readonly busy?: boolean;
};

/** What an Editor may do to the layout; undefined for a reader. */
export type Arranging = {
	/** `from`: where the page put the tiles by itself, if it did; so too for `fold`. */
	readonly move: (tile: TileName, x: number, y: number, from?: Layout) => Promise<unknown>;
	readonly fold: (tile: TileName, folded: boolean, from?: Layout) => void;
	/** Puts the tiles in order, which are as high as `heights` says, for a canvas of `size`. */
	readonly tidy: (heights: Record<string, number>, size: Size) => Promise<unknown>;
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
	/** Whose `layout` it is: what the page is worked with. */
	readonly device: Device;
	readonly arranging: Arranging | undefined;
	readonly onOpen: (tile: TileName) => void;
	/** Where the view was left, undefined as it opens. The page keeps it while a tile is open large. */
	readonly camera: View | undefined;
	readonly onCamera: (camera: View) => void;
	/** The page arranges the tiles by itself and keeps here how; undefined once somebody did. */
	readonly standing: Standing | undefined;
	/** Nothing stands beside the canvas: only then are the tiles put in order for its size. */
	readonly isAlone: boolean;
}) {
	const { tiles, links, device, arranging, onOpen, camera: left, onCamera, standing, isAlone } = props;
	const byFinger = device !== "desktop";
	const t = useWords();
	const stage = useRef<HTMLDivElement>(null);
	const world = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ width: 0, height: 0 });
	const [sizes, setSizes] = useState<Sizes>({});
	const [drag, setDrag] = useState<Drag>();
	// Where the dragged tile was put last: letting go may come before that is drawn.
	const dropped = useRef<Spot>(undefined);
	// Where tiles were put here and the server hasn't said yet.
	const [moved, setMoved] = useState<Readonly<Partial<Record<TileName, Spot>>>>({});

	const [far, setFar] = useState(false);
	// As the view gets near or far the tiles change one after the other: all in one frame would hold the page up.
	const [changed, setChanged] = useState(TILE_NAMES.length);
	const order = useRef(TILE_NAMES);
	const opened = useRef(false);
	const isTileFar = (name: TileName) => (order.current.indexOf(name) < changed ? far : !far);
	useEffect(() => {
		if (changed >= TILE_NAMES.length) return;
		const next = requestAnimationFrame(() => setChanged(changed + 1));
		return () => cancelAnimationFrame(next);
	}, [changed]);
	const measured = TILE_NAMES.every((name) => sizes[name] !== undefined) && size.width > 0;
	const isSize = (one: Size) => size.width === 0 || (one.width === size.width && one.height === size.height);
	const seen = typeof left !== "object" ? undefined : "at" in left ? (isSize(left.size) ? left.at : undefined) : left;
	const isSeen = seen !== undefined;
	// Who moved the view or works in it finds the tiles where they were, but for what one that grew would cover.
	const own = useMemo(() => {
		const before = standing?.arranged;
		if (standing === undefined || !measured) return before;
		const heights = Object.fromEntries(TILE_NAMES.map((name) => [name, sizes[name]!.height]));
		if (before !== undefined && (isSeen || !isAlone)) return grown(before, heights);
		return arranged(props.layout, heights, size, device, before?.columns);
	}, [standing, measured, isSeen, isAlone, sizes, size, device, props.layout]);
	useLayoutEffect(() => {
		if (standing !== undefined) standing.arranged = own;
	});
	const layout = own?.layout ?? props.layout;
	const boxes = useMemo(() => {
		const boxOf = (name: TileName): Box => {
			const { x, y } = moved[name] ?? layout[name];
			const height = sizes[name]?.height ?? 0;
			// From afar its content isn't drawn, and how high it grew isn't known.
			const isFull = (order.current.indexOf(name) < changed ? far : !far) && !layout[name].folded;
			return { x, y, width: TILE_WIDTH[name], height: isFull ? Math.max(height, TILE_ROOM[name]) : height };
		};
		// Cast: `TILE_NAMES` has the name of every tile.
		return Object.fromEntries(TILE_NAMES.map((name) => [name, boxOf(name)])) as Record<TileName, Box>;
	}, [far, changed, layout, moved, sizes]);
	// Tiles are moved by a tap and the arrows, or dragged without being held first.
	const [moving, setMoving] = useState(false);
	const [picked, setPicked] = useState<TileName>();
	// Fitted to the tiles as they will be: one that fills up later would move the others under the pointer.
	const roomOf = (name: TileName): Box =>
		layout[name].folded ? boxes[name] : { ...boxes[name], height: Math.max(boxes[name].height, TILE_ROOM[name]) };
	// Cast: `TILE_NAMES` has the name of every tile.
	const roomy = Object.fromEntries(TILE_NAMES.map((name) => [name, roomOf(name)])) as Record<TileName, Box>;
	const whole = fit(Object.values(roomy), size, device);
	const camera = seen ?? whole;
	// As the table opens its tiles fill up one after the other: they are shown once they no longer change, or soon.
	const [isCalm, setCalm] = useState(left !== undefined || standing?.arranged !== undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each change of a size begins the wait anew
	useEffect(() => {
		if (isCalm || !measured) return;
		const calm = setTimeout(() => setCalm(true), CALM_MS);
		return () => clearTimeout(calm);
	}, [isCalm, measured, sizes]);
	useEffect(() => {
		const latest = setTimeout(() => setCalm(true), SHOWN_MS);
		return () => clearTimeout(latest);
	}, []);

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

	// Where the view is while it moves. The page hears of it once it rests: told at every step, it would draw all tiles
	// anew each time.
	const live = useRef<Camera>(undefined);
	const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
	const now = useRef({ camera, whole, onCamera, device, measured, far, changed, boxes, size });
	/** The zoom that names and dots seen from afar are sized for. */
	const scaled = useRef(1);
	/** Draws the view at `camera`, past React. */
	const draw = useCallback((camera: Camera) => {
		const { x, y, zoom } = camera;
		const { device, measured, far } = now.current;
		const [frame, inner] = [stage.current!, world.current!];
		inner.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
		frame.style.backgroundPosition = `${x}px ${y}px`;
		// What tiles show changes once the view rests: drawing it takes longer than a step of the fingers.
		const isNowFar = live.current === undefined ? measured && isFar(zoom, device, far) : far;
		const dots = (isNowFar ? 72 : 24) * zoom;
		frame.style.backgroundSize = `${dots}px ${dots}px`;
		// While fingers move, names grow and shrink with their tiles. Set right at every step, all would be laid out anew.
		const off = zoom / scaled.current;
		if (!isNowFar && !far && scaled.current !== 1 && now.current.changed >= TILE_NAMES.length) {
			scaled.current = 1;
			inner.style.removeProperty("--afar");
		} else if (isNowFar && off !== 1 && live.current === undefined) {
			scaled.current = zoom;
			inner.style.setProperty("--afar", `${1 / zoom}`);
		}
		if (isNowFar !== far) {
			// From the middle of what is seen outwards. As the table opens, all at once.
			const { boxes, size } = now.current;
			const away = ({ x: left, y: top, width, height }: Box) =>
				Math.hypot((left + width / 2) * zoom + x - size.width / 2, (top + height / 2) * zoom + y - size.height / 2);
			order.current = [...TILE_NAMES].sort((a, b) => away(boxes[a]) - away(boxes[b]));
			setFar(isNowFar);
			setChanged(opened.current ? 0 : TILE_NAMES.length);
			opened.current = true;
		}
	}, []);
	useLayoutEffect(() => {
		now.current = { camera, whole, onCamera, device, measured, far, changed, boxes, size };
		if (live.current === camera) live.current = undefined;
		draw(live.current ?? camera);
	});
	const settleView = useCallback(() => {
		clearTimeout(resting.current);
		resting.current = undefined;
		if (live.current !== undefined) now.current.onCamera(live.current);
	}, []);
	/** Moves the view now; the page hears of it when it rests. */
	const look = useCallback(
		(camera: Camera) => {
			world.current!.removeAttribute("data-glides");
			live.current = camera;
			draw(camera);
			clearTimeout(resting.current);
			resting.current = setTimeout(settleView, RESTS_MS);
		},
		[draw, settleView],
	);
	/** Puts the view where it stays. */
	const see = useCallback(
		(view: Camera | "all") => {
			clearTimeout(resting.current);
			resting.current = undefined;
			live.current = undefined;
			world.current!.removeAttribute("data-glides");
			draw(view === "all" ? now.current.whole : view);
			now.current.onCamera(view);
		},
		[draw],
	);
	// A tile that is opened takes the canvas away: where the view was is kept.
	useEffect(() => settleView, [settleView]);
	const cameraNow = () => live.current ?? now.current.camera;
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
			const camera = live.current ?? now.current.camera;
			if (zooms) {
				const { left, top } = element.getBoundingClientRect();
				const zoom = camera.zoom * Math.exp(-event.deltaY * 0.002);
				look(zoomed(camera, zoom, event.clientX - left, event.clientY - top));
			} else look({ ...camera, x: camera.x - event.deltaX, y: camera.y - event.deltaY });
		};
		element.addEventListener("wheel", onWheel, { passive: false });
		return () => element.removeEventListener("wheel", onWheel);
	}, [look]);

	const zoomBy = (by: number) => {
		const camera = cameraNow();
		see(zoomed(camera, camera.zoom * by, size.width / 2, size.height / 2));
	};

	const put = (tile: TileName, spot: Spot) => setMoved((now) => ({ ...now, [tile]: spot }));
	/** Saves where `tile` was put; refused, it goes back. */
	const settle = useCallback(
		async (tile: TileName, spot: Spot) => {
			await arranging?.move(tile, spot.x, spot.y, standing?.arranged?.layout);
			setMoved((now) => {
				if (now[tile] !== spot) return now; // moved on meanwhile
				const { [tile]: _settled, ...others } = now;
				return others;
			});
		},
		[arranging, standing],
	);

	const fingers = { arranging, boxes, moving, onOpen, put, see, settle, setMoved, setPicked };
	const held = useRef(fingers);
	useLayoutEffect(() => {
		held.current = fingers;
	});
	useEffect(() => {
		let from: Spot | undefined;
		let to: Spot | undefined;
		return listenToFingers(stage.current!, {
			camera: () => live.current ?? now.current.camera,
			look: (camera) => {
				const { boxes, size } = now.current;
				look(kept(camera, Object.values(boxes), size));
			},
			rest: settleView,
			isFar: () => now.current.far,
			moves: () => (held.current.arranging === undefined ? "no" : held.current.moving ? "at once" : "held"),
			carry: (tile, by) => {
				from ??= held.current.boxes[tile];
				const spot = { x: snap(from.x + by.x), y: snap(from.y + by.y) };
				if (spot.x === to?.x && spot.y === to.y) return;
				to = spot;
				held.current.put(tile, spot);
			},
			drop: (tile, isMeant) => {
				const spot = to;
				[from, to] = [undefined, undefined];
				if (spot === undefined) return;
				if (isMeant) void held.current.settle(tile, spot);
				else held.current.setMoved(({ [tile]: _back, ...others }) => others);
			},
			tapTile: (tile) => {
				if (held.current.moving) held.current.setPicked((now) => (now === tile ? undefined : tile));
				else held.current.onOpen(tile);
			},
			tapTwice: () => {
				held.current.see("all");
				world.current!.setAttribute("data-glides", "");
			},
		});
	}, [look, settleView]);

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.pointerType !== "mouse") return;
		const target = event.target as Element;
		if (!isOn(event) || event.button !== 0 || target.closest("[data-still]") !== null) return;
		const head = target.closest("[data-head]");
		const tile = target.closest<HTMLElement>("[data-tile]")?.dataset.tile as TileName | undefined;
		// A tile's body is for its content: its text can be selected.
		if (tile !== undefined && (head === null || arranging === undefined)) return;
		const at = tile === undefined ? cameraNow() : boxes[tile];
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
		if (drag.tile === undefined) look({ ...cameraNow(), x: drag.at.x + by.x, y: drag.at.y + by.y });
		else if (by.x !== 0 || by.y !== 0) {
			const { zoom } = cameraNow();
			const spot = { x: snap(drag.at.x + by.x / zoom), y: snap(drag.at.y + by.y / zoom) };
			if (spot.x === dropped.current?.x && spot.y === dropped.current.y) return;
			dropped.current = spot;
			put(drag.tile, spot);
		}
	};
	const onPointerEnd = () => {
		if (drag !== undefined && drag.tile === undefined) settleView();
		if (drag?.tile !== undefined && dropped.current !== undefined) void settle(drag.tile, dropped.current);
		dropped.current = undefined;
		setDrag(undefined);
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
		const arrow = ARROWS[event.key];
		const camera = cameraNow();
		if (arrow !== undefined) look({ ...camera, x: camera.x - arrow.x * 60, y: camera.y - arrow.y * 60 });
		else if (event.key === "+") zoomBy(1.25);
		else if (event.key === "-") zoomBy(0.8);
		else if (event.key === "0") see("all");
		else return;
		event.preventDefault();
	};

	return (
		<div className={styles.frame}>
			<section
				aria-label={t("canvas")}
				className={styles.stage}
				data-by-finger={byFinger ? device : undefined}
				data-far={far ? "" : undefined}
				data-moving={moving ? "" : undefined}
				data-panning={drag !== undefined && drag.tile === undefined ? "" : undefined}
				data-stage=""
				onKeyDown={onKeyDown}
				onLostPointerCapture={onPointerEnd}
				onPointerCancel={onPointerEnd}
				onPointerDown={onPointerDown}
				// Who works in the view keeps it: it fits itself to the tiles only until then.
				onPointerDownCapture={(event) => isOn(event) && !isSeen && onCamera({ at: camera, size })}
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
					const camera = cameraNow();
					if (by.x !== 0 || by.y !== 0) see({ ...camera, x: camera.x + by.x, y: camera.y + by.y });
				}}
				ref={stage}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: the canvas pans and zooms by keys
				tabIndex={0}
			>
				<div className={styles.world} data-measured={measured && isCalm ? "" : undefined} ref={world}>
					<Wires boxes={boxes} links={links} stage={stage} />
					{TILE_NAMES.map((name) => (
						<TileFrame
							arranging={arranging}
							folded={layout[name].folded}
							height={isTileFar(name) ? boxes[name].height : undefined}
							key={name}
							name={name}
							onFold={(folded) => arranging?.fold(name, folded, own?.layout)}
							onOpen={onOpen}
							onPut={(spot) => put(name, spot)}
							onSettle={(spot) => void settle(name, spot)}
							picked={moving && picked === name}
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
				<Button data-show-all="" density="compact" hierarchy="tertiary" onClick={() => see("all")}>
					{t("showAll")}
				</Button>
				<IconButton aria-label={t("zoomIn")} onClick={() => zoomBy(1.25)}>
					<AddIcon />
				</IconButton>
				{/* Lying on its side a phone has room for the others alone. */}
				{arranging !== undefined && device !== "sideways" && (
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => {
							const heights = TILE_NAMES.map((name) => [name, Math.round(boxes[name].height)] as const);
							const known = Object.fromEntries(heights.filter(([, height]) => height > 0 && height <= 5000));
							void arranging
								.tidy(known, { width: Math.round(size.width), height: Math.round(size.height) })
								.then(() => see("all"));
						}}
					>
						{t("tidy")}
					</Button>
				)}
				{byFinger && (
					<IconButton
						aria-label={t("moveTiles")}
						aria-pressed={moving}
						data-move-mode=""
						onClick={() => {
							setMoving(!moving);
							setPicked(undefined);
						}}
					>
						<Arrow />
					</IconButton>
				)}
			</div>
			{byFinger && moving && (
				<Mover
					onMove={(x, y) => {
						if (picked === undefined) {
							const camera = cameraNow();
							return look(
								kept({ ...camera, x: camera.x - x * 80, y: camera.y - y * 80 }, Object.values(boxes), size),
							);
						}
						const spot = { x: snap(boxes[picked].x + x * 2 * STEP), y: snap(boxes[picked].y + y * 2 * STEP) };
						put(picked, spot);
						void settle(picked, spot);
					}}
					onPick={setPicked}
					picked={picked}
					tiles={arranging === undefined ? undefined : tiles}
				/>
			)}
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

/** Tiles that changed no more for so long are filled, and after the longer time they are shown as they are. */
const CALM_MS = 250;
const SHOWN_MS = 1500;
/** The view rests when nothing moved it for so long. */
const RESTS_MS = 120;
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
	/** From afar: as high as it was with its content, which isn't drawn then. */
	readonly height: number | undefined;
	readonly picked: boolean;
	readonly arranging: Arranging | undefined;
	readonly onOpen: (tile: TileName) => void;
	readonly onFold: (folded: boolean) => void;
	readonly onPut: (spot: Spot) => void;
	readonly onSettle: (spot: Spot) => void;
}) {
	const { name, tile, ports, spot, folded, height, picked, arranging, onFold, onOpen, onPut, onSettle } = props;
	const t = useWords();
	const { title, status, glance, body, alert = false, busy = false } = tile;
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
			data-busy={busy ? "" : undefined}
			data-far={height === undefined ? undefined : ""}
			data-folded={folded ? "" : undefined}
			data-picked={picked ? "" : undefined}
			data-tile={name}
			style={{ left: spot.x, top: spot.y, width: TILE_WIDTH[name], height }}
		>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: a double press is a shortcut of the button beside it */}
			<header className={styles.head} data-head="" onDoubleClick={onDoubleClick}>
				<h2>
					<button
						aria-label={arranging === undefined ? t("open", title) : t("move", title)}
						className={styles.grip}
						data-grip=""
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
				<i aria-hidden="true" className={styles.dot} data-idle={status === "" ? "" : undefined} />
				<span className={styles.status}>{status}</span>
				<span className={styles.controls} data-still="">
					{arranging !== undefined && (
						<IconButton
							aria-expanded={!folded}
							aria-label={folded ? t("unfold", title) : t("fold", title)}
							onClick={() => onFold(!folded)}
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
