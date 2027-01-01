// The canvas's geometry, without a page: where tiles start, where the wires between them run, and the camera.
import type { Device, Layout, Place, TileName } from "../contract.ts";

type Row = {
	readonly width: number;
	/** How high it usually is once it is filled: room the view leaves it while it loads. */
	readonly room: number;
	/** How high it is at most, about: where nobody measured it. */
	readonly height: number;
	/** Where a new table has it. */
	readonly start: readonly [x: number, y: number];
	/** Its column and row when the table is tidied: the work goes from left to right. */
	readonly cell: readonly [column: number, row: number];
	/** How far below its row's top it then stands: room for a wire that runs past it. */
	readonly drop?: number;
	/** Seldom used: a new table has it folded. */
	readonly folded?: true;
	/** The layout's version it came with, where tables had others before. */
	readonly since?: number;
};

/** The tiles in the order of the work. A new one is a row here, a place in `Layout` and a name in `messages.ts`. */
const TILES: Readonly<Record<TileName, Row>> = {
	lights: { width: 350, room: 400, height: 600, start: [0, 0], cell: [0, 0] },
	calibration: { width: 350, room: 400, height: 460, start: [0, 640], cell: [0, 1] },
	parameters: { width: 400, room: 640, height: 640, start: [470, 0], cell: [1, 0] },
	monitor: { width: 390, room: 620, height: 600, start: [990, 0], cell: [2, 0] },
	protocol: { width: 430, room: 380, height: 460, start: [1500, 640], cell: [3, 1], since: 3 },
	statistics: { width: 430, room: 360, height: 460, start: [1500, 160], cell: [3, 0], drop: 160 },
	runs: { width: 390, room: 520, height: 520, start: [990, 640], cell: [2, 1] },
	editor: { width: 430, room: 480, height: 560, start: [2050, 0], cell: [4, 0], since: 4 },
	tools: { width: 430, room: 330, height: 460, start: [2050, 640], cell: [4, 1], folded: true, since: 4 },
	ai: { width: 430, room: 520, height: 560, start: [470, 830], cell: [1, 1], folded: true, since: 4 },
};

// Casts: the names of `TILES` are those of every tile.
export const TILE_NAMES = Object.keys(TILES) as readonly TileName[];
const each = <T>(of: (row: Row) => T) =>
	Object.fromEntries(TILE_NAMES.map((name) => [name, of(TILES[name])])) as Readonly<Record<TileName, T>>;
export const TILE_WIDTH = each(({ width }) => width);
export const TILE_ROOM = each(({ room }) => room);
const HEIGHTS = each(({ height }) => height);

const at = (x: number, y: number): Place => ({ x, y, folded: false });
export const START_LAYOUT: Layout = each(({ start: [x, y], folded = false }) => ({ ...at(x, y), folded }));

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
 * later ones (`since`) each get a place that is free.
 */
export function layoutOf(old: unknown, from = 1): Layout {
	const stored = (typeof old === "object" && old !== null ? old : {}) as Readonly<Record<string, unknown>>;
	if (from >= 2) {
		// A place that isn't there or none at all: the start's.
		const places = Object.fromEntries(
			TILE_NAMES.flatMap((name) => (isPlace(stored[name]) ? [[name, stored[name]]] : [])),
		);
		return withLater({ ...START_LAYOUT, ...places }, from);
	}
	const kept = Object.keys(FIRST_LAYOUT).filter((name) => isPlace(stored[name]));
	const places = Object.fromEntries(kept.map((name) => [name, stored[name] as Place]));
	const untouched = kept.every((name) => JSON.stringify(places[name]) === JSON.stringify(FIRST_LAYOUT[name]));
	if (kept.length === 0 || untouched) return START_LAYOUT;
	const left = Math.min(...kept.map((name) => places[name]!.x));
	const top = Math.min(...kept.map((name) => places[name]!.y));
	const beside = ({ x, y }: Place): Place => at(snap(left - 990 + x), snap(top + y));
	const { lights, calibration, parameters } = START_LAYOUT;
	return withLater(
		{
			...START_LAYOUT,
			...places,
			lights: beside(lights),
			calibration: beside(calibration),
			parameters: beside(parameters),
		},
		from,
	);
}

const FOLDED = 90;
const GAP = 20;

/**
 * `layout` with the later tile `name` moved to a place no other tile covers, `others` left out: its start, else near the
 * run monitor, whose wire it takes.
 */
