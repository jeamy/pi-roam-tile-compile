// Where the unedited picture lies under the edited one once it was cut: each crop as the backend carries it out
// (`apply_crop`, `apply_crop_rotated`), so that both can be laid over each other.
import type { Step } from "./model.ts";
import { valuesOf } from "./operations.ts";

export type Size = { readonly width: number; readonly height: number };
/** From a pixel of the unedited picture to one of the edited, as CSS has a `matrix()`. */
export type Place = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export const isCrop = ({ type }: Step): boolean => type === "crop" || type === "crop_rotated";
const within = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));

/** One crop of a picture of `width` x `height`. */
function cut({ type, params }: Step, { width, height }: Size): { readonly place: Place; readonly size: Size } {
	// Cast: what isn't a number makes a size that fits nothing, and the picture isn't laid over.
	const value = valuesOf({ type, params }) as Readonly<Record<string, number>>;
	if (type === "crop") {
		const [x, y] = [Math.max(0, value.x!), Math.max(0, value.y!)];
		const size = { width: Math.min(value.w!, width - x), height: Math.min(value.h!, height - y) };
		return { place: [1, 0, 0, 1, -x, -y], size };
	}
	const [cx, cy] = [within(value.cx!, 0, width), within(value.cy!, 0, height)];
	const [w, h] = [within(value.w!, 1, width), within(value.h!, 1, height)];
	const [cos, sin] = [Math.cos((value.angle! * Math.PI) / 180), Math.sin((value.angle! * Math.PI) / 180)];
	const x = within(cx - Math.floor(w / 2), 0, width - w);
	const y = within(cy - Math.floor(h / 2), 0, height - h);
	// The backend turns the middles of the pixels, a page their edges: half a pixel apart.
	const turned = (ax: number, ay: number, of: number) => of - ax * (cx + 0.5) - ay * (cy + 0.5) + 0.5;
	return {
		place: [cos, -sin, sin, cos, turned(cos, sin, cx) - x, turned(-sin, cos, cy) - y],
		size: { width: w, height: h },
	};
}

const after = ([a, b, c, d, e, f]: Place, [A, B, C, D, E, F]: Place): Place => [
	...([A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d] as const),
	...([A * e + C * f + E, B * e + D * f + F] as const),
];

/** How the picture of `full` lies under the one `steps` made of it; undefined when that isn't of `size`. */
export function placeOf(steps: readonly Step[], full: Size, size: Size): Place | undefined {
	let place: Place = [1, 0, 0, 1, 0, 0];
	let now = full;
	for (const step of steps.filter(isCrop)) {
		const next = cut(step, now);
		place = after(place, next.place);
		now = next.size;
	}
	return full.width > 0 && now.width === size.width && now.height === size.height ? place : undefined;
}
