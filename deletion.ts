// What has to be known before a run is deleted, all of it read from the one backend the deletion would go to: that it is
// a run of its own, that nothing else is lost with its folder, and exactly what a person is shown. And what is left
// afterwards: a run is gone when its folder is, not when the list lacks it.

import { BackendFailure } from "./backend/failure.ts";
import { readConfig, readFiles, readLogHead, readRuns } from "./backend/http.ts";
import { lookInto, readGoingOn, readRoots, resolveBlocked } from "./backend/launch.ts";
import { readActive } from "./backend/resume.ts";
import { inputOf } from "./backend/run-start.ts";
import { readStatus } from "./backend/socket.ts";
import { Traces } from "./backend/traces.ts";
import { readTree } from "./backend/tree.ts";
import { unseenOf } from "./busy-messages.ts";
import { foreignAmong } from "./config/run-files.ts";
import { configValues } from "./config/yaml.ts";
import { type RunRef, sameRun } from "./contract.ts";
import type { DeleteLook, Deletion } from "./launch.ts";
import { busyBy } from "./send-once.ts";
import { createHash } from "./shell/runtime.ts";

/** A run written to within this time may be computed where the backend doesn't look. */
const FRESH_MS = 120_000;
/** The folders and files a run's config takes its calibration from. */
const SOURCES = ["bias_dir", "darks_dir", "flats_dir", "bias_master", "dark_master", "flat_master"];

const NOTHING: DeleteLook = {
	...{ kind: "failed", dir: "", files: 0, bytes: 0, unsized: 0, seq: 0, modified: "", input: "", stays: false },
	...{ unsure: [], foreign: [], moreForeign: 0, unseen: [], beside: [], what: "", words: "", token: "" },
};

/** `path` for comparing: a Windows path has both kinds of slash, and some systems take no notice of the case. */
const plain = (path: string) =>
	path
		.replaceAll("\\", "/")
		.replace(/(?<=.)\/+$/, "")
		.toLowerCase();
/**
 * Whether `path` is `folder` or in it. Only ever asked to hold something back, so two that differ in their case alone
 * count as one.
 */
export const isWithin = (path: string, folder: string): boolean =>
	`${plain(path)}/`.startsWith(plain(folder) === "/" ? "/" : `${plain(folder)}/`);
const isAbsolute = (path: string) => /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(path);
const parentOf = (path: string) => path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "") || "/";
const nameOf = (path: string) => /[^\\/]*$/.exec(path.replace(/[\\/]+$/, ""))![0];

/** How many of the files that may be someone's own are named. */
const NAMED_MOST = 40;
/** How many of what lies beside the run's folder are kept, to tell a deletion from a drive that is away. */
const BESIDE_MOST = 20;

/** Looks at `run` at `address`. Nothing speaks against its deletion when the answer is `ready`. */
export async function lookAtRun(address: string, run: RunRef, signal: AbortSignal): Promise<DeleteLook> {
	try {
		return await look(address, run, signal);
	} catch (error) {
		if (signal.aborted || !(error instanceof BackendFailure)) throw error;
		return { ...NOTHING, words: error.answer?.words || error.answer?.code || error.message };
	}
}

