// The canvas's geometry, without a page: where tiles start, where the wires between them run, and the camera.
import type { Layout, Place, TileName } from "../contract.ts";

export const TILE_NAMES: readonly TileName[] = [
	...(["lights", "calibration", "parameters", "monitor", "protocol", "statistics", "runs"] as const),
];
export const TILE_WIDTH: Readonly<Record<TileName, number>> = {
	lights: 350,
	calibration: 350,
	parameters: 400,
	monitor: 390,
	protocol: 430,
	runs: 390,
	statistics: 430,
};

/** How high the tiles usually are once they are filled: room the view leaves them while they load. */
export const TILE_ROOM: Readonly<Record<TileName, number>> = {
	lights: 400,
	calibration: 400,
	parameters: 640,
	monitor: 620,
	protocol: 380,
	runs: 520,
	statistics: 360,
};

const at = (x: number, y: number): Place => ({ x, y, folded: false });
export const START_LAYOUT: Layout = {
	lights: at(0, 0),
	calibration: at(0, 640),
	parameters: at(470, 0),
	monitor: at(990, 0),
	runs: at(990, 640),
	statistics: at(1500, 160),
	protocol: at(1500, 640),
};

/** Where the first version put its tiles. */
const FIRST_LAYOUT: Readonly<Record<string, Place>> = {
	monitor: at(0, 0),
	runs: at(0, 620),
	statistics: at(510, 160),
};
const isPlace = (value: unknown): value is Place => {
	const { x, y, folded } = (typeof value === "object" && value !== null ? value : {}) as Partial<Place>;
	return Number.isInteger(x) && Number.isInteger(y) && typeof folded === "boolean";
};

/**
 * A layout stored by version `from`, with the tiles that came since. Of the first version's, one nobody arranged gets
 * the new start; in an arranged one the old tiles stay where they are and the new ones stand to their left. The
 * protocol came with version 3 and gets a place that is free.
 */
export function layoutOf(old: unknown, from = 1): Layout {
	const stored = (typeof old === "object" && old !== null ? old : {}) as Readonly<Record<string, unknown>>;
	if (from >= 2) {
		// A place that isn't there or none at all: the start's.
		const places = Object.fromEntries(
			TILE_NAMES.flatMap((name) => (isPlace(stored[name]) ? [[name, stored[name]]] : [])),
		);
		return withProtocol({ ...START_LAYOUT, ...places });
	}
	const kept = Object.keys(FIRST_LAYOUT).filter((name) => isPlace(stored[name]));
	const places = Object.fromEntries(kept.map((name) => [name, stored[name] as Place]));
	const untouched = kept.every((name) => JSON.stringify(places[name]) === JSON.stringify(FIRST_LAYOUT[name]));
	if (kept.length === 0 || untouched) return START_LAYOUT;
	const left = Math.min(...kept.map((name) => places[name]!.x));
	const top = Math.min(...kept.map((name) => places[name]!.y));
	const beside = ({ x, y }: Place): Place => at(snap(left - 990 + x), snap(top + y));
	const { lights, calibration, parameters } = START_LAYOUT;
	return withProtocol({
		...START_LAYOUT,
		...places,
		lights: beside(lights),
		calibration: beside(calibration),
		parameters: beside(parameters),
	});
}

/** How high a tile is about, where nobody measured it. */
const HEIGHTS: Readonly<Record<TileName, number>> = {
	lights: 600,
	calibration: 460,
	parameters: 640,
	monitor: 600,
	protocol: 460,
	runs: 520,
	statistics: 460,
};
const FOLDED = 90;
const GAP = 20;

/** `layout` with its protocol moved to a place no other tile covers: near the run monitor, whose wire it takes. */
function withProtocol(layout: Layout): Layout {
	const boxes = TILE_NAMES.filter((name) => name !== "protocol").map((name): Box => {
		const { x, y, folded } = layout[name];
		return { x, y, width: TILE_WIDTH[name], height: folded ? FOLDED : HEIGHTS[name] };
	});
	const [width, height] = [TILE_WIDTH.protocol, HEIGHTS.protocol];
	const isFree = ({ x, y }: Place) =>
		[x, y, x + width, y + height].every((edge) => Math.abs(edge) <= 20_000) &&
		boxes.every(
			(box) =>
				x >= box.x + box.width + GAP ||
				x + width + GAP <= box.x ||
				y >= box.y + box.height + GAP ||
				y + height + GAP <= box.y,
		);
	const { monitor, statistics } = layout;
	const right = monitor.x + TILE_WIDTH.monitor + 120;
	const spots: Place[] = [
		START_LAYOUT.protocol,
		at(statistics.x, statistics.y + (statistics.folded ? FOLDED : HEIGHTS.statistics) + GAP),
		at(right, monitor.y),
		at(monitor.x, monitor.y + (monitor.folded ? FOLDED : HEIGHTS.monitor) + GAP),
	];
	// Then ever further from the monitor. Six tiles can't cover all of it.
	for (let ring = 0; ring < 80; ring += 1) {
		for (const [dx, dy] of [
			[1, 0],
			[1, 1],
			[0, 1],
			[-1, 1],
			[-1, 0],
			[-1, -1],
			[0, -1],
			[1, -1],
		] as const) {
			spots.push(at(monitor.x + dx * (ring + 1) * 500, monitor.y + dy * (ring + 1) * 500));
		}
	}
	const { x, y } = spots.find(isFree) ?? START_LAYOUT.protocol;
	return { ...layout, protocol: at(snap(x), snap(y)) };
}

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
