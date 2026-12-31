// Messages of the runner that the table has words of its own for: what they mean, and what to do. Any other is told as it
// was written, and these stand there as written as well.

export type Known =
	/** The run ended: `lights` and `flats` name the filters, each with the first file that has it. */
	| { readonly code: "flatFilters"; readonly lights: string; readonly flats: string; readonly several: boolean }
	/** Nobody could compare them: `where` has no FILTER in any header. */
	| { readonly code: "flatUnchecked"; readonly where: "lights" | "flats" }
	/** One of the files has none. */
	| { readonly code: "flatPartly"; readonly file: string };

/** What `text` of the runner says (`runner_shared.cpp`, `check_flat_filters`), undefined for all others. */
export function knownIn(text: string): Known | undefined {
	const [, lights, flats] =
		/FLAT_FILTER_MISMATCH: lights have FILTER (.+?), flats have FILTER (.+?)(?:;|$)/s.exec(text) ?? [];
	if (lights !== undefined && flats !== undefined) {
		return { code: "flatFilters", lights, flats, several: /\), /.test(lights) };
	}
	const where = /flat filter not checked: no FILTER header in the (lights|flats)\b/.exec(text)?.[1];
	if (where === "lights" || where === "flats") return { code: "flatUnchecked", where };
	const file = /flat filter checked only in part: no FILTER header in (.+)$/s.exec(text)?.[1];
	return file === undefined ? undefined : { code: "flatPartly", file: file.slice(file.lastIndexOf("/") + 1) };
}
