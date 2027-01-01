// How often each brightness is in a picture, counted in its own 8 bits.

export const TONES = 256;
export type Tones = {
	/** For red, green and blue: how many pixels have each of the 256 values. */
	readonly bins: readonly (readonly number[])[];
	readonly pixels: number;
};

/** `data`: red, green, blue and opacity of each pixel, one after the other. */
export function tonesOf(data: ArrayLike<number>): Tones {
	const bins = [0, 1, 2].map(() => new Array<number>(TONES).fill(0));
	for (let at = 0; at + 3 < data.length; at += 4) {
		for (let channel = 0; channel < 3; channel += 1) bins[channel]![data[at + channel]!]! += 1;
	}
	return { bins, pixels: Math.floor(data.length / 4) };
}

/** The darkest and the brightest value's share of a channel, and the value half of its pixels reach. */
export function marksOf({ bins, pixels }: Tones, channel: number) {
	const counts = bins[channel]!;
	const all = Math.max(1, pixels);
	let sum = 0;
	const median = counts.findIndex((count) => {
		sum += count;
		return sum * 2 >= all;
	});
	return { black: counts[0]! / all, white: counts[TONES - 1]! / all, median: Math.max(0, median) };
}

/**
 * A channel as an area of `TONES` x `high`, the most frequent value of all channels as its height. The heights are
 * logarithmic: the sky is thousands of times more frequent than what is clipped.
 */
export function outlineOf({ bins }: Tones, channel: number, high: number): string {
	const most = Math.log1p(Math.max(1, ...bins.flat()));
	const steps = bins[channel]!.map((count, at) => {
		const y = Number((high - (Math.log1p(count) / most) * high).toFixed(2));
		return `V${y}H${at + 1}`;
	});
	return `M0 ${high}${steps.join("")}V${high}Z`;
}
