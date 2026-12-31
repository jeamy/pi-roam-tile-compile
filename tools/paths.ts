// Paths on the backend's machine, and the names it makes of them. From tile_compile at f943179f, `tools_routes.cpp`:
// what is shown before a tool runs has to be what is written.

const PICTURE = /\.(fits?|fts)$/i;
const RAW_STACK = /[\\/]artifacts[\\/]preprocess$/;
const PACKED = /\.(fits?|fts)(\.fz)?$/i;

/** Whether `path` says one place, whoever reads it: from the root on, and without steps back. */
export const isPlain = (path: string): boolean =>
	(path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path)) &&
	path
		.split(/[\\/]/)
		.slice(1)
		.every((part) => part !== "" && part !== "." && part !== "..");

export const isPicture = (path: string): boolean => PICTURE.test(path);
/** A picture as it may be read: packed too. */
export const isAnyPicture = (path: string): boolean => PACKED.test(path);
export const parentOf = (path: string): string => path.replace(/[\\/][^\\/]*$/, "") || "/";
export const nameOf = (path: string): string => path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
export const joined = (folder: string, name: string): string => {
	const between = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
	return /[\\/]$/.test(folder) ? `${folder}${name}` : `${folder}${between}${name}`;
};
/** `path` without what says that it is a FITS file. */
export const stemOf = (path: string): string => path.replace(PACKED, "");

/** A picture's name beside it with `end` before its suffix. */
export const named = (path: string, end: string): string => `${stemOf(path)}${end}.fits`;

/** Where the backend looks for a picture's solution (`guess_wcs_path`). */
export const wcsOf = (picture: string): string => `${stemOf(picture)}.wcs`;
/** What ASTAP writes beside a picture: the solution, and an `.ini` also when it finds none. */
export const solvedFiles = (picture: string): string[] => [wcsOf(picture), `${stemOf(picture)}.ini`];
/** What a solved picture is saved as: a copy of it and one of its solution (`replace_extension`). */
export const savedFiles = (target: string): string[] => [target, target.replace(/\.[^.\\/]*$/, ".wcs")];

/** The folder of the run at `dir`: the backend lists a raw stack by the folder of its log, deep in its own. */
export const runFolder = (dir: string): string => dir.replace(RAW_STACK, "");

/** `path` without its last suffix, as C++'s `stem` has it. */
export const bare = (path: string): string => path.replace(/\.[^.\\/]*$/, "");
/** What a colour calibration writes: the picture and its three channels (`cmd_pcc_run`). */
export const calibratedFiles = (output: string): string[] => [
	output,
	...["_R.fit", "_G.fit", "_B.fit"].map((end) => `${bare(output)}${end}`),
];

/** `path` as a disk reads it that takes capitals and small letters for one: for comparing alone. */
export const fold = (path: string): string => path.normalize("NFC").toLowerCase();

/** An absolute `path` without its steps back and doubled separators, `""` for any other. */
export function cleaned(path: string): string {
	const [root] = /^(\/|[A-Za-z]:[\\/])/.exec(path) ?? [];
	if (root === undefined) return "";
	const parts: string[] = [];
	for (const part of path.slice(root.length).split(/[\\/]/)) {
		if (part === "..") parts.pop();
		else if (part !== "" && part !== ".") parts.push(part);
	}
	return root + parts.join(root.endsWith("\\") ? "\\" : "/");
}

/** Whether `path` is `folder` or in it. */
export const isWithin = (path: string, folder: string): boolean =>
	path === folder || (path.startsWith(folder) && /[\\/]/.test(path.charAt(folder.length)));
