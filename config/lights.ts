// The rule the server scans by and the page tells an old result by.

/** The folders of the lights: with filters each one's, else the one chosen. */
export function scanned(input: string, filters: readonly { readonly folder: string }[], mode: string): string[] {
	const folders = mode === "MONO" && filters.length > 0 ? filters.map(({ folder }) => folder || input) : [input];
	return [...new Set(folders.map((folder) => folder.trim()).filter(Boolean))];
}