async function look(address: string, run: RunRef, signal: AbortSignal): Promise<DeleteLook> {
	// The backend's list as it is now, not the table's: that may be of another backend.
	const runs = await readRuns(address, signal);
	const listed = runs.find((one) => sameRun(one, run));
	if (listed === undefined) return { ...NOTHING, kind: "notListed" };
	const folder = await lookInto(address, run.dir, signal);
	if (folder.kind === "missing") return { ...NOTHING, kind: "notListed" };
	if (folder.kind !== "there") return { ...NOTHING, words: folder.kind };
	const dir = folder.path || run.dir;
	const [active, jobs, status, listing, roots, head, yaml, tree, above, asked] = await Promise.all([
		readActive(address, run, signal),
		readGoingOn(address, signal),
		readStatus(address, run, signal),
		readFiles(address, run, signal),
		readRoots(address, signal),
		readLogHead(address, run, signal),
		// A run that broke off early may have none.
		readConfig(address, run, signal).catch((error) => {
			if (error instanceof BackendFailure && error.answer !== undefined) return "";
			throw error;
		}),
		readTree(address, dir, signal),
		lookInto(address, parentOf(dir), signal),
		new Traces(address).asked(signal),
	]);
	const input = inputOf(head);
	const values = configValues(yaml);
	const configured = (key: string): string => {
		const json = values?.get(key);
		const value: unknown = json === undefined ? "" : JSON.parse(json);
		return typeof value === "string" ? value : "";
	};
	const known = new Set(listing.map(({ path }) => path));
	const files = [...new Set([...known, ...tree.files])].sort();
	const named = ["hypermetric_stretch.output_rgb", "annotation.output"].map(configured).filter(Boolean);
	const foreign = [
		...foreignAmong(files, named),
		...tree.links.filter(({ path }) => !known.has(path)).map(({ path, to }) => `${path} -> ${to}`),
	];
	const shown: DeleteLook = {
		...NOTHING,
		dir,
		files: files.length,
		bytes: listing.reduce((sum, { size }) => sum + size, 0),
		unsized: files.length - known.size,
		seq: Math.max(0, ...asked.map(({ seq }) => seq)),
		modified: listed.modified,
		input,
		foreign: foreign.slice(0, NAMED_MOST),
		moreForeign: Math.max(0, foreign.length - NAMED_MOST),
		unseen: [...tree.unseen],
		beside: above.kind === "there" ? above.names.filter((name) => name !== nameOf(dir)).slice(0, BESIDE_MOST) : [],
	};

	/** Whether it lies in the run's folder, whichever of its two names it is told by. */
	const inside = (path: string) => isWithin(path, dir) || isWithin(path, run.dir);
	const allowed = [roots.runsDir, ...roots.items].filter(Boolean);
	const root = allowed.find((one) => isWithin(one, dir) || isWithin(one, run.dir));
	if (root !== undefined) return { ...shown, kind: "runsRoot", what: root };
	// The list ends at 100 runs, and has only those below the backend's own folder: the files tell of any other.
	const nested = files.filter((path) => /(^|\/)(run_)?events\.jsonl$/.test(path) && !isOwnLog(path));
	const others = runs.filter((one) => !sameRun(one, run) && inside(one.dir)).map(({ id }) => id);
	if (others.length + nested.length > 0) {
		return { ...shown, kind: "holdsRuns", what: [...others, ...nested].slice(0, 10).join(", ") };
	}
	const sources = [input, ...SOURCES.map((key) => configured(`calibration.${key}`))].filter(Boolean);
	const where = new Map<string, Where>();
	for (const path of new Set(sources)) where.set(path, await whereIs(address, path, dir, inside, signal));
	const source = sources.find((path) => where.get(path) === "inside");
	if (source !== undefined) return { ...shown, kind: "lightsInside", what: source };
	const stays = where.get(input) === "outside";
	const unsure = [...where].filter(([, one]) => one === "unknown").map(([path]) => path);
	// Without its config nobody knows what it was calibrated with.
	if (values === undefined || yaml === "") unsure.push("config.yaml");

	const goesOn = status.status === "running" || status.status === "pending";
	// A backend that tells of result pictures calls a run broken off only when no job and no process works in its folder;
	// one from before looks for less, and the run may still be written to.
	const ended =
		["completed", "failed", "cancelled"].includes(status.status) ||
		(status.status === "aborted" && listed.result !== undefined);
	const fresh = !ended && Math.abs(Date.now() - Date.parse(listed.modified)) < FRESH_MS;
	const isIts = active.some(({ own, alike }) => own || alike) || jobs.some((job) => job.run === run.id);
	if (goesOn || fresh || isIts) {
		return { ...shown, kind: "active", what: goesOn ? (unseenOf(busyBy(status.activity)) ?? "") : "" };
	}
	const sizes = listing.map(({ path, size }) => [path, size]).sort(([a], [b]) => (a! < b! ? -1 : 1));
	const found = { ...shown, kind: "ready" as const, stays, unsure };
	// Every name and size, not their sums: a file someone put in another's place is another folder.
	const all = JSON.stringify([address, run, dir, listed.modified, input, unsure, sizes, tree]);
	return { ...found, token: createHash("sha256").update(all).digest("base64url") };
}

