// A run's files: what its folder holds, one of them to look at or to keep, its log as a file, and its folder opened on the
// machine. A file is only one the backend lists for a run the table lists: a page names no path of its own.
import { json, readFiles, readLines } from "./backend/http.ts";
import { base64url, fromBase64 } from "./bytes.ts";
import type { RunRef } from "./contract.ts";
import { isLoopbackAddress } from "./same-machine.ts";

/** The backend hands out no larger one. */
export const LARGEST_FILE = 512 * 1024 * 1024;
const LOG_LINES = 500_000;
const MOST_FILES = 5000;
const OPEN = { ms: 20_000, bytes: 64 * 1024 };

export async function filesOf(address: string, run: RunRef, signal: AbortSignal) {
	const files = await readFiles(address, run, signal);
	return files.slice(0, MOST_FILES).map(({ path, size }) => ({ path, size }));
}

/** Where a listed file is to be had from, null where the run has no such file. */
export async function fileAt(address: string, run: RunRef, path: string, signal: AbortSignal) {
	const file = (await readFiles(address, run, signal)).find((one) => one.path === path);
	return file === undefined ? null : { address, size: file.size };
}

export async function logOf(address: string, run: RunRef, signal: AbortSignal): Promise<string> {
	const lines = await readLines(address, run, LOG_LINES, signal);
	return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

/** Opens the run's folder in the file manager of the backend's machine: nothing where that may be another one. */
export async function openFolder(address: string, run: RunRef, signal: AbortSignal): Promise<boolean> {
	if (!isLoopbackAddress(address)) return false;
	await json(address, "/api/fs/open", OPEN, signal, { path: run.dir });
	return true;
}

const SHOWN: Readonly<Record<string, string>> = {
	...{ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", html: "text/html" },
	...{ txt: "text/plain", log: "text/plain", json: "text/plain", jsonl: "text/plain" },
	...{ yaml: "text/plain", yml: "text/plain", csv: "text/plain", md: "text/plain" },
};

/** How a file is sent: shown by the browser where it can, else saved under its name. */
export function sentAs(path: string): { readonly mime: string; readonly shown: boolean; readonly name: string } {
	const name = path.split("/").at(-1) ?? "file";
	const mime = SHOWN[name.split(".").at(-1)?.toLowerCase() ?? ""];
	if (mime === undefined) return { mime: "application/octet-stream", shown: false, name };
	return { mime: mime.startsWith("text/") ? `${mime}; charset=utf-8` : mime, shown: true, name };
}

/** A key of an address: what is asked for, as one segment. */
export const keyFor = (...parts: readonly string[]): string => base64url(JSON.stringify(parts));

export function partsOf(key: string): string[] | undefined {
	try {
		const bytes = fromBase64(key.replaceAll("-", "+").replaceAll("_", "/"));
		const parts: unknown = JSON.parse(new TextDecoder().decode(bytes));
		return Array.isArray(parts) && parts.every((part) => typeof part === "string") ? parts : undefined;
	} catch {
		return undefined;
	}
}
