// The editor's commands: what each sets, within the bounds the backend checks. The backend computes; this only says what
// may be asked of it, the same for the page and the server.
import type { Step } from "./model.ts";

export type NumberField = {
	readonly kind: "number";
	readonly key: string;
	readonly min: number;
	readonly max: number;
	readonly step: number;
	readonly start: number;
};
export type Field =
	| NumberField
	| { readonly kind: "boolean"; readonly key: string; readonly start: boolean }
	| { readonly kind: "choice"; readonly key: string; readonly start: string; readonly choices: readonly string[] };

export type GroupId = "light" | "color" | "noise" | "detail" | "shape";
export type Command = {
	readonly id: string;
	readonly group: GroupId;
	/** The backend's operation. */
	readonly type: string;
	readonly fields: readonly Field[];
	/** What it sends besides its fields. */
	readonly fixed?: Readonly<Record<string, number>>;
	/** The backend derives a start from the picture. */
	readonly suggest?: "levels" | "black_point";
	/** Has a view of its own in the place of fields. */
	readonly own?: "curves" | "crop";
};

const number = (key: string, min: number, max: number, start: number, step = 0.01): NumberField => ({
	...{ kind: "number", key, min, max, start, step },
});
/** A field from -1 to 1 that begins where it changes nothing. */
const around = (key: string) => number(key, -1, 1, 0);

export const COMMANDS: readonly Command[] = [
	{
		id: "brightness",
		group: "light",
		type: "brightness",
		fields: [around("midtones"), around("shadows"), around("highlights")],
	},
	{ id: "contrast", group: "light", type: "contrast", fields: [around("amount")] },
	{
		id: "blackPoint",
		group: "light",
		type: "levels",
		fields: [number("black", 0, 0.99, 0.02)],
		fixed: { white: 1, gamma: 1 },
		suggest: "black_point",
	},
	{
		id: "levels",
		group: "light",
		type: "levels",
		fields: [number("black", 0, 0.99, 0), number("white", 0.01, 1, 1), number("gamma", 0.1, 5, 1, 0.05)],
		suggest: "levels",
	},
	{ id: "curves", group: "light", type: "curves", fields: [], own: "curves" },
	{ id: "shadowRecovery", group: "light", type: "shadow_recovery", fields: [number("strength", 0, 1, 0.45)] },
	{ id: "highlightRecovery", group: "light", type: "highlight_recovery", fields: [number("strength", 0, 1, 0.45)] },
	{
		id: "threshold",
		group: "light",
		type: "threshold",
		fields: [number("black_point", 0, 0.99, 0), number("white_point", 0.01, 1, 1)],
	},
	{ id: "saturation", group: "color", type: "saturation", fields: [around("amount")] },
	{ id: "vibrance", group: "color", type: "vibrance", fields: [around("amount")] },
	{ id: "temperature", group: "color", type: "color_temperature", fields: [around("amount")] },
	{
		id: "colorBalance",
		group: "color",
		type: "color_balance",
		fields: [around("red"), around("green"), around("blue")],
	},
	{ id: "removeGreen", group: "color", type: "rmgreen", fields: [number("strength", 0, 1, 0.8)] },
	{ id: "removePurple", group: "color", type: "unpurple", fields: [number("amount", 0, 1, 0.6)] },
	{ id: "starDesaturation", group: "color", type: "star_desaturation", fields: [number("amount", 0, 1, 0.5)] },
	{
		id: "denoise",
		group: "noise",
		type: "denoise",
		fields: [number("strength", 0, 1, 0.5), { kind: "boolean", key: "luminance", start: false }],
	},
	{
		id: "chromaDenoise",
		group: "noise",
		type: "chroma_denoise",
		fields: [
			number("strength", 0, 1, 0.5),
			number("protect", 0, 1, 0.5),
			{ kind: "choice", key: "mode", start: "soft", choices: ["soft", "strong"] },
		],
	},
	{
		id: "bilateral",
		group: "noise",
		type: "bilateral",
		fields: [number("d", 3, 15, 7, 1), number("sigma_color", 10, 150, 40, 1), number("sigma_space", 10, 150, 40, 1)],
	},
	{
		id: "banding",
		group: "noise",
		type: "fixbanding",
		fields: [number("amount", 0, 1, 0.5), number("sigma", 0.5, 5, 2, 0.1)],
	},
	{
		id: "sharpen",
		group: "detail",
		type: "sharpen",
		fields: [number("amount", 0, 1, 0.3), number("radius", 0.5, 5, 2, 0.1)],
	},
	{
		id: "localContrast",
		group: "detail",
		type: "local_contrast",
		fields: [number("strength", 0, 1, 0.4), number("radius", 0.5, 10, 3, 0.1)],
	},
	{
		id: "clahe",
		group: "detail",
		type: "clahe",
		fields: [number("cliplimit", 1, 10, 3, 0.1), number("tilesize", 8, 64, 8, 1)],
	},
	{ id: "dehaze", group: "detail", type: "dehaze", fields: [number("amount", 0, 1, 0.4)] },
	{ id: "crop", group: "shape", type: "crop", fields: [], own: "crop" },
	{ id: "invert", group: "shape", type: "invert", fields: [] },
];

