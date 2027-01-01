// What is drawn on the background's preview: areas the background isn't sampled in, and places it is sampled at besides.
// Both are lists of the config, in shares of the picture's width and height, so they fit the run's full size as well.
import { LONGEST } from "../config/values.ts";

/** A place as shares of the width and the height, from the upper left. */
export type Spot = readonly [x: number, y: number];
export type Area = readonly Spot[];
export const AREAS = "bge.autobge.exclusion_polygons";
export const PLACES = "bge.autobge.user_sample_points";
/** The corners of an area, at least. */
export const LEAST_CORNERS = 3;

/** `open`: the corners of an area that isn't closed yet. It counts for nothing until it is. */
export type Drawn = { readonly areas: readonly Area[]; readonly places: readonly Spot[]; readonly open: Area };
/** A corner of an area, the whole area (`corner` -1), a corner of the open one (`area` -1), or a place. */
export type Item =
	| { readonly kind: "corner"; readonly area: number; readonly corner: number }
	| { readonly kind: "place"; readonly place: number };

const shareOf = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 1e4) / 1e4;
/** `spot` within the picture, as exact as the config keeps it: less than a pixel of a picture 10000 wide. */
export const spotAt = (x: number, y: number): Spot => [shareOf(x), shareOf(y)];

const listOf = (json: string | undefined): readonly unknown[] => {
	const value: unknown = JSON.parse(json ?? "[]");
	return Array.isArray(value) ? value : [];
};
/** A place the config writes as `[x, y]` or `{x, y}`; none outside the picture, which the backend refuses. */
function spotOf(value: unknown): Spot[] {
	const pair = Array.isArray(value) ? value : [(value as Spot & { x?: unknown })?.x, (value as { y?: unknown })?.y];
	const isSpot = pair.length === 2 && pair.every((one) => typeof one === "number" && one >= 0 && one <= 1);
	return isSpot ? [[pair[0] as number, pair[1] as number]] : [];
}
export const placesOf = (json: string | undefined): readonly Spot[] => listOf(json).flatMap(spotOf);
export const areasOf = (json: string | undefined): readonly Area[] =>
	listOf(json)
		.map((area) => (Array.isArray(area) ? area.flatMap(spotOf) : []))
		.filter((area) => area.length >= LEAST_CORNERS);

/** The list as the config takes it, undefined when it is longer than a value may be. */
export function writtenOf(list: readonly Area[] | readonly Spot[]): string | undefined {
	const json = JSON.stringify(list);
	return json.length > LONGEST ? undefined : json;
}

/** Whether `spot` is in `area`, as the backend counts it: where an area crosses itself, by turns. */
export function isInside([x, y]: Spot, area: Area): boolean {
	let inside = false;
	area.forEach(([ax, ay], at) => {
		const [bx, by] = area.at(at - 1)!;
		if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
	});
	return inside;
}
/** The places in an area: the backend leaves them out. */
export const coveredOf = ({ areas, places }: Drawn): number =>
	places.filter((place) => areas.some((area) => isInside(place, area))).length;

/** What can be taken hold of with the tool for areas or for places. While an area is open, its corners alone. */
export function itemsOf({ areas, places, open }: Drawn, tool: "area" | "place") {
	if (tool === "place") return places.map((spot, place) => ({ spot, item: { kind: "place", place } as Item }));
	const corners = (area: Area, at: number) =>
		area.map((spot, corner) => ({ spot, item: { kind: "corner", area: at, corner } as Item }));
	return open.length > 0 ? corners(open, -1) : areas.flatMap(corners);
}

/** The item nearest to `spot` within `reach`, all counted in the pixels of a picture of `width` x `height`. */
export function nearestOf(
	items: ReturnType<typeof itemsOf>,
	[x, y]: Spot,
	size: { readonly width: number; readonly height: number },
	reach: number,
) {
	const far = ({ spot }: (typeof items)[number]) =>
		Math.hypot((spot[0] - x) * size.width, (spot[1] - y) * size.height);
	const nearest = items.reduce<(typeof items)[number] | undefined>(
		(best, one) => (best === undefined || far(one) < far(best) ? one : best),
		undefined,
	);
	return nearest !== undefined && far(nearest) <= reach ? nearest : undefined;
}

const put = <T>(list: readonly T[], at: number, value: T): readonly T[] =>
	list.map((one, n) => (n === at ? value : one));
const without = <T>(list: readonly T[], at: number): readonly T[] => list.filter((_, n) => n !== at);

/** `drawn` with `item` at `spot`. */
export function moved(drawn: Drawn, item: Item, spot: Spot): Drawn {
	const to = spotAt(...spot);
	if (item.kind === "place") return { ...drawn, places: put(drawn.places, item.place, to) };
	if (item.area === -1) return { ...drawn, open: put(drawn.open, item.corner, to) };
	return { ...drawn, areas: put(drawn.areas, item.area, put(drawn.areas[item.area]!, item.corner, to)) };
}

/** `drawn` without `item`. An area that would keep too few corners is none: it goes as a whole. */
export function removed(drawn: Drawn, item: Item): Drawn {
	if (item.kind === "place") return { ...drawn, places: without(drawn.places, item.place) };
	if (item.area === -1) return { ...drawn, open: without(drawn.open, item.corner) };
	const area = drawn.areas[item.area]!;
	return item.corner === -1 || area.length <= LEAST_CORNERS
		? { ...drawn, areas: without(drawn.areas, item.area) }
		: { ...drawn, areas: put(drawn.areas, item.area, without(area, item.corner)) };
}

/** Where `item` is, undefined when it is gone or is a whole area. */
export function spotIn(drawn: Drawn, item: Item): Spot | undefined {
	if (item.kind === "place") return drawn.places[item.place];
	return (item.area === -1 ? drawn.open : drawn.areas[item.area])?.[item.corner];
}
