// The names of runs as the backend makes them (`runs_routes.cpp`): what it would change is changed here first, so that a
// person sees the name a run gets, and a start whose answer was lost is found by it.

/** `name` with nothing but letters, digits, `.`, `_` and `-`; byte by byte, as the backend does it. */
export function sanitized(name: string): string {
	const kept = [...new TextEncoder().encode(name)]
		.map((byte) => (/[A-Za-z0-9._-]/.test(String.fromCharCode(byte)) && byte < 128 ? String.fromCharCode(byte) : "_"))
		.join("")
		.replace(/^_+|_+$/g, "");
	return kept === "" || kept === "." || kept === ".." ? "run" : kept;
}

/** The run's name without its time. */
export const runName = (typed: string): string => sanitized(typed.trim().slice(0, 80));

/** `name` with the date and the time, as the backend names a run itself. */
export function runId(name: string, now: Date): string {
	const two = (n: number) => String(n).padStart(2, "0");
	const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
	return `${name}_${day}_${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

/** The ids of a queue's runs. */
export function queueIds(root: string, filters: readonly string[]): string[] {
	const counts = new Map<string, number>();
	return filters.map((filter, at) => {
		const plain = sanitized(filter);
		const leaf = plain === "run" ? `item-${at + 1}` : plain;
		const count = (counts.get(leaf) ?? 0) + 1;
		counts.set(leaf, count);
		return `${root}/${count > 1 ? `${leaf}-${count}` : leaf}`;
	});
}

/** Whether the backend takes the file `name` for `pattern`: `*` and `?`, whatever the case. */
export function matches(pattern: string, name: string): boolean {
	if (pattern === "") return true;
	const rule = pattern
		.replace(/[.+()[\]{}^$|\\]/g, "\\$&")
		.replaceAll("*", ".*")
		.replaceAll("?", ".");
	return new RegExp(`^${rule}$`, "is").test(name);
}
