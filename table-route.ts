import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { TileName } from "./contract.ts";
import { TILE_NAMES } from "./grid/geometry.ts";

/** What the view shows: the whole table, or one tile large. */
export type Shown = "table" | TileName;

export const TableRoute: RouteShape<Shown> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: "table", inner: [] };
		const tile = TILE_NAMES.find((name) => name === segments[0]);
		return tile !== undefined && segments.length === 1 ? { value: tile, inner: [] } : undefined;
	},
	format: (shown) => (shown === "table" ? [] : [shown]),
};