function placed(layout: Layout, name: TileName, others: readonly TileName[]): Layout {
	const boxes = TILE_NAMES.filter((one) => one !== name && !others.includes(one)).map((one): Box => {
		const { x, y, folded } = layout[one];
		return { x, y, width: TILE_WIDTH[one], height: folded ? FOLDED : HEIGHTS[one] };
	});
	const [width, height] = [TILE_WIDTH[name], HEIGHTS[name]];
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
		START_LAYOUT[name],
		at(statistics.x, statistics.y + (statistics.folded ? FOLDED : HEIGHTS.statistics) + GAP),
		at(right, monitor.y),
		at(monitor.x, monitor.y + (monitor.folded ? FOLDED : HEIGHTS.monitor) + GAP),
	];
	// Then ever further from the monitor. A few tiles can't cover all of it.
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
	const { x, y } = spots.find(isFree) ?? START_LAYOUT[name];
	return { ...layout, [name]: { ...at(snap(x), snap(y)), folded: TILES[name].folded ?? false } };
}

/** `layout` as version `from` had it, with free places for the tiles that came since. */
function withLater(layout: Layout, from: number): Layout {
	const since = (name: TileName) => TILES[name].since ?? 0;
	const later = TILE_NAMES.filter((name) => since(name) > from).sort((a, b) => since(a) - since(b));
	return later.reduce((now, name, n) => placed(now, name, later.slice(n + 1)), layout);
}

/** Between the columns of a tidied table: room for the wires and their names. */
const APART = 120;

/**
 * `layout` tidied: in columns along the work, each row below the highest tile of the one above. `heights`: how high the
 * tiles are, where a page measured them. A folded tile stays folded.
 */
export function tidied(
	layout: Layout,
	heights: Readonly<Partial<Record<TileName, number>>> = {},
	device: Device = "desktop",
): Layout {
	if (device !== "desktop") return stacked(layout, heights, COLUMNS[device]);
	const dropOf = (name: TileName) => TILES[name].drop ?? 0;
	const highOf = (name: TileName) => {
		if (layout[name].folded) return dropOf(name) + (heights[name] ?? FOLDED);
		// One that isn't filled yet gets the room it will need.
		return dropOf(name) + Math.max(heights[name] ?? HEIGHTS[name], TILE_ROOM[name]);
	};
	const before = (axis: 0 | 1, name: TileName, sizeOf: (name: TileName) => number, gap: number) => {
		let sum = 0;
		for (let n = 0; n < TILES[name].cell[axis]; n += 1) {
			const there = TILE_NAMES.filter((one) => TILES[one].cell[axis] === n);
			sum += Math.max(0, ...there.map(sizeOf)) + gap;
		}
		return Math.ceil(sum / STEP) * STEP;
	};
	return Object.fromEntries(
		TILE_NAMES.map((name) => [
			name,
			{
				x: before(0, name, (one) => TILE_WIDTH[one], APART),
				y: before(1, name, highOf, 2 * GAP) + dropOf(name),
				folded: layout[name].folded,
			},
		]),
	) as Layout;
}

/**
 * The columns of the tiles where there is less width: on a phone what is prepared, what runs, and what comes of it; on a
 * tablet one more. A phone held sideways has little height: two tiles below each other.
 */
const COLUMNS: Readonly<Record<Exclude<Device, "desktop">, readonly (readonly TileName[])[]>> = {
	phone: [
		["lights", "calibration", "parameters"],
		["monitor", "protocol", "runs"],
		["statistics", "editor", "tools", "ai"],
	],
	sideways: [
		["lights", "calibration"],
		["parameters", "tools"],
		["monitor", "protocol"],
		["statistics", "runs"],
		["editor", "ai"],
	],
	tablet: [
		["lights", "calibration", "ai"],
		["parameters", "runs"],
		["monitor", "protocol"],
		["statistics", "editor", "tools"],
	],
};
/** Between stacked tiles: room for a wire and its name. */
const BELOW = 70;

function stacked(
	layout: Layout,
	heights: Readonly<Partial<Record<TileName, number>>>,
	columns: readonly (readonly TileName[])[],
): Layout {
	const places: Partial<Record<TileName, Place>> = {};
	let x = 0;
	for (const column of columns) {
		let y = 0;
		for (const name of column) {
			const { folded } = layout[name];
			places[name] = { x, y, folded };
			const high = folded ? (heights[name] ?? FOLDED) : Math.max(heights[name] ?? HEIGHTS[name], TILE_ROOM[name]);
			y = Math.ceil((y + high + BELOW) / STEP) * STEP;
		}
		x += Math.max(...column.map((name) => TILE_WIDTH[name])) + 90;
	}
	return { ...layout, ...places };
}

