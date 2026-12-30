// A curve over all frames as a line of an SVG: every frame up to some hundreds, beyond that the lowest and highest value
// of each stretch, so that a single frame that stands out is seen among thousands.

export type Range = { readonly low: number; readonly high: number; readonly cut: boolean };
type Values = readonly (number | null)[];

/** Stretches a curve is drawn with at most. */
const STRETCHES = 600;

/**
 * What the curve's height spans: from 0, or lower where a value is. A few values far above all others are cut off, as
 * they would press the rest flat; `cut` says so.
 */
export function rangeOf(values: Values, most?: number): Range | null {
	const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
	if (sorted.length === 0) return null;
	const top = sorted.at(-1)!;
	const usual = sorted[Math.floor((sorted.length - 1) * 0.98)]! * 1.5;
	const high = most ?? (usual > 0 && top > usual ? usual : top);
	const low = Math.min(0, sorted[0]!);
	return { low, high: high > low ? high : low + 1, cut: top > high };
}

const scaled = (value: number, log: boolean) => (log ? Math.log1p(Math.max(0, value)) : value);

/** How far from the top `value` is drawn. */
export function heightOf(value: number, range: Range, height: number, log = false): number {
	const [low, high] = [scaled(range.low, log), scaled(range.high, log)];
	return height - ((scaled(Math.min(value, range.high), log) - low) / (high - low || 1)) * height;
}

/** The line through `values`, broken where nothing was measured. `log`: heights by the logarithm of the value + 1. */
export function lineOf(values: Values, range: Range, width: number, height: number, log = false): string {
	const spot = (at: number, value: number) =>
		`${(((at + 0.5) / values.length) * width).toFixed(1)} ${heightOf(value, range, height, log).toFixed(1)}`;
	let line = "";
	let drawing = false;
	for (const at of drawn(values)) {
		const value = at === null ? null : values[at]!;
		if (at === null || value === null) {
			drawing = false;
			continue;
		}
		// The tiny line makes a dot of a frame between two gaps.
		line += drawing ? `L${spot(at, value)}` : `M${spot(at, value)}h0.01`;
		drawing = true;
	}
	return line;
}

/** The places drawn, in order; null for a stretch without a value. */
function drawn(values: Values): (number | null)[] {
	if (values.length <= STRETCHES * 2) return values.map((value, at) => (value === null ? null : at));
	return Array.from({ length: STRETCHES }, (_, stretch) => {
		const from = Math.floor((stretch * values.length) / STRETCHES);
		const to = Math.floor(((stretch + 1) * values.length) / STRETCHES);
		let [lowest, highest]: [number | null, number | null] = [null, null];
		for (let at = from; at < to; at += 1) {
			const value = values[at] ?? null;
			if (value === null) continue;
			if (lowest === null || value < values[lowest]!) lowest = at;
			if (highest === null || value > values[highest]!) highest = at;
		}
		if (lowest === null || highest === null) return [null];
		return lowest === highest ? [lowest] : [Math.min(lowest, highest), Math.max(lowest, highest)];
	}).flat();
}

/** The stretches of frames `is` holds of, each by its first and last place. */
export function stretchesOf(count: number, is: (at: number) => boolean): (readonly [number, number])[] {
	const found: [number, number][] = [];
	for (let at = 0; at < count; at += 1) {
		if (!is(at)) continue;
		const last = found.at(-1);
		if (last !== undefined && last[1] === at - 1) last[1] = at;
		else found.push([at, at]);
	}
	return found;
}
