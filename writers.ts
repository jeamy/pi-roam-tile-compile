// Who writes into a folder, or may still: asked before anything else is done to it. A resume asks it, and so may a start, a
// deletion and a save of the live editor. It reads only.

import { fieldsAt, isFields, listOf, numberOf, textOf } from "./backend/parse.ts";
import { editsAt } from "./editor/writing.ts";
import { backendOf } from "./send-once.ts";
import type { Context, Reference } from "./shell/objects.ts";
import type { Holds } from "./shell/orders.ts";
import { type BackendJob, readJobs } from "./tools/calls.ts";
import { Disk } from "./tools/disk.ts";
import { TYPES } from "./tools/facts.ts";
import { bare, calibratedFiles, cleaned, fold, isPlain, isWithin, joined, runFolder } from "./tools/paths.ts";

export type Writer = {
	/** `run`: a run of the pipeline, its start, resume or deletion. `tool`: one of the tools. `editor`: a live editor. */
	readonly by: "run" | "tool" | "editor";
	/**
	 * `running`: a job of the backend. `ending`: one that was cancelled and whose process may not have ended. `open`: it
	 * was sent, and nobody knows yet whether it began. `idle`: an editor's session that writes nothing now, but may with
	 * its next step.
	 */
	readonly state: "running" | "ending" | "open" | "idle";
	/** What it writes, links followed: a folder, or what the names of its files begin with. */
	readonly path: string;
	/** The backend's job, `""` where none is known. */
	readonly job: string;
};

export type Asking = {
	readonly address: string;
	readonly holds: Reference<typeof Holds>;
	readonly signal: AbortSignal;
};

/**
 * All that writes into `folder` or a folder in it, as the backend at `address` and this Pi know it. A start of a new run
 * without an answer isn't among them: nobody knows its folder (`startOf` in `send-once.ts`). Rejects with a
 * `BackendFailure` when the backend can't say: then nobody may take the folder for free.
 */
export async function writersInto(folder: string, { address, holds, signal }: Asking, ctx: Context): Promise<Writer[]> {
	const disk = new Disk(address, signal);
	const asked = await disk.folder(runFolder(folder));
	const found: Writer[] = [];
	// Capitals aside: some disks take both for one.
	const meets = (place: Place, path: string) =>
		// Who works on a folder works on all in it; a file is one alone.
		isWithin(fold(path), fold(asked)) || (place.isFolder && isWithin(fold(asked), fold(path)));
	const add = async (place: Place, rest: Omit<Writer, "path">) => {
		const path = place.isFolder ? await disk.folder(place.path) : (await disk.file(place.path)).real;
		if (meets(place, path)) found.push({ ...rest, path });
	};
	// First what is held: an order between the two has its job by the time the hold is let go.
	const held = await holds.all(ctx);
	for (const job of await readJobs(address, signal)) {
		if (!isWriting(job)) continue;
		const by = TOOLS.has(job.type) ? "tool" : "run";
		const rest = { by, state: job.isActive ? "running" : "ending", job: job.id } as const;
		for (const place of placesOf(job)) await add(place, rest);
	}
	for (const [what, hold] of Object.entries(held)) {
		const tool = heldPath(what, address);
		const rest = { state: "open", job: "" } as const;
		if (tool !== undefined) await add({ path: tool, isFolder: false }, { by: "tool", ...rest });
		// A run is held by its folder, whichever backend it was sent to.
		else if (isPlain(what) && hold.at !== "")
			await add({ path: runFolder(what), isFolder: true }, { by: "run", ...rest });
	}
	for (const { path, state } of editsAt(address))
		await add({ path, isFolder: false }, { by: "editor", state, job: "" });
	return found;
}

type Place = { readonly path: string; readonly isFolder: boolean };

const TOOLS: ReadonlySet<string> = new Set([TYPES.solve, TYPES.pcc, TYPES.stack]);
/** For how long a cancelled process is taken to be there still when it leaves no exit code. */
const ENDING_MS = 30_000;

/** Whether the job writes, or its process may although it was cancelled. */
export function isWriting({ type, isActive, state, endedAt, data }: BackendJob): boolean {
	if (isActive) return true;
	if (state !== "cancelled" || numberOf(data.exit_code) !== null) return false;
	// The backend can't end ASTAP: a solving that was cancelled goes on until it is through, which changes its state.
	if (type === TYPES.solve) return true;
	const hasProcess = TOOLS.has(type) || type === "run" || type === "resume";
	return hasProcess && Date.now() - Date.parse(endedAt) < ENDING_MS;
}

/** The folders of the runs a job works on or is about to: as it names them, or by the run's id as the backend does. */
export function runFoldersOf({ data }: BackendJob): string[] {
	const [dir, runs, id] = [data.run_dir, data.runs_dir, data.run_id].map((one) => textOf(one, 4096));
	const of = (dir: string, id: string) => dir || (runs && id ? joined(runs, id) : "");
	const queued = listOf(data.queue).flatMap((item) => {
		const { run_dir, run_id, state } = fieldsAt(item);
		if (!isFields(item) || !["pending", "running", ""].includes(textOf(state, 40))) return [];
		return [of(textOf(run_dir, 4096), textOf(run_id, 1024))];
	});
	// The backend keeps a path as it was given, doubled separators and all.
	return [of(dir ?? "", id ?? ""), ...queued].map(cleaned).filter(Boolean).map(runFolder);
}

/** All the files a tool's job writes that is no folder's, as the backend names them. */
export function filesOf({ type, data }: BackendJob): string[] {
	const [wcs, output] = [data.wcs_path, data.output_rgb].map((one) => cleaned(textOf(one, 4096)));
	if (type === TYPES.solve && wcs) return [wcs, `${bare(wcs)}.ini`];
	return type === TYPES.pcc && output ? calibratedFiles(output) : [];
}
/** What the files begin with that an order without an answer may still write at `address`. */
export async function heldStems({ address, holds }: Omit<Asking, "signal">, ctx: Context): Promise<string[]> {
	return Object.keys(await holds.all(ctx)).flatMap((what) => heldPath(what, address) ?? []);
}

function placesOf(job: BackendJob): Place[] {
	const files = { [TYPES.solve]: job.data.wcs_path, [TYPES.pcc]: job.data.output_rgb }[job.type];
	const path = cleaned(textOf(files, 4096));
	if (path !== "") return [{ path, isFolder: false }];
	return runFoldersOf(job).map((path) => ({ path, isFolder: true }));
}

const FILES = "files";
/** What a tool's order is held by for the files it writes at a backend: `stem` is what their names begin with. */
export const holdOfFiles = (address: string, stem: string): string =>
	["tool", backendOf(address), FILES, stem].join(" ");
/** The path in such a hold at `address`, undefined for any other. */
function heldPath(what: string, address: string): string | undefined {
	const start = holdOfFiles(address, "");
	return what.startsWith(start) ? what.slice(start.length) : undefined;
}
