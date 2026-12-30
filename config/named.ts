// What names tell. Shared by the server, for lights, and the page, for darks.

/**
 * What a file or folder name says about how it was taken, where it says it in words: `exp_5.0`, `gain60`, `120s`.
 * A bare number says nothing.
 */
export function namedIn(name: string): {
	readonly exposure: number | null;
	readonly gain: number | null;
	readonly temperature: number | null;
} {
	const find = (...patterns: readonly RegExp[]) => {
		for (const pattern of patterns) {
			const found = pattern.exec(name)?.[1];
			if (found !== undefined) return Number(found);
		}
		return null;
	};
	return {
		exposure: find(
			/(?:^|[^a-z])exp(?:osure|time)?[_\s=-]?(\d+(?:\.\d+)?)/i,
			/(?:^|[_\s-])(\d+(?:\.\d+)?)(?:s|sec)(?![a-z])/i,
		),
		gain: find(/(?:^|[^a-z])gain[_\s=-]?(\d+(?:\.\d+)?)/i),
		temperature: find(
			/(?:^|[^a-z])(?:temp|ccd-temp)[_\s=]?(-?\d+(?:\.\d+)?)/i,
			/(?:^|[_\s])(-?\d+(?:\.\d+)?)(?:°c|degc)(?![a-z0-9])/i,
		),
	};
}
