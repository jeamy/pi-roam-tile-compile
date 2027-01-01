// The rule the server scans by and the page tells an old result by.

type Row = { readonly folder: string; readonly off?: boolean };
type Listed<T extends Row> = { readonly filters: readonly T[]; readonly several?: boolean };

/** Whether the lights are a list of rows: one per filter for monochrome ones, else where several folders are wanted. */
export const isListed = (lights: { readonly several?: boolean }, mode: string): boolean =>
	mode === "MONO" || lights.several === true;

/** The rows that are computed: the list's, without those switched off. Empty without a list. */
export const rowsOf = <T extends Row>(lights: Listed<T>, mode: string): readonly T[] =>
	isListed(lights, mode) ? lights.filters.filter(({ off }) => off !== true) : [];

/** The folders of the lights: with a list each row's, else the one chosen. */
export function scanned(lights: Listed<Row> & { readonly input: string }, mode: string): string[] {
	const { input } = lights;
	const rows = rowsOf(lights, mode);
	const none = !isListed(lights, mode) || lights.filters.length === 0;
	const folders = none ? [input] : rows.map(({ folder }) => folder || input);
	return [...new Set(folders.map((folder) => folder.trim()).filter(Boolean))];
}
