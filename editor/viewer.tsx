// A picture that is zoomed and moved: by wheel, pointer, two fingers, keys and buttons. What lies over it (the frame of a
// crop) is drawn in the picture's own pixels, so it goes along.
import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	type CSSProperties,
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { AddIcon } from "../shell/page.ts";
import styles from "./editor.module.css";
import { type Split, SplitLine } from "./split.tsx";
import { useEditorWords } from "./words.ts";

/** Where the picture stands: `zoom` over fitting in, moved by `x` and `y` from the middle, in the screen's pixels. */
export type View = { readonly zoom: number; readonly x: number; readonly y: number };
export const FITTED: View = { zoom: 1, x: 0, y: 0 };
const MOST = 16;
/** So long a press that stays within so many pixels is one that holds. */
const HOLD_MS = 350;
const HOLD_STILL = 8;

/** The style of a picture that lies under another as `lies` says, at `scale` of its pixels. */
function laid({ place, size }: NonNullable<Split["lies"]>, scale: number): CSSProperties {
	const [a, b, c, d, e, f] = place;
	return {
		inlineSize: size.width * scale,
		blockSize: size.height * scale,
		transform: `matrix(${a}, ${b}, ${c}, ${d}, ${e * scale}, ${f * scale})`,
		transformOrigin: "0 0",
	};
}

/** `view` zoomed by `by` around the point `x`, `y` from the middle, never smaller than fitting in. */
export function zoomedBy(view: View, by: number, x: number, y: number): View {
	const zoom = Math.max(1, Math.min(MOST, view.zoom * by));
	const real = zoom / view.zoom;
	return zoom === 1 ? FITTED : { zoom, x: x - (x - view.x) * real, y: y - (y - view.y) * real };
}

/** `view` with the picture of `wide` x `high` kept over the middle of the stage. */
export function heldIn({ zoom, x, y }: View, wide: number, high: number): View {
	const [most, down] = [(wide * zoom) / 2, (high * zoom) / 2];
	return { zoom, x: Math.max(-most, Math.min(most, x)), y: Math.max(-down, Math.min(down, y)) };
}

type Loaded = { readonly url: string; readonly width: number; readonly height: number };
const NOTHING: Loaded = { url: "", width: 0, height: 0 };
/** The picture at `url` once it is there; until then the one before. */
function useLoaded(url: string): Loaded {
	const [loaded, setLoaded] = useState(NOTHING);
	useEffect(() => {
		if (url === "") return;
		let over = false;
		const image = new Image();
		image.onload = () => {
			if (!over) setLoaded({ url, width: image.naturalWidth, height: image.naturalHeight });
		};
		image.src = url;
		return () => {
			over = true;
		};
	}, [url]);
	return loaded;
}

