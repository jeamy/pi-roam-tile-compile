// The canvas's geometry, without a page: where tiles start, where the wires between them run, and the camera.
import type { Layout, TileName } from "../contract.ts";

export const TILE_NAMES: readonly TileName[] = ["monitor", "runs", "statistics"];
export const TILE_WIDTH: Readonly<Record<TileName, number>> = { monitor: 390, runs: 390, statistics: 430 };

export const START_LAYOUT: Layout = {
	monitor: { x: 0, y: 0, folded: false },
	runs: { x: 0, y: 620, folded: false },
	statistics: { x: 510, y: 160, folded: false },
};

/** The steps a tile moves in. */
export const STEP = 10;
export const snap = (at: number) => Math.max(-20_000, Math.min(20_000, Math.round(at / STEP) * STEP));

export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Camera = { readonly x: number; readonly y: number; readonly zoom: number };
type Size = { readonly width: number; readonly height: number };

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2;

/** The camera that shows every box in a stage of `size`, never larger than life. */
export function fit(boxes: readonly Box[], { width, height }: Size): Camera {
	if (boxes.length === 0 || width === 0 || height === 0) return { x: 0, y: 0, zoom: 1 };
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	const wide = Math.max(...boxes.map((box) => box.x + box.width)) - left;
	const high = Math.max(...boxes.map((box) => box.y + box.height)) - top;
	const zoom = Math.max(MIN_ZOOM, Math.min(1, (width - 70) / wide, (height - 90) / high));
	return {
		zoom,
		x: (width - wide * zoom) / 2 - left * zoom,
		y: Math.max(18, (height - 45 - high * zoom) / 2) - top * zoom,
	};
}

/** `camera` zoomed to `zoom` with the stage's point `x`, `y` staying where it is. */
export function zoomed(camera: Camera, zoom: number, x: number, y: number): Camera {
	const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
	const by = next / camera.zoom;
	return { zoom: next, x: x - (x - camera.x) * by, y: y - (y - camera.y) * by };
}

/** The y of a tile's port, from its top. */
const PORT = 20;

export type Wire = {
	readonly path: string;
	readonly label: { readonly x: number; readonly y: number };
	/** Its ends where it runs between a tile's foot and another's top, not between their sides. */
	readonly ends: readonly { readonly x: number; readonly y: number }[];
};

/** The wire from tile `a` to tile `b`: from side to side, or down from one to the other where they stand in a column. */
export function wire(a: Box, b: Box): Wire {
	if (Math.abs(a.x - b.x) < 160) {
		const up = b.y < a.y;
		const from = { x: a.x + a.width / 2, y: up ? a.y : a.y + a.height };
		const to = { x: b.x + b.width / 2, y: up ? b.y + b.height : b.y };
		const middle = (from.y + to.y) / 2;
		return {
			path: `M${from.x} ${from.y}C${from.x} ${middle} ${to.x} ${middle} ${to.x} ${to.y}`,
			label: { x: (from.x + to.x) / 2, y: middle + 4 },
			ends: [from, to],
		};
	}
	const from = { x: a.x + a.width + 6, y: a.y + PORT };
	const to = { x: b.x - 6, y: b.y + PORT };
	const pull = Math.max(50, Math.abs(to.x - from.x) / 2);
	// A level wire carries its name above its middle, a steep one near its start.
	const level = Math.abs(from.y - to.y) < 30;
	const at = level ? 0.5 : 0.27;
	const [p, q, r, s] = [(1 - at) ** 3, 3 * (1 - at) ** 2 * at, 3 * (1 - at) * at ** 2, at ** 3];
	return {
		path: `M${from.x} ${from.y}C${from.x + pull} ${from.y} ${to.x - pull} ${to.y} ${to.x} ${to.y}`,
		label: {
			x: p * from.x + q * (from.x + pull) + r * (to.x - pull) + s * to.x,
			y: (p + q) * from.y + (r + s) * to.y + (level ? -9 : 4),
		},
		ends: [],
	};
}
