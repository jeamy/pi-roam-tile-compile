// A picture that is zoomed and moved: by wheel, pointer, two fingers, keys and buttons. What lies over it (the frame of a
// crop) is drawn in the picture's own pixels, so it goes along.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { AddIcon } from "@earendil-works/pi-roam/v1/web";
import {
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import styles from "./editor.module.css";
import { useEditorWords } from "./words.ts";

/** Where the picture stands: `zoom` over fitting in, moved by `x` and `y` from the middle, in the screen's pixels. */
export type View = { readonly zoom: number; readonly x: number; readonly y: number };
export const FITTED: View = { zoom: 1, x: 0, y: 0 };
const MOST = 16;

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

export function Viewer(props: {
	readonly url: string;
	readonly alt: string;
	/** The picture's size; what is drawn over it counts in it. */
	readonly width: number;
	readonly height: number;
	/** Over the picture; `pixel`: how many of the picture's pixels one of the screen's is. */
	readonly children?: (pixel: number) => ReactNode;
	readonly note?: ReactNode;
}) {
	const { url, alt, width, height, children, note } = props;
	const e = useEditorWords();
	const stage = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ width: 0, height: 0 });
	const [view, setView] = useState(FITTED);
	// The picture shown stays until the next one is there.
	const [loaded, setLoaded] = useState("");
	useEffect(() => {
		if (url === "") return;
		let over = false;
		const image = new Image();
		image.onload = () => {
			if (!over) setLoaded(url);
		};
		image.src = url;
		return () => {
			over = true;
		};
	}, [url]);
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

	const fingers = useRef(new Map<number, { readonly x: number; readonly y: number }>());
	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
	};
	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const before = fingers.current.get(event.pointerId);
		if (before === undefined) return;
		const now = { x: event.clientX, y: event.clientY };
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
	const letGo = (event: PointerEvent) => fingers.current.delete(event.pointerId);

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

	return (
		<div className={styles.viewer}>
			<div
				aria-label={e("viewer")}
				className={styles.stage}
				data-viewer=""
				data-zoomed={view.zoom > 1 || children !== undefined ? "" : undefined}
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
					{loaded !== "" && scale > 0 && children?.(1 / (scale * view.zoom))}
				</div>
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