export const GROUPS: readonly GroupId[] = ["light", "color", "noise", "detail", "shape"];
/** What the backend rounds to whole numbers. */
const WHOLE = new Set(["d", "tilesize", "x", "y", "cx", "cy", "w", "h"]);

export type Values = Readonly<Record<string, unknown>>;
export const valuesOf = (step: Step): Values => {
	try {
		const values: unknown = JSON.parse(step.params);
		return typeof values === "object" && values !== null && !Array.isArray(values) ? (values as Values) : {};
	} catch {
		return {};
	}
};
const sorted = (values: Values): Values =>
	Object.fromEntries(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1)));
/** A step as it is kept: its values in one order, so that two equal ones are equal texts. */
export const stepOf = (type: string, values: Values): Step => ({ type, params: JSON.stringify(sorted(values)) });

export const startOf = ({ fields }: Command): Values =>
	Object.fromEntries(fields.map(({ key, start }) => [key, start]));

/** The step a command makes of its fields' values. */
export const commandStep = ({ type, fixed = {} }: Command, values: Values): Step =>
	stepOf(type, { ...fixed, ...values });

/** The command that made `step`, undefined for one this plugin doesn't know. */
export function commandOf({ type, params }: Step): Command | undefined {
	if (type === "crop_rotated") return COMMANDS.find(({ id }) => id === "crop");
	if (type === "levels") {
		const { white, gamma } = valuesOf({ type, params });
		return COMMANDS.find(({ id }) => id === (white === 1 && gamma === 1 ? "blackPoint" : "levels"));
	}
	return COMMANDS.find((command) => command.type === type);
}

const SIDE = 100_000;
const CROPS: Readonly<Record<string, readonly NumberField[]>> = {
	crop: [
		...[number("x", 0, SIDE, 0, 1), number("y", 0, SIDE, 0, 1)],
		...[number("w", 1, SIDE, 1, 1), number("h", 1, SIDE, 1, 1)],
	],
	crop_rotated: [
		...[number("cx", 0, SIDE, 0, 1), number("cy", 0, SIDE, 0, 1)],
		...[number("w", 1, SIDE, 1, 1), number("h", 1, SIDE, 1, 1), number("angle", -180, 180, 0, 0.1)],
	],
};

export type Point = readonly [x: number, y: number];
export const POINTS_MOST = 32;
const isPoint = (point: unknown) =>
	Array.isArray(point) && point.length === 2 && point.every((at) => typeof at === "number" && at >= 0 && at <= 1);
const isCurve = (points: unknown) =>
	Array.isArray(points) && points.length >= 2 && points.length <= POINTS_MOST && points.every(isPoint);

