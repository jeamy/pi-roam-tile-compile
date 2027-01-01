// In which size a picture is asked for: the backend makes each in a few stages, so that a phone doesn't load what only a
// large screen shows. One from before these stages sends the whole picture whatever it is asked.

/** The longest edge in pixels of each stage (tile_compile 1dc97338). */
export const EDGES = [480, 960, 1600, 2400] as const;

/** The stage for a picture `wide` of the page's pixels, drawn with `density` of the screen's for each. */
export function edgeFor(wide: number, density: number): number {
	const pixels = wide * Math.max(1, density);
	return EDGES.find((edge) => edge >= pixels) ?? 2400;
}

/** A picture's key with the stage it is asked in, and both again; 0 for a key without one. */
export const sized = (key: string, edge: number): string => (key === "" ? "" : `${key}.${edge}`);
export function unsized(asked: string): { readonly key: string; readonly edge: number } {
	const [key = "", edge] = asked.split(".");
	return { key, edge: EDGES.find((one) => String(one) === edge) ?? 0 };
}

const starts = (bytes: Uint8Array, mark: readonly number[]) => mark.every((byte, at) => bytes[at] === byte);
/** What a picture of the backend is, by its first bytes: undefined for anything else. */
export const pictureType = (bytes: Uint8Array): "image/png" | "image/jpeg" | undefined =>
	starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
		? "image/png"
		: starts(bytes, [0xff, 0xd8, 0xff])
			? "image/jpeg"
			: undefined;
