import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { TileName } from "./contract.ts";
import { TILE_NAMES } from "./grid/geometry.ts";

/** Large views that are no tile's, with their addresses. One opens a question alone: a reload starts nothing. */
const VIEWS = {
	resume: ["resume"],
	start: ["start"],
	bgePreview: ["preview", "bge"],
	hmsPreview: ["preview", "hms"],
} as const satisfies Readonly<Record<string, readonly string[]>>;
export type ExtraView = keyof typeof VIEWS;

/** What the view shows: the whole table, one tile large, or one of the other views. */
export type Shown = "table" | ExtraView | TileName;

export const TableRoute: RouteShape<Shown> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: "table", inner: [] };
		const address = segments.join("/");
		// Cast: the names of `VIEWS`.
		const names = [...TILE_NAMES, ...(Object.keys(VIEWS) as ExtraView[])];
		const shown = names.find((name) => addressOf(name).join("/") === address);
		return shown === undefined ? undefined : { value: shown, inner: [] };
	},
	format: (shown) => (shown === "table" ? [] : [...addressOf(shown)]),
};

const addressOf = (shown: Exclude<Shown, "table">): readonly string[] =>
	shown in VIEWS ? VIEWS[shown as ExtraView] : [shown];
