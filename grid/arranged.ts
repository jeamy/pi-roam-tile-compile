// The tiles put in order for the page they are on: in columns along the work, as many as show all of them largest. A
// table that nobody arranged stands so on each page; **Tidy** saves it.
import type { Device, Layout, TileName } from "../contract.ts";
import { FOLDED, fit, roomAt, type Size, START_LAYOUT, STEP, TILE_NAMES, TILE_ROOM, TILE_WIDTH } from "./geometry.ts";

export type Heights = Readonly<Partial<Record<TileName, number>>>;
/** The names in each column. */
export type Columns = readonly (readonly TileName[])[];
export type Arranged = { readonly layout: Layout; readonly columns: Columns };

/** The work from left to right. What may be looked at any time stands where it leaves the others largest. */
const ORDERS: Columns = [
	["lights", "calibration", "parameters", "ai", "monitor", "runs", "statistics", "protocol", "editor", "tools"],
	["lights", "calibration", "ai", "parameters", "monitor", "protocol", "runs", "statistics", "editor", "tools"],
	["lights", "calibration", "parameters", "monitor", "protocol", "statistics", "runs", "editor", "tools", "ai"],
];
/** Each way to part an order into columns. */
const PARTED: readonly Columns[] = ORDERS.flatMap((order) =>
	Array.from({ length: 2 ** (order.length - 1) }, (_, cuts) => {
		const columns: TileName[][] = [[]];
		order.forEach((name, at) => {
			if (at > 0 && (cuts >> (at - 1)) & 1) columns.push([]);
			columns.at(-1)!.push(name);
		});
		return columns;
	}),
);

/** Between columns is room for the wires and their names, and more of it where the page is wider than the tiles need. */
const ACROSS = { least: 90, most: 160 };
const DOWN = { least: 40, most: 90 };
/** What stands together is torn apart only for a view so much larger. */
const TOGETHER = 0.95;
/** The columns stay while other ones would show the tiles only so much larger: tiles that fill up don't jump about. */
const STAYS = 0.93;

const up = (at: number) => Math.ceil(at / STEP) * STEP;

/** Whether the page arranges the tiles by itself: nobody has moved any on such a page, nor pressed **Tidy**. */
export function isUntouched(layout: Layout | null, device: Device): boolean {
	if (device !== "desktop") return layout === null;
	return layout !== null && TILE_NAMES.every((name) => isAt(layout, START_LAYOUT, name));
}
const isAt = (a: Layout, b: Layout, name: TileName) => a[name].x === b[name].x && a[name].y === b[name].y;

/** Whether tiles are parted by the page's shape on `device`: a phone has columns of its own. */
export const isShaped = (device: Device): boolean => device === "desktop" || device === "tablet";

/**
 * `layout` in columns for a page of `size`. `heights`: how high the tiles are, where a page measured them; `before`: the
 * columns they stand in now. A folded tile stays folded.
 */
export function arranged(layout: Layout, heights: Heights, size: Size, device: Device, before?: Columns): Arranged {
	const high = Object.fromEntries(
		TILE_NAMES.map((name) => {
			const height = heights[name] ?? 0;
			return [name, layout[name].folded ? height || FOLDED : Math.max(height, TILE_ROOM[name])];
		}),
	) as Readonly<Record<TileName, number>>;
	const wideOf = (columns: Columns) => columns.map((column) => Math.max(...column.map((name) => TILE_WIDTH[name])));
	const highOf = (column: readonly TileName[], gap: number) =>
		column.reduce((sum, name) => sum + high[name] + gap, -gap);
	const zoomOf = (columns: Columns) => {
		const width = wideOf(columns).reduce((sum, one) => sum + one + ACROSS.least, -ACROSS.least);
		const height = Math.max(...columns.map((column) => highOf(column, DOWN.least)));
		return fit([{ x: 0, y: 0, width, height }], size, device).zoom;
	};
	const scoreOf = (columns: Columns) => {
		const isTogether = columns.some((column) => column.includes("lights") && column.includes("calibration"));
		return zoomOf(columns) * (isTogether ? 1 : TOGETHER);
	};
	let columns = PARTED[0]!;
	let most = 0;
	for (const one of PARTED) {
		const score = scoreOf(one);
		if (score > most) [columns, most] = [one, score];
	}
	if (before !== undefined && scoreOf(before) >= most * STAYS) columns = before;

	// What the page has left over goes between the tiles.
	const room = roomAt(size, device, zoomOf(columns));
	const widths = wideOf(columns);
	const spread = (left: number, gaps: number, { least, most }: typeof ACROSS) =>
		Math.floor(Math.max(least, Math.min(most, gaps === 0 ? least : left / gaps)) / STEP) * STEP;
	const across = spread(room.width - widths.reduce((sum, one) => sum + one, 0), columns.length - 1, ACROSS);
	const downs = columns.map((one) =>
		one.length < 2 ? DOWN.most : spread(room.height - highOf(one, 0), one.length - 1, DOWN),
	);
	const down = Math.min(...downs);
	const places = { ...layout };
	let x = 0;
	columns.forEach((column, n) => {
		let y = 0;
		for (const name of column) {
			places[name] = { x, y, folded: layout[name].folded };
			y = up(y + high[name] + down);
		}
		x = up(x + widths[n]! + across);
	});
	return { layout: places, columns };
}

/**
 * `now` for somebody at work in it: the columns stay, and a tile that grew pushes down those below it instead of lying
 * under them. None moves up again. The same object where nothing has to move.
 */
export function grown(now: Arranged, heights: Heights): Arranged {
	const places = { ...now.layout };
	let isMoved = false;
	for (const column of now.columns) {
		let free = Number.NEGATIVE_INFINITY;
		for (const name of column) {
			const place = places[name];
			if (place.y < free) {
				places[name] = { ...place, y: up(free) };
				isMoved = true;
			}
			free = places[name].y + (heights[name] ?? 0) + DOWN.least;
		}
	}
	return isMoved ? { layout: places, columns: now.columns } : now;
}