/** The steps a tile moves in. */
export const STEP = 10;
export const snap = (at: number) => Math.max(-20_000, Math.min(20_000, Math.round(at / STEP) * STEP));

/** From afar a tile is small by itself: there none is folded to begin with. */
const unfolded = each(({ start: [x, y] }) => at(x, y)) as Layout;
const START = {
	desktop: START_LAYOUT,
	tablet: tidied(unfolded, {}, "tablet"),
	phone: tidied(unfolded, {}, "phone"),
	sideways: tidied(unfolded, {}, "sideways"),
} satisfies Record<Device, Layout>;
/** Where the tiles stand on such a page until someone moves them. */
export const startOn = (device: Device): Layout => START[device];

export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Camera = { readonly x: number; readonly y: number; readonly zoom: number };
type Size = { readonly width: number; readonly height: number };

const MIN_ZOOM = 0.2;
/** On a phone all tiles are shown, however small. */
const MIN_ZOOM_TOUCH = 0.14;
const MAX_ZOOM = 2;

/**
 * Kept free around the tiles: `foot` and `side` are for the buttons below and, on a phone held sideways, beside them,
 * `head` for the choice of the view that a phone has above them.
 */
type Margins = {
	readonly sides: number;
	readonly ends: number;
	readonly foot: number;
	readonly side: number;
	readonly head: number;
	readonly top: number;
};
const MARGINS: Readonly<Record<Device, Margins>> = {
	desktop: { sides: 70, ends: 90, foot: 45, side: 0, head: 0, top: 18 },
	tablet: { sides: 20, ends: 84, foot: 64, side: 0, head: 0, top: 10 },
	phone: { sides: 20, ends: 142, foot: 68, side: 0, head: 58, top: 66 },
	sideways: { sides: 108, ends: 20, foot: 0, side: 92, head: 0, top: 10 },
};

/** The camera that shows every box in a stage of `size`, never larger than life. */
export function fit(boxes: readonly Box[], { width, height }: Size, device: Device = "desktop"): Camera {
	const { sides, ends, foot, side, head, top: above } = MARGINS[device];
	if (boxes.length === 0 || width === 0 || height === 0) return { x: 0, y: 0, zoom: 1 };
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	const wide = Math.max(...boxes.map((box) => box.x + box.width)) - left;
	const high = Math.max(...boxes.map((box) => box.y + box.height)) - top;
	const least = device === "desktop" ? MIN_ZOOM : MIN_ZOOM_TOUCH;
	const zoom = Math.max(least, Math.min(1, (width - sides) / wide, (height - ends) / high));
	return {
		zoom,
		x: (width - side - wide * zoom) / 2 - left * zoom,
		y: Math.max(above, (height + head - foot - high * zoom) / 2) - top * zoom,
	};
}

/** So much of the table, in pixels, stays in sight however far a finger pushes it. */
const STAYS = 70;
/** `camera` with some of `boxes` in a stage of `size`. */
export function kept(camera: Camera, boxes: readonly Box[], size: Size): Camera {
	const { zoom } = camera;
	const within = (at: number, low: number, high: number, room: number) =>
		Math.max(STAYS - high * zoom, Math.min(room - STAYS - low * zoom, at));
	return {
		zoom,
		x: within(camera.x, Math.min(...boxes.map((b) => b.x)), Math.max(...boxes.map((b) => b.x + b.width)), size.width),
		y: within(
			camera.y,
			Math.min(...boxes.map((b) => b.y)),
			Math.max(...boxes.map((b) => b.y + b.height)),
			size.height,
		),
	};
}

/** Farther than this a tile shows its name, its state and one figure. */
const FAR: Readonly<Record<Device, number>> = { desktop: 0.3, tablet: 0.6, phone: 0.6, sideways: 0.6 };
/** Whether tiles are seen from afar at `zoom`. `was`: how it is now; it changes back only well beyond the border. */
export const isFar = (zoom: number, device: Device, was: boolean) => zoom < FAR[device] * (was ? 1.12 : 1);

/** Smaller than this a tile's text can't be read. */
const READABLE = 0.7;

