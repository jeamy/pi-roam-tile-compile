// Which folders the backend is never allowed from here. What it is allowed it may read, write runs into and delete runs
// from, for good.

/** Folders of the operating system, and all below them. */
const SYSTEM = [
	...[
		"/bin",
		"/boot",
		"/dev",
		"/etc",
		"/lib",
		"/lib32",
		"/lib64",
		"/libx32",
		"/proc",
		"/root",
		"/sbin",
		"/snap",
		"/sys",
	],
	...["/usr", "/var", "/system", "/library", "/applications", "/private"],
];
/** Folders that hold everyone's: only something below them. */
const SHARED = [
	...["/home", "/users", "/run", "/run/media", "/opt", "/srv", "/tmp"],
	// Every drive there is.
	...["/mnt", "/media", "/volumes"],
];
const WINDOWS = ["windows", "program files", "program files (x86)", "programdata"];

/** `path` with single slashes, and none at its end. */
export const tidied = (path: string): string => path.replace(/\/{2,}/g, "/").replace(/(?<=.)\/$/, "");

/** Why `path` isn't sent to the backend, undefined when it may be. It can't see where a link leads. */
export function grantRefusal(path: string): "relative" | "whole" | "dots" | "system" | "control" | undefined {
	// The backend keeps its folders one per line.
	// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for
	if (/[\u0000-\u001f\u007f]/.test(path)) return "control";
	const drive = /^[A-Za-z]:(?=[\\/])/.exec(path)?.[0] ?? "";
	if (drive === "" && !path.startsWith("/")) return "relative";
	const parts = path
		.slice(drive.length)
		.split(/[\\/]+/)
		.filter(Boolean);
	// The backend follows them before it stores the folder: `/home/..` is all there is.
	if (parts.some((part) => part === "." || part === "..")) return "dots";
	if (parts.length === 0) return "whole";
	if (drive !== "") {
		const [first] = parts;
		return WINDOWS.includes(first!.toLowerCase()) || (parts.length === 1 && /^users$/i.test(first!))
			? "system"
			: undefined;
	}
	const plain = `/${parts.join("/")}`.toLowerCase();
	const isSystem = SYSTEM.some((one) => plain === one || plain.startsWith(`${one}/`)) || SHARED.includes(plain);
	return isSystem || (plain.startsWith("/run/") && !plain.startsWith("/run/media/")) ? "system" : undefined;
}
