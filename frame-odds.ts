// Which of the scanned files falls out of line: what a person looks for in the list.
import type { ScannedFrame } from "./contract.ts";

export type Odd = "camera" | "exposure" | "gain" | "temperature";

/** How far from the middle temperature a file may be, in °C. */
const WARM = 2;

/** The value most have; undefined where none has one. */
function most<T>(values: readonly (T | null)[]): T | undefined {
	const counts = new Map<T, number>();
	for (const value of values) if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
	return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0];
}

/** For each file, in its order, what of it is another than the others'. */
export function oddsOf(frames: readonly ScannedFrame[]): readonly ReadonlySet<Odd>[] {
	const camera = most(frames.map((frame) => frame.camera || null));
	const exposure = most(frames.map((frame) => frame.exposure));
	const gain = most(frames.map((frame) => frame.gain));
	const warmths = frames.flatMap(({ temperature }) => temperature ?? []).sort((a, b) => a - b);
	const middle = warmths[Math.floor(warmths.length / 2)];
	return frames.map((frame) => {
		const odd = new Set<Odd>();
		if (camera !== undefined && frame.camera !== camera) odd.add("camera");
		if (exposure !== undefined && frame.exposure !== exposure) odd.add("exposure");
		if (gain !== undefined && frame.gain !== gain) odd.add("gain");
		if (middle !== undefined && frame.temperature !== null && Math.abs(frame.temperature - middle) > WARM) {
			odd.add("temperature");
		}
		return odd;
	});
}