/**
 * The camera a table opens with: all of it where its text can be read then, else the middle of the work, which is setting
 * parameters and following the run.
 */
export function opening(boxes: Readonly<Record<TileName, Box>>, size: Size, device: Device = "desktop"): Camera {
	const all = fit(Object.values(boxes), size, device);
	// Fingers begin with the whole table: a tap opens what is meant.
	if (device !== "desktop" || size.width === 0 || all.zoom >= READABLE) return all;
	const { parameters, monitor } = boxes;
	const [left, top] = [Math.min(parameters.x, monitor.x), Math.min(parameters.y, monitor.y)];
	const right = Math.max(parameters.x + parameters.width, monitor.x + monitor.width);
	const together = (right - left) * READABLE <= size.width - 40;
	const middle = together ? (left + right) / 2 : monitor.x + monitor.width / 2;
	// Far apart, the run alone.
	const above = together && Math.abs(parameters.y - monitor.y) * READABLE < size.height / 2 ? top : monitor.y;
	return { zoom: READABLE, x: size.width / 2 - middle * READABLE, y: 30 - above * READABLE };
}

/** `camera` zoomed to `zoom` with the stage's point `x`, `y` staying where it is. */
export function zoomed(camera: Camera, zoom: number, x: number, y: number): Camera {
	const next = Math.min(MAX_ZOOM, Math.max(Math.min(MIN_ZOOM, camera.zoom), zoom));
	const by = next / camera.zoom;
	return { zoom: next, x: x - (x - camera.x) * by, y: y - (y - camera.y) * by };
}

/** The y of a tile's port, from its top. */
const PORT = 20;
/** The y where a wire that runs back to the left begins and ends. */
const BACK = 54;
/** How far right of the middle a wire that runs up a column is. */
const BESIDE = 100;

type Spot = { readonly x: number; readonly y: number };
/** Whether `one` stands in the column of `a` and `b`, below the upper and above the lower. */
const isBetween = (one: Box, a: Box, b: Box) =>
	one !== a && one !== b && Math.abs(one.x - a.x) < 160 && one.y > Math.min(a.y, b.y) && one.y < Math.max(a.y, b.y);

export type Wire = {
	readonly path: string;
	readonly label: { readonly x: number; readonly y: number };
	/** Its ends where it runs between a tile's foot and another's top, not between their sides. */
	readonly ends: readonly { readonly x: number; readonly y: number }[];
};

/**
 * The wire from tile `a` to tile `b`: from side to side, or down from one to the other where they stand in a column. In
 * a column it goes around those of `others` that stand between the two.
 */
export function wire(a: Box, b: Box, others: readonly Box[] = []): Wire {
	if (Math.abs(a.x - b.x) < 160 && others.some((one) => isBetween(one, a, b))) {
		const [from, to] = [a, b].map((box) => ({ x: box.x, y: box.y + BACK })) as [Spot, Spot];
		const out = Math.min(from.x, to.x) - 62;
		return {
			path: `M${from.x} ${from.y}C${out} ${from.y} ${out} ${to.y} ${to.x} ${to.y}`,
			label: { x: out + 16, y: (from.y + to.y) / 2 },
			ends: [from, to],
		};
	}
	if (Math.abs(a.x - b.x) < 160) {
		const up = b.y < a.y;
		// Beside the wire that may come down between the same two.
		const beside = up ? BESIDE : 0;
		const from = { x: a.x + a.width / 2 + beside, y: up ? a.y : a.y + a.height };
		const to = { x: b.x + b.width / 2 + beside, y: up ? b.y + b.height : b.y };
		const middle = (from.y + to.y) / 2;
		return {
			path: `M${from.x} ${from.y}C${from.x} ${middle} ${to.x} ${middle} ${to.x} ${to.y}`,
			label: { x: (from.x + to.x) / 2, y: middle + 4 },
			ends: [from, to],
		};
	}
	if (b.x + b.width < a.x) {
		// Back to a tile on the left: from side to side as well, below the wires that come from there.
		const from = { x: a.x, y: a.y + BACK };
		const to = { x: b.x + b.width, y: b.y + BACK };
		const pull = Math.max(50, (from.x - to.x) / 2);
		return {
			path: `M${from.x} ${from.y}C${from.x - pull} ${from.y} ${to.x + pull} ${to.y} ${to.x} ${to.y}`,
			label: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - 9 },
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
