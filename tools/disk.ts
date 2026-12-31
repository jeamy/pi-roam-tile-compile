// The backend's folders as an order meets them: where a path really is once its links are followed, what lies there, and
// which run it belongs to. Each folder is read once for a plan.
import { type Folder, lookInto } from "./calls.ts";
import { joined, nameOf, parentOf } from "./paths.ts";

/** Further up nobody has a run, and no path is deeper by names that aren't there. */
const UP = 12;

export type Place = {
	/** Where it is, links followed. */
	readonly real: string;
	readonly isThere: boolean;
	/** Whether the name itself is a link: written to, it changes what it leads to. */
	readonly isLink: boolean;
	/** Another name there that differs in capitals alone, `""` for none: some disks take both for one. */
	readonly twin: string;
};

export class Disk {
	readonly #address: string;
	readonly #signal: AbortSignal;
	readonly #read = new Map<string, Promise<Folder>>();
	constructor(address: string, signal: AbortSignal) {
		this.#address = address;
		this.#signal = signal;
	}

	look(path: string): Promise<Folder> {
		const known = this.#read.get(path) ?? lookInto(this.#address, path, this.#signal);
		this.#read.set(path, known);
		return known;
	}

	/** Where the folder `path` is, or would be once it is made. */
	async folder(path: string, depth = 0): Promise<string> {
		const folder = await this.look(path);
		if (folder.kind === "listed") return folder.path;
		const parent = parentOf(path);
		if (folder.kind === "denied" || parent === path || depth >= UP) return path;
		return joined(await this.folder(parent, depth + 1), nameOf(path));
	}

	async file(path: string): Promise<Place> {
		const [parent, name] = [parentOf(path), nameOf(path)];
		const folder = await this.look(parent);
		const plain = joined(await this.folder(parent), name);
		if (folder.kind !== "listed") return { real: plain, isThere: false, isLink: false, twin: "" };
		const real = folder.entries.get(name);
		const low = name.toLowerCase();
		const twin = [...folder.entries.keys()].find((one) => one !== name && one.toLowerCase() === low) ?? "";
		return { real: real ?? plain, isThere: real !== undefined, isLink: real !== undefined && real !== plain, twin };
	}

	/** The run's folder that `path`, a folder with its links followed, lies in: by what is there, whoever lists it. */
	async runAbove(path: string): Promise<string | undefined> {
		let at = path;
		for (let up = 0; up < UP; up += 1) {
			const folder = await this.look(at);
			if (folder.kind === "denied") return undefined;
			if (folder.kind === "listed" && folder.entries.has("artifacts")) {
				if (["logs", "outputs", "config.yaml"].some((name) => folder.entries.has(name))) return at;
			}
			const parent = parentOf(at);
			if (parent === at) return undefined;
			at = parent;
		}
		return undefined;
	}
}
