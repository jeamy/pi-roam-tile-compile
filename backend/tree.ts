// All that is in a folder, as the backend's folder browser has it. Its list of a run's files leaves out whatever has an
// ending it doesn't know (`.tif`, `.xisf`, `.fits.fz`), so what goes with a folder can't be told from that list.
import { BackendFailure, isAway } from "./failure.ts";
import { json, MIB } from "./http.ts";
import { fieldsAt, isFields, textOf } from "./parse.ts";

const LIST = { ms: 30_000, bytes: 32 * MIB };
const FOLDERS_MOST = 500;
const ENTRIES_MOST = 60_000;
const AT_ONCE = 4;

export type Tree = {
	/** Every file, by its path below the folder. */
	readonly files: readonly string[];
	/** Links that lead elsewhere: only they are deleted with the folder. */
	readonly links: readonly { readonly path: string; readonly to: string }[];
	/** Folders below it whose contents aren't known: they can't be read, or there are too many. `.` is the folder. */
	readonly unseen: readonly string[];
};

const slashes = (path: string) => path.replaceAll("\\", "/");

/** Reads the folder `dir`, given as the backend has it, and all below it. */
export async function readTree(address: string, dir: string, signal: AbortSignal): Promise<Tree> {
	const files: string[] = [];
	const links: { path: string; to: string }[] = [];
	const unseen: string[] = [];
	const waits = [{ path: dir, below: "" }];
	let folders = 0;
	let entries = 0;
	const look = async ({ path, below }: { path: string; below: string }) => {
		let items: { name: string; path: string; type: string }[];
		try {
			const query = new URLSearchParams({ path, include_files: "1" });
			const answer = await json(address, `/api/fs/list?${query}`, LIST, signal);
			if (!isFields(answer) || !Array.isArray(answer.items)) throw new BackendFailure("badAnswer", "no folder");
			items = answer.items.map((item) => {
				const { name, path, type } = fieldsAt(item);
				return { name: textOf(name, 1024), path: textOf(path, 4096), type: textOf(type, 40) };
			});
		} catch (error) {
			if (signal.aborted || !(error instanceof BackendFailure) || isAway(error)) throw error;
			unseen.push(below || ".");
			return;
		}
		entries += items.length;
		for (const item of items) {
			const at = below === "" ? item.name : `${below}/${item.name}`;
			const isHere = slashes(item.path) === `${slashes(path).replace(/\/+$/, "")}/${item.name}`;
			if (!isHere) links.push({ path: at, to: item.path });
			else if (item.type === "dir") waits.push({ path: item.path, below: at });
			else files.push(at);
		}
	};
	while (waits.length > 0) {
		if (folders >= FOLDERS_MOST || entries >= ENTRIES_MOST) {
			unseen.push(...waits.map(({ below }) => below || "."));
			break;
		}
		const some = waits.splice(0, AT_ONCE);
		folders += some.length;
		await Promise.all(some.map(look));
	}
	links.sort((a, b) => (a.path < b.path ? -1 : 1));
	return { files: files.sort(), links, unseen: unseen.sort() };
}