/** Whether the backend takes `step`, and nothing in it is a surprise: every value one the command has, in its bounds. */
export function isStep(step: Step): boolean {
	const values = valuesOf(step);
	if (step.type === "curves") {
		const keys = Object.keys(values);
		return (
			keys.length > 0 &&
			keys.every((key) => ["points", "points_r", "points_g", "points_b"].includes(key) && isCurve(values[key]))
		);
	}
	const command = COMMANDS.find(({ type }) => type === step.type);
	const known = step.type === "levels" ? COMMANDS.find(({ id }) => id === "levels") : command;
	const fields: readonly Field[] | undefined = CROPS[step.type] ?? known?.fields;
	if (fields === undefined || Object.keys(values).length !== fields.length) return false;
	const taken = fields.every((field) => {
		const value = values[field.key];
		if (field.kind === "boolean") return typeof value === "boolean";
		if (field.kind === "choice") return typeof value === "string" && field.choices.includes(value);
		if (typeof value !== "number" || (WHOLE.has(field.key) && !Number.isInteger(value))) return false;
		return value >= field.min && value <= field.max;
	});
	const [low, high] = [values.black ?? values.black_point, values.white ?? values.white_point];
	return taken && (typeof low !== "number" || typeof high !== "number" || low < high);
}

/** Whether a command at these values leaves the picture as it is: then there is nothing to apply. */
export const changesNothing = ({ fields, own, id }: Command, values: Values): boolean =>
	own === undefined &&
	fields.length > 0 &&
	id !== "blackPoint" &&
	fields.every(({ key, kind }) => {
		const value = values[key];
		if (kind !== "number") return true;
		return ["white", "gamma", "white_point"].includes(key) ? value === 1 : value === 0;
	});

/** A frame in a picture, by its middle, turned clockwise in degrees. */
export type Crop = {
	readonly cx: number;
	readonly cy: number;
	readonly w: number;
	readonly h: number;
	readonly angle: number;
};

/** A turn the backend would leave out: it goes by tenths of a degree. */
const isTurned = (angle: number): boolean => Math.abs(Math.round(angle * 10)) >= 1;

/**
 * How much of the picture a turned frame needs around its middle: for its corners, and upright too, as the backend turns
 * the whole picture around that middle and then cuts from a picture of the same size.
 */
const roomOf = (w: number, h: number, cos: number, sin: number): readonly [across: number, down: number] => [
	Math.max(w, w * cos + h * sin),
	Math.max(h, w * sin + h * cos),
];

/**
 * `crop` with all its corners inside the picture, made smaller where it is too large for that: the backend moves an
 * upright one that reaches over an edge, and fills the corners of a turned one with a mirror image.
 */
export function cropWithin({ cx, cy, w, h, angle: any }: Crop, width: number, height: number): Crop {
	const angle = ((((any + 180) % 360) + 360) % 360) - 180;
	const turned = isTurned(angle);
	const [cos, sin] = turned
		? [Math.abs(Math.cos((angle * Math.PI) / 180)), Math.abs(Math.sin((angle * Math.PI) / 180))]
		: [1, 0];
	// A turned one is drawn from the pixels around each of its own: none beyond the last.
	const [right, bottom] = turned ? [Math.max(1, width - 1), Math.max(1, height - 1)] : [width, height];
	const [wide, high] = [Math.max(1, w), Math.max(1, h)];
	const [across, down] = roomOf(wide, high, cos, sin);
	// Upright each side has its own bound; turned they shrink together, so that its shape stays.
	const by = turned ? Math.min(1, right / across, bottom / down) : 1;
	const size = turned ? { w: wide * by, h: high * by } : { w: Math.min(wide, right), h: Math.min(high, bottom) };
	const [halfAcross, halfDown] = roomOf(size.w, size.h, cos, sin).map((room) => room / 2) as [number, number];
	return {
		...size,
		cx: Math.max(halfAcross, Math.min(right - halfAcross, cx)),
		cy: Math.max(halfDown, Math.min(bottom - halfDown, cy)),
		angle,
	};
}

/** Whether a turned crop cuts from inside a picture of `width` x `height` alone; true of any other step. */
export function cropFits(step: Step, width: number, height: number): boolean {
	if (step.type !== "crop_rotated") return true;
	const { cx, cy, w, h, angle } = valuesOf(step) as Crop;
	return [angle, 0]
		.flatMap((turn) => cornersOf({ cx, cy, w, h, angle: turn }))
		.every(([x, y]) => x > -0.01 && y > -0.01 && x < width - 0.99 && y < height - 0.99);
}