export function Viewer(props: {
	readonly url: string;
	readonly alt: string;
	/** The picture's size; what is drawn over it counts in it. */
	readonly width: number;
	readonly height: number;
	/** Another picture of the same place and size, shown left of a line that people move. */
	readonly split?: Split | undefined;
	/** Over the picture; `pixel`: how many of the picture's pixels one of the screen's is. */
	readonly children?: (pixel: number) => ReactNode;
	/** Whether `children` take no fingers: the page is scrolled over the picture as if they weren't there. */
	readonly loose?: boolean;
	readonly note?: ReactNode;
	/** Told how large the picture is seen, in the screen's pixels, as it grows. */
	readonly onEdge?: (edge: number) => void;
	/** Told when the picture is pressed and held still, and when it is let go. */
	readonly onHold?: ((isHeld: boolean) => void) | undefined;
}) {
	const { url, alt, width, height, split, children, loose = false, note, onEdge, onHold } = props;
	const e = useEditorWords();
	const stage = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ width: 0, height: 0 });
	const [view, setView] = useState(FITTED);
	const shown = useLoaded(url);
	const loaded = shown.url;
	const other = useLoaded(split?.url ?? "");
	const [at, setAt] = useState(0.5);
	useLayoutEffect(() => {
		const observer = new ResizeObserver(([entry]) => {
			const { inlineSize, blockSize } = entry!.contentBoxSize[0]!;
			setSize({ width: inlineSize, height: blockSize });
		});
		observer.observe(stage.current!);
		return () => observer.disconnect();
	}, []);

	const scale = width > 0 && height > 0 ? Math.min(size.width / width, size.height / height) : 0;
	const [wide, high] = [width * scale, height * scale];
	const look = (next: (now: View) => View) => setView((now) => heldIn(next(now), wide, high));
	const latest = useRef(look);
	useLayoutEffect(() => {
		latest.current = look;
	});
	useEffect(() => {
		// React listens to the wheel passively: only a listener of our own keeps the page from scrolling along.
		const element = stage.current!;
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const box = element.getBoundingClientRect();
			const [x, y] = [event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2];
			latest.current((now) => zoomedBy(now, Math.exp(-event.deltaY * 0.0015), x, y));
		};
		element.addEventListener("wheel", onWheel, { passive: false });
		return () => element.removeEventListener("wheel", onWheel);
	}, []);

	const edge = Math.ceil(Math.max(wide, high) * view.zoom * devicePixelRatio);
	useEffect(() => {
		if (edge > 0) onEdge?.(edge);
	}, [edge, onEdge]);

	const hold = useRef({ timer: 0, isHeld: false, wasHeld: false, x: 0, y: 0 });
	const endHold = () => {
		clearTimeout(hold.current.timer);
		if (hold.current.isHeld) onHold?.(false);
		hold.current.isHeld = false;
	};
	const beginHold = (x: number, y: number) => {
		endHold();
		hold.current = { ...hold.current, wasHeld: false, x, y };
		// A second finger zooms.
		if (onHold === undefined || fingers.current.size > 1) return;
		hold.current.timer = window.setTimeout(() => {
			hold.current = { ...hold.current, isHeld: true, wasHeld: true };
			onHold(true);
		}, HOLD_MS);
	};
	useEffect(() => () => clearTimeout(hold.current.timer), []);
	const fingers = useRef(new Map<number, { readonly x: number; readonly y: number }>());
	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
		beginHold(event.clientX, event.clientY);
	};
	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const before = fingers.current.get(event.pointerId);
		if (before === undefined) return;
		const now = { x: event.clientX, y: event.clientY };
		if (!hold.current.isHeld && Math.hypot(now.x - hold.current.x, now.y - hold.current.y) > HOLD_STILL) endHold();
		// Held, the picture stays where it is.
		if (hold.current.isHeld) return void fingers.current.set(event.pointerId, now);
		const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
		fingers.current.set(event.pointerId, now);
		if (other === undefined) {
			look((view) =>
				view.zoom === 1 ? view : { ...view, x: view.x + now.x - before.x, y: view.y + now.y - before.y },
			);
			return;
		}
		const box = event.currentTarget.getBoundingClientRect();
		const far = (a: typeof now) => Math.max(1, Math.hypot(a.x - other.x, a.y - other.y));
		const x = (now.x + other.x) / 2 - box.left - box.width / 2;
		const y = (now.y + other.y) / 2 - box.top - box.height / 2;
		look((view) => zoomedBy(view, far(now) / far(before), x, y));
	};
	const letGo = (event: PointerEvent) => {
		fingers.current.delete(event.pointerId);
		endHold();
	};
	/** Two taps enlarge the picture where they are, and show all of it again. */
	const tapped = useRef({ time: 0, x: 0, y: 0 });
	const onClick = (event: MouseEvent<HTMLDivElement>) => {
		const { timeStamp: time, clientX: x, clientY: y } = event;
		const isMine = children === undefined || loose;
		// Cast: a click is a pointer's event.
		if (!isMine || (event.nativeEvent as globalThis.PointerEvent).pointerType !== "touch") return;
		if (hold.current.wasHeld) return;
		const { time: before, x: wasX, y: wasY } = tapped.current;
		const isSecond = time - before < 350 && Math.hypot(x - wasX, y - wasY) < 30;
		tapped.current = isSecond ? { time: 0, x: 0, y: 0 } : { time, x, y };
		if (!isSecond) return;
		const box = event.currentTarget.getBoundingClientRect();
		look((now) =>
			now.zoom > 1 ? FITTED : zoomedBy(now, 3, x - box.left - box.width / 2, y - box.top - box.height / 2),
		);
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
		const by = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[event.key];
		if (by !== undefined) look((now) => ({ ...now, x: now.x + by[0]!, y: now.y + by[1]! }));
		else if (event.key === "+") look((now) => zoomedBy(now, 1.25, 0, 0));
		else if (event.key === "-") look((now) => zoomedBy(now, 0.8, 0, 0));
		else if (event.key === "0") setView(FITTED);
		else return;
		event.preventDefault();
	};

	const isBoth = split !== undefined && split.url !== "" && loaded !== "" && other.url !== "" && scale > 0;
	// A crop makes another picture: over each other they would show two places as one.
	const lies = split?.lies;
	const isAlike = lies !== undefined || (shown.width === other.width && shown.height === other.height);
	const [left, top] = [
		size.width / 2 + view.x - (wide * view.zoom) / 2,
		size.height / 2 + view.y - (high * view.zoom) / 2,
	];
	const extent = {
		...{ left: Math.max(0, left), right: Math.min(size.width, left + wide * view.zoom) },
		...{ top: Math.max(0, top), bottom: Math.min(size.height, top + high * view.zoom) },
	};
	/** The line's place in the whole picture. */
	const part = split?.isWhole ? 1 : (extent.left + at * (extent.right - extent.left) - left) / (wide * view.zoom);

	return (
		<div className={styles.viewer}>
			<div
				aria-label={e("viewer")}
				className={styles.stage}
				data-viewer=""
				data-zoomed={view.zoom > 1 || (children !== undefined && !loose) ? "" : undefined}
				onClick={onClick}
				onContextMenu={(event) => {
					// What a phone opens for a finger held down.
					if (hold.current.isHeld) event.preventDefault();
				}}
				onKeyDown={onKeyDown}
				onPointerCancel={letGo}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={letGo}
				ref={stage}
				role="application"
				// biome-ignore lint/a11y/noNoninteractiveTabindex: the picture is moved and zoomed by keys
				tabIndex={0}
			>
				<div
					className={styles.picture}
					style={{
						inlineSize: wide,
						blockSize: high,
						transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
					}}
				>
					{loaded !== "" && (
						<img alt={alt} data-loaded={loaded === url ? "" : undefined} draggable={false} src={loaded} />
					)}
					{isBoth && isAlike && (
						<div className={styles.half} data-half="" style={{ clipPath: `inset(0 ${(1 - part) * 100}% 0 0)` }}>
							<img alt="" draggable={false} src={other.url} style={lies && laid(lies, scale)} />
						</div>
					)}
					{loaded !== "" && scale > 0 && children?.(1 / (scale * view.zoom))}
				</div>
				{isBoth && isAlike && !split.isWhole && <SplitLine at={at} extent={extent} onAt={setAt} split={split} />}
				{isBoth && isAlike && split.isWhole && (
					<output
						className={styles.sideName}
						data-side="whole"
						style={{ left: extent.left + 8, insetBlockStart: extent.bottom - 8, transform: "translateY(-100%)" }}
					>
						{split.left}
					</output>
				)}
				{isBoth && !isAlike && (
					<output className={styles.badge} data-not-alike="">
						{e("notAlike")}
					</output>
				)}
				{note}
			</div>
			<div className={styles.zoom}>
				<IconButton aria-label={e("zoomOut")} onClick={() => look((now) => zoomedBy(now, 0.8, 0, 0))}>
					<span aria-hidden="true" className={styles.minus} />
				</IconButton>
				<Button density="compact" hierarchy="tertiary" onClick={() => setView(FITTED)}>
					{e("fit")}
				</Button>
				<IconButton aria-label={e("zoomIn")} onClick={() => look((now) => zoomedBy(now, 1.25, 0, 0))}>
					<AddIcon />
				</IconButton>
				<output data-zoom="">{e("zoom", String(Math.round(scale * view.zoom * 100)))}</output>
			</div>
		</div>
	);
}
