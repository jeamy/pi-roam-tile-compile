// The tools' texts on the page, and figures as they are written there.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Words } from "../words.ts";
import { toolMessages } from "./messages.ts";

export const useToolWords = () => useMessages(toolMessages).t;
export type ToolWords = ReturnType<typeof useToolWords>;

/** A size as download pages write it: in thousands, not in 1024s. */
export function sizeWords(t: Words, bytes: number): string {
	if (bytes >= 1e9) return `${t("number", bytes / 1e9, 2)} GB`;
	return `${t("number", bytes / 1e6, bytes < 1e7 ? 1 : 0)} MB`;
}

const two = (n: number) => String(n).padStart(2, "0");
/** `units` of 1/3600, as three figures. */
function parts(units: number): readonly [number, string, string] {
	return [Math.floor(units / 3600), two(Math.floor(units / 60) % 60), two(units % 60)];
}
/** A right ascension in degrees as hours. */
export function hours(degrees: number): string {
	const day = 24 * 3600;
	const [h, m, s] = parts(((Math.round(degrees * 240) % day) + day) % day);
	return `${two(h)}h ${m}m ${s}s`;
}
/** A declination in degrees. */
export function declination(degrees: number): string {
	const [d, m, s] = parts(Math.round(Math.abs(degrees) * 3600));
	return `${degrees < 0 ? "−" : "+"}${two(d)}° ${m}′ ${s}″`;
}