/** The step that cuts `crop` out of a picture of `width` x `height`. */
export function cropStep(crop: Crop, width: number, height: number): Step {
	const { cx, cy, w, h, angle } = cropWithin(crop, width, height);
	if (!isTurned(angle)) {
		const [wide, high] = [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
		const x = Math.max(0, Math.min(width - wide, Math.round(cx - wide / 2)));
		const y = Math.max(0, Math.min(height - high, Math.round(cy - high / 2)));
		return stepOf("crop", { x, y, w: wide, h: high });
	}
	// Whole pixels may put a corner over the edge again: then it is a little smaller.
	const turned = Math.round(angle * 10) / 10;
	let step: Step;
	let less = 0;
	do {
		const size = { w: Math.max(1, Math.round(w) - less), h: Math.max(1, Math.round(h) - less) };
		step = stepOf("crop_rotated", { cx: Math.round(cx), cy: Math.round(cy), ...size, angle: turned });
		less += 1;
	} while (!cropFits(step, width, height) && less < 8);
	return step;
}

/** The corners of a crop, clockwise from the upper left one. */
export function cornersOf({ cx, cy, w, h, angle }: Crop): readonly Point[] {
	const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
	return (
		[
			[-1, -1],
			[1, -1],
			[1, 1],
			[-1, 1],
		] as const
	).map(([sx, sy]): Point => {
		const [dx, dy] = [(sx * w) / 2, (sy * h) / 2];
		return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
	});
}

/**
 * The height of a curve through `points` at `x`: the backend's spline between neighbouring points, clamped to 0..1. Only
 * for drawing it: the picture is the backend's.
 */
export function curveAt(points: readonly Point[], x: number): number {
	const all = [...points].sort((a, b) => a[0] - b[0]);
	let at = 1;
	while (at < all.length - 1 && x > all[at]![0]) at += 1;
	const [[x0, y0], [x1, y1]] = [all[at - 1]!, all[at]!];
	const before = all[at - 2]?.[1] ?? y0;
	const after = all[at + 1]?.[1] ?? y1;
	const u = x1 > x0 ? (x - x0) / (x1 - x0) : 0;
	const [a, b] = [(y1 - before) / 2, (after - y0) / 2];
	// Hermite: from y0 with slope a to y1 with slope b.
	const y =
		(2 * u ** 3 - 3 * u ** 2 + 1) * y0 +
		(u ** 3 - 2 * u ** 2 + u) * a +
		(3 * u ** 2 - 2 * u ** 3) * y1 +
		(u ** 3 - u ** 2) * b;
	return Math.max(0, Math.min(1, y));
}

const STRAIGHT: readonly Point[] = [
	[0, 0],
	[0.25, 0.25],
	[0.5, 0.5],
	[0.75, 0.75],
	[1, 1],
];
/** The curve of all channels, and one of its own for those that have it. */
export type Curves = { readonly all: readonly Point[] } & { readonly [C in "r" | "g" | "b"]?: readonly Point[] };
export const START_CURVES: Curves = { all: STRAIGHT };

const rounded = (points: readonly Point[]) =>
	points.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
export const curvesStep = ({ all, r, g, b }: Curves): Step =>
	stepOf("curves", {
		points: rounded(all),
		...(r === undefined ? {} : { points_r: rounded(r) }),
		...(g === undefined ? {} : { points_g: rounded(g) }),
		...(b === undefined ? {} : { points_b: rounded(b) }),
	});
/**
 * Whether nobody set a point yet. The backend's spline bends between any points, also those on the diagonal: whoever puts
 * others there changes the picture.
 */
export const isUntouched = ({ all, r, g, b }: Curves): boolean =>
	[all, r, g, b].every((points) => points === undefined || JSON.stringify(points) === JSON.stringify(STRAIGHT));

/** The file name the backend makes of a preset's name; `""` when nothing of it is left. */
export const presetId = (name: string): string =>
	[...name]
		.map((char) => (/[A-Za-z0-9._-]/.test(char) ? char : /[ \t\n\r\v\f]/.test(char) ? "_" : ""))
		.join("")
		.replace(/^\.+/, "")
		.slice(0, 80);
