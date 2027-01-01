// The curve of all channels and, where wanted, one of each: points set, dragged and removed by pointer or keys. The line
// is only drawn here; the picture is the backend's.
import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { useWords } from "../words.ts";
import styles from "./editor.module.css";
import { type Curves, curveAt, POINTS_MOST, type Point } from "./operations.ts";
import { useEditorWords } from "./words.ts";

type Channel = "all" | "r" | "g" | "b";
const SIZE = 240;
const CHANNELS = ["all", "r", "g", "b"] as const;
const NAMES = { all: "channelAll", r: "channelR", g: "channelG", b: "channelB" } as const;

export function CurvesEditor(props: { readonly curves: Curves; readonly onCurves: (curves: Curves) => void }) {
	const { curves, onCurves } = props;
	const [e, t] = [useEditorWords(), useWords()];
	const [channel, setChannel] = useState<Channel>("all");
	const [chosen, choose] = useState(2);
	const drawn = useRef<HTMLDivElement>(null);
	const dragging = useRef(false);
	const points = curves[channel] ?? curves.all;
	const at = Math.min(chosen, points.length - 1);
	const put = (next: readonly Point[]) => onCurves({ ...curves, [channel]: next });
	/** Moves a point, between its neighbours; the first and last keep their side. */
	const move = (index: number, x: number, y: number) => {
		const [before, after] = [points[index - 1]?.[0], points[index + 1]?.[0]];
		const own = points[index]![0];
		const across =
			before === undefined || after === undefined ? own : Math.max(before + 0.005, Math.min(after - 0.005, x));
		put(points.map((point, n) => (n === index ? [across, Math.max(0, Math.min(1, y))] : point)));
	};
	const add = (x: number, y: number) => {
		if (points.length >= POINTS_MOST || points.some((point) => Math.abs(point[0] - x) < 0.01)) return;
		const next = [...points, [x, y] as const].sort((a, b) => a[0] - b[0]);
		put(next);
		choose(next.findIndex((point) => point[0] === x));
		return next;
	};
	const remove = () => {
		if (at === 0 || at === points.length - 1 || points.length <= 2) return;
		put(points.filter((_, n) => n !== at));
		choose(at - 1);
	};
	const spot = (event: PointerEvent): Point => {
		const box = drawn.current!.getBoundingClientRect();
		return [
			Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
			Math.max(0, Math.min(1, 1 - (event.clientY - box.top) / box.height)),
		];
	};
	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		const [x, y] = spot(event);
		// As near as a finger hits, and the nearest of them.
		const { width } = drawn.current!.getBoundingClientRect();
		const reach = event.pointerType === "mouse" ? 0.07 : Math.max(0.07, 24 / Math.max(1, width));
		const far = points.map((point) => Math.hypot(point[0] - x, point[1] - y));
		const closest = far.indexOf(Math.min(...far));
		const near = far[closest]! < reach ? closest : -1;
		dragging.current = true;
		if (near === -1) add(x, y);
		else choose(near);
	};
	const onPointerMove = (event: PointerEvent) => {
		if (dragging.current) move(at, ...spot(event));
	};
	const letGo = () => {
		dragging.current = false;
	};
	const onKeyDown = (event: KeyboardEvent) => {
		const by = event.shiftKey ? 0.05 : 0.01;
		const [x, y] = points[at]!;
		if (event.key === "ArrowUp") move(at, x, y + by);
		else if (event.key === "ArrowDown") move(at, x, y - by);
		else if (event.key === "ArrowLeft") move(at, x - by, y);
		else if (event.key === "ArrowRight") move(at, x + by, y);
		else if (event.key === "PageUp") choose(Math.min(points.length - 1, at + 1));
		else if (event.key === "PageDown") choose(Math.max(0, at - 1));
		else if (event.key === "Delete" || event.key === "Backspace") remove();
		else return;
		event.preventDefault();
	};
	const line = (of: readonly Point[]) =>
		Array.from({ length: 81 }, (_, n) => {
			const x = n / 80;
			return `${n === 0 ? "M" : "L"}${(x * SIZE).toFixed(1)} ${((1 - curveAt(of, x)) * SIZE).toFixed(1)}`;
		}).join("");
	const [x, y] = points[at]!;
	return (
		<div className={styles.curves}>
			<SegmentedControl.Root
				aria-label={e("channel")}
				density="compact"
				onValueChange={([next]) => next !== undefined && setChannel(next)}
				value={[channel]}
			>
				{CHANNELS.map((one) => (
					<SegmentedControl.Item data-channel={one} key={one} value={one}>
						{e(NAMES[one])}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			<div
				aria-label={`${e("command", "curves")}, ${e(NAMES[channel])}`}
				aria-valuemax={1}
				aria-valuemin={0}
				aria-valuenow={y}
				aria-valuetext={`${e("curvePoint", at + 1)} ${e("curveAt", t("number", x, 2), t("number", y, 2))}`}
				className={styles.curve}
				data-curve-editor=""
				onKeyDown={onKeyDown}
				onLostPointerCapture={letGo}
				onPointerCancel={letGo}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={letGo}
				ref={drawn}
				role="slider"
				tabIndex={0}
			>
				<svg aria-hidden="true" viewBox={`0 0 ${SIZE} ${SIZE}`}>
					<path
						className={styles.lattice}
						d={`M${SIZE / 4} 0V${SIZE}M${SIZE / 2} 0V${SIZE}M${(SIZE * 3) / 4} 0V${SIZE}M0 ${SIZE / 4}H${SIZE}M0 ${SIZE / 2}H${SIZE}M0 ${(SIZE * 3) / 4}H${SIZE}`}
					/>
					{(["r", "g", "b"] as const).map(
						(one) =>
							one !== channel &&
							curves[one] !== undefined && (
								<path className={styles.line} d={line(curves[one])} data-of={one} key={one} />
							),
					)}
					<path className={styles.line} d={line(points)} data-own="" data-of={channel} />
					{points.map(([px, py], n) => (
						<circle
							className={styles.point}
							cx={px * SIZE}
							cy={(1 - py) * SIZE}
							data-chosen={n === at ? "" : undefined}
							// biome-ignore lint/suspicious/noArrayIndexKey: a point is its place in the curve
							key={n}
							r={n === at ? 7 : 5}
						/>
					))}
				</svg>
			</div>
			<p className={styles.quiet} data-curve-point="">
				{e("curvePoint", at + 1)}: {e("curveAt", t("number", x, 2), t("number", y, 2))}
			</p>
			<div className={styles.row}>
				<Button
					density="compact"
					hierarchy="secondary"
					onClick={() => {
						// In the widest gap, on the curve as it is.
						const gaps = points.slice(1).map((point, n) => ({ n, gap: point[0] - points[n]![0] }));
						const widest = gaps.reduce((a, b) => (b.gap > a.gap ? b : a));
						const middle = (points[widest.n]![0] + points[widest.n + 1]![0]) / 2;
						add(middle, curveAt(points, middle));
					}}
				>
					{e("addPoint")}
				</Button>
				<Button
					density="compact"
					disabled={at === 0 || at === points.length - 1}
					hierarchy="secondary"
					onClick={remove}
				>
					{e("removePoint")}
				</Button>
				{channel !== "all" && curves[channel] !== undefined && (
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => {
							const { [channel]: _own, ...others } = curves;
							onCurves(others as Curves);
						}}
					>
						{e("sameAsAll")}
					</Button>
				)}
			</div>
			<p className={styles.quiet}>{e("curveHint")}</p>
		</div>
	);
}