/** Where the backend writes a run's own log. */
const isOwnLog = (path: string) => /^(logs\/)?(run_)?events\.jsonl$/.test(path);

type Where = "inside" | "outside" | "unknown";

/** Where `path`, which a run was made of, lies: `outside` only when the backend has followed it there. */
async function whereIs(
	address: string,
	path: string,
	dir: string,
	inside: (path: string) => boolean,
	signal: AbortSignal,
): Promise<Where> {
	if (inside(path)) return "inside";
	if (!isAbsolute(path)) {
		// Nobody tells from which folder the runner took it. One that names the run's folder is taken for in it.
		const parts = plain(path).split("/");
		return parts.includes(plain(nameOf(dir))) ? "inside" : "unknown";
	}
	const tell = (real: string): Where => (real === "" ? "unknown" : inside(real) ? "inside" : "outside");
	const folder = await lookInto(address, path, signal);
	if (folder.kind === "there") return tell(folder.path);
	if (folder.kind === "noFolder") {
		// A master is a file: the folder it is in tells where it leads.
		const above = await lookInto(address, parentOf(path), signal);
		return above.kind === "there" ? tell(above.paths.get(nameOf(path)) ?? "") : "unknown";
	}
	if (folder.kind === "denied" && folder.blocked === true) return tell(await resolveBlocked(address, path, signal));
	return "unknown";
}

export type Left =
	/** The backend removed the folder. */
	| { readonly kind: "gone" }
	/** The folder can't be found, and nothing shows that it was deleted: its drive may be away. */
	| { readonly kind: "away" }
	/** It is there; what of it wasn't asked for. */
	| { readonly kind: "there" }
	/** It is there with as many files as before or with fewer; `what`: some of what is in it. */
	| { readonly kind: "whole" | "partial"; readonly what: string };

/**
 * What is left of `run`. A folder that isn't found is gone only when something shows it: the backend's answer (`said`),
 * its note of the deletion, or what lay beside the folder and still does. `full`: with what is in it.
 */
export async function leftOf(
	{ address, run, dir, files, beside, seq }: Pick<Deletion, "address" | "run" | "dir" | "files" | "beside" | "seq">,
	{ said, full }: { readonly said: boolean; readonly full: boolean },
	signal: AbortSignal,
): Promise<Left> {
	const folder = await lookInto(address, run.dir, signal);
	if (folder.kind === "there") {
		if (!full) return { kind: "there" };
		const tree = await readTree(address, folder.path || run.dir, signal);
		const names = folder.names.slice(0, 20).join(", ");
		const what = folder.names.length > 20 ? `${names}, …` : names || run.dir;
		return { kind: tree.files.length >= files && files > 0 && tree.unseen.length === 0 ? "whole" : "partial", what };
	}
	if (folder.kind !== "missing") throw new BackendFailure("refused", "the run's folder can't be read");
	if (said) return { kind: "gone" };
	const asked = await new Traces(address).asked(signal);
	const isIts = (one: string) => one !== "" && (one === run.dir || one === dir);
	// Only a note that came since: a folder of the same name may have been deleted before.
	if (asked.some((one) => one.seq > seq && one.kind === "delete" && one.run === run.id && isIts(one.dir)))
		return { kind: "gone" };
	const above = await lookInto(address, parentOf(dir), signal);
	if (above.kind !== "there" || above.names.includes(nameOf(dir))) return { kind: "away" };
	return { kind: beside.some((name) => above.names.includes(name)) ? "gone" : "away" };
}
