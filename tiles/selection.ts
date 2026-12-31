// What a resume is to take over, held in one place for as long as the table is open: for each parameter chosen the value
// that was seen and where it came from. Whatever stands there otherwise by now loses its tick, and says so.
import type { Entry } from "../config/resume.ts";
import type { Option, Plan } from "../run-control.ts";

/** `after`: the value seen, as JSON. `isSaved`: it is no change of the draft, but the shared config's or the default. */
export type Pick = { readonly after: string; readonly isSaved: boolean };
export type Picked = Readonly<Record<string, Pick>>;

export type Selection = {
	/** The run it is of (`keyOf`). */
	readonly run: string;
	readonly from: Entry | null;
	/** Null until the first plan, when all changes of the draft that count are asked for. */
	readonly picked: Picked | null;
	/** Unticked, as the value or where it comes from has changed. */
	readonly unticked: readonly string[];
	/** Unticked, as the run has the value by now. */
	readonly had: readonly string[];
};

export const selectionOf = (run: string, from: Entry | null = null, picked: Picked | null = {}): Selection => ({
	...{ run, from, picked },
	unticked: [],
	had: [],
});

export const pickOf = ({ after, isSaved }: Option): Pick => ({ after: after ?? "", isSaved });
export const picksOf = (options: readonly Option[]): Picked =>
	Object.fromEntries(options.filter(({ chosen }) => chosen).map((option) => [option.key, pickOf(option)]));

/** `selection` held against a plan made with it: the same while every pick stands as it was seen. */
export function reconciled(selection: Selection, { options, entries, held }: Plan): Selection {
	// A plan that didn't come to the values says nothing about them.
	if (entries.length === 0) return selection;
	if (selection.picked === null) return { ...selection, picked: picksOf(options) };
	const byKey = new Map(options.map((option) => [option.key, option]));
	const stays: Record<string, Pick> = {};
	const [unticked, had]: [string[], string[]] = [[], []];
	for (const [key, pick] of Object.entries(selection.picked)) {
		const option = byKey.get(key);
		const now = option && pickOf(option);
		if (now?.after === pick.after && now.isSaved === pick.isSaved) stays[key] = pick;
		else if (option === undefined && held[key] === pick.after) had.push(key);
		else unticked.push(key);
	}
	if (unticked.length === 0 && had.length === 0) return selection;
	const both = (before: readonly string[], more: readonly string[]) => [...new Set([...before, ...more])];
	return {
		...selection,
		picked: stays,
		unticked: both(selection.unticked, unticked),
		had: both(selection.had, had),
	};
}
