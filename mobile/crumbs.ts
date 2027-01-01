// The way to a folder in steps that can be pressed: only from a folder the backend allows downwards.

export type Crumb = { readonly name: string; readonly path: string };

const withoutEnd = (folder: string) => folder.replace(/[\\/]+$/, "");
/** Whether `path` is `root` or in it. */
const isIn = (path: string, root: string): boolean =>
	path === root || withoutEnd(path) === withoutEnd(root) || /^[\\/]/.test(rest(path, root));
const rest = (path: string, root: string): string =>
	path.startsWith(withoutEnd(root)) ? path.slice(withoutEnd(root).length) : "";

/** From the innermost of `roots` that `path` lies in; empty when it is in none of them. */
export function crumbsOf(path: string, roots: readonly string[]): readonly Crumb[] {
	const [root] = roots.filter((one) => isIn(path, one)).sort((a, b) => b.length - a.length);
	if (root === undefined) return [];
	const start = withoutEnd(root);
	const slash = path.includes("\\") ? "\\" : "/";
	const steps = rest(path, root)
		.split(/[\\/]+/)
		.filter(Boolean);
	return [
		{ name: /[^\\/]*$/.exec(start)![0] || root, path: root },
		...steps.map((name, at) => ({ name, path: [start, ...steps.slice(0, at + 1)].join(slash) })),
	];
}

/** `path` before the ones used earlier. */
export const usedLately = (before: readonly string[], path: string): readonly string[] =>
	[path, ...before.filter((one) => one !== path)].slice(0, 6);
