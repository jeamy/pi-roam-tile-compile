// The frame of a crop over the picture, in the picture's pixels: dragged, sized at its corners and sides, and turned.
// Every value is a field beside the picture too, for keys and exact numbers.
import { type PointerEvent, useRef } from "react";
import styles from "./editor.module.css";
import { type Crop, cornersOf, cropWithin } from "./operations.ts";
import { useEditorWords } from "./words.ts";

const HANDLES = [
	...([
		[-1, -1],
		[0, -1],
		[1, -1],
		[1, 0],
	] as const),
	...([
		[1, 1],
		[0, 1],
		[-1, 1],
		[-1, 0],
	] as const),
];
/** Half of what a finger needs to hit, in the screen's pixels. */
const FINGER = 22;
/** A side of the frame in the picture's pixels, at least. */
const LEAST = 8;

type Pull = {
	readonly kind: "move" | "turn" | readonly [x: number, y: number];
	readonly crop: Crop;
	readonly x: number;
	readonly y: number;
};

export function CropFrame(props: {
	readonly crop: Crop;
	readonly width: number;
	readonly height: number;
	readonly pixel: number;
	readonly onCrop: (crop: Crop) => void;
}) {
	const { crop, width, height, pixel, onCrop } = props;
	const e = useEditorWords();
	const drawn = useRef<SVGSVGElement>(null);
	const pull = useRef<Pull>(undefined);
	const { cx, cy, w, h, angle } = crop;
	const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
	const place = (x: number, y: number) => ({ x: cx + x * cos - y * sin, y: cy + x * sin + y * cos });
	const at = (event: PointerEvent) => {
		const box = drawn.current!.getBoundingClientRect();
		return {
			x: ((event.clientX - box.left) / box.width) * width,
			y: ((event.clientY - box.top) / box.height) * height,
		};
	};
	const take = (kind: Pull["kind"]) => (event: PointerEvent<SVGElement>) => {
		if (event.button !== 0) return;
		// The picture under it stays where it is.
		event.stopPropagation();
		event.currentTarget.setPointerCapture(event.pointerId);
		pull.current = { kind, crop, ...at(event) };
	};
	const drag = (event: PointerEvent<SVGElement>) => {
		if (pull.current === undefined) return;
		event.stopPropagation();
		const { kind, crop: from, ...start } = pull.current;
		const now = at(event);
		const [dx, dy] = [now.x - start.x, now.y - start.y];
		const put = (part: Partial<Crop>) => onCrop(cropWithin({ ...from, ...part }, width, height));
		if (kind === "move") return put({ cx: from.cx + dx, cy: from.cy + dy });
		if (kind === "turn") return put({ angle: (Math.atan2(now.y - from.cy, now.x - from.cx) * 180) / Math.PI + 90 });
		// Sized along its own sides, the opposite one staying where it is.
		const [along, down] = [dx * cos + dy * sin, -dx * sin + dy * cos];
		const wide = Math.max(LEAST, Math.min(width, from.w + kind[0] * along));
		const high = Math.max(LEAST, Math.min(height, from.h + kind[1] * down));
		const [mx, my] = [(kind[0] * (wide - from.w)) / 2, (kind[1] * (high - from.h)) / 2];
		put({ w: wide, h: high, cx: from.cx + mx * cos - my * sin, cy: from.cy + mx * sin + my * cos });
	};
	const letGo = () => {
		pull.current = undefined;
	};
	const hold = (kind: Pull["kind"]) => ({
		onLostPointerCapture: letGo,
		onPointerCancel: letGo,
		onPointerDown: take(kind),
		onPointerMove: drag,
		onPointerUp: letGo,
	});
	const corners = cornersOf(crop).map((corner) => corner.join(" "));
	// Above the frame, or inside it where the picture ends before.
	const above = place(0, -h / 2 - 28 * pixel);
	const hasRoom = above.x >= 0 && above.y >= 0 && above.x <= width && above.y <= height;
	const turn = hasRoom ? above : place(0, -h / 2 + Math.min(h / 2 - 4 * pixel, 40 * pixel));
	const top = place(0, -h / 2);
	return (
		<svg
			aria-label={e("cropFrame")}
			className={styles.crop}
			ref={drawn}
			role="img"
			viewBox={`0 0 ${width} ${height}`}
		>
			<path className={styles.outside} d={`M0 0H${width}V${height}H0ZM${corners.join("L")}Z`} fillRule="evenodd" />
			<path className={styles.frame} d={`M${corners.join("L")}Z`} data-crop-frame="" {...hold("move")} />
			<path className={styles.arm} d={`M${top.x} ${top.y}L${turn.x} ${turn.y}`} />
			<circle className={styles.handle} cx={turn.x} cy={turn.y} r={9 * pixel} />
			<circle
				className={styles.grasp}
				cx={turn.x}
				cy={turn.y}
				data-crop-turn=""
				r={FINGER * pixel}
				{...hold("turn")}
			>
				<title>{e("cropTurn")}</title>
			</circle>
			{HANDLES.map(([x, y]) => {
				const spot = place((x * w) / 2, (y * h) / 2);
				return (
					<g key={`${x},${y}`}>
						<circle className={styles.handle} cx={spot.x} cy={spot.y} r={9 * pixel} />
						<circle
							className={styles.grasp}
							cx={spot.x}
							cy={spot.y}
							data-crop-handle={`${x},${y}`}
							r={Math.max(9, Math.min(FINGER, (x === 0 ? w : y === 0 ? h : Infinity) / pixel / 6)) * pixel}
							{...hold([x, y])}
						>
							<title>{e("cropCorner")}</title>
						</circle>
					</g>
				);
			})}
		</svg>
	);
}
