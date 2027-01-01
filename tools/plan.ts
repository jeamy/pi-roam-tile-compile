// What an order would do, looked at before it is confirmed and again right before it is sent: the files there already, the
// runs they lie in, what else is computed. It reads only.

import { BackendFailure } from "../backend/failure.ts";
import type { Run } from "../contract.ts";
import { editsAt } from "../editor/writing.ts";
import { backendOf } from "../send-once.ts";
import { uuidv7 } from "../shell/objects.ts";
import { createHash } from "../shell/runtime.ts";
import { filesOf, isWriting, runFoldersOf } from "../writers.ts";
import { type BackendJob, readJobs } from "./calls.ts";
import { Disk } from "./disk.ts";
import { type Drafted, type Ground, NOTHING, note, obstacle } from "./draft.ts";
import { DOWNLOADS, TYPES, WRITES_FILES } from "./facts.ts";
import type { Obstacle, Order, ToolPlan } from "./model.ts";
import { ORDERS } from "./orders.ts";
import {
	bare,
	calibratedFiles,
	fold,
	isAnyPicture,
	isPlain,
	isWithin,
	joined,
	nameOf,
	parentOf,
	runFolder,
} from "./paths.ts";

/** A plan with what would be sent, and the backend's jobs as they were. */
export type Looked = { readonly plan: ToolPlan; readonly drafted: Drafted; readonly before: readonly string[] };

/** How long a download cancelled may still write: the backend looks at a cancel between two attempts and pages. */
export const HOLD_MS = 35_000;
/** When a download was cancelled from this Pi last, by its backend and type: for all tables, and by this clock. */
const cancelled = new Map<string, number>();
export const noteCancel = (address: string, type: string): void =>
	void cancelled.set(`${backendOf(address)} ${type}`, Date.now());

/** Jobs of the tools that compute and have no run's folder. */
const COMPUTES = [TYPES.solve, TYPES.pcc];
/** A plan is this process's: one shown before a restart starts nothing after it. */
const SALT = uuidv7();

export async function planOrder(ground: Ground, order: Order, runs: readonly Run[]): Promise<Looked> {
	try {
		return await look(ground, order, runs);
	} catch (error) {
		if (!(error instanceof BackendFailure)) throw error;
		const { answer, problem } = error;
		// The backend refuses a folder it may not go to in its own words.
		const obstacles = [
			answer === undefined ? obstacle(problem) : obstacle("refused", "", answer.words || answer.code),
		];
		const plan = planOf(NOTHING, { kind: answer === undefined ? "failed" : "blocked", obstacles });
		return { plan, drafted: NOTHING, before: [] };
	}
}

const planOf = (drafted: Drafted, more: Partial<ToolPlan>): ToolPlan => ({
	...{
		kind: "blocked",
		token: "",
		obstacles: [...drafted.obstacles],
		reads: [],
		files: [],
		stem: "",
		inRuns: [],
		others: [],
	},
	...{ folder: drafted.folder, bytes: drafted.bytes, computes: drafted.computes, notes: [...drafted.notes] },
	...{ program: drafted.program, programFolder: drafted.programFolder, programs: [...drafted.programs] },
	...{ source: drafted.source, archives: [...drafted.archives] },
	...more,
});

async function look(ground: Ground, order: Order, runs: readonly Run[]): Promise<Looked> {
	const { address, signal } = ground;
	const drafted = await ORDERS[order.kind](ground, order);
	if (drafted.obstacles.length > 0) return { plan: planOf(drafted, {}), drafted, before: [] };
	const { reads, writes, folder, mark, path, body } = drafted;
	const vague = [...reads, ...writes].find((one) => !isPlain(one));
	if (vague !== undefined) {
		return { plan: planOf(drafted, { obstacles: [obstacle("notPlain", vague)] }), drafted, before: [] };
	}
	const obstacles: Obstacle[] = [];
	const disk = new Disk(address, signal);

	for (const at of new Set([...[...reads, ...writes].map(parentOf), ...(folder === "" ? [] : [folder])])) {
		if ((await disk.look(at)).kind === "denied") obstacles.push(obstacle("denied", at));
	}
	const sources: string[] = [];
	for (const file of reads) {
		const { real, isThere } = await disk.file(file);
		sources.push(real);
		if (!isThere && (await disk.look(parentOf(file))).kind !== "denied") obstacles.push(obstacle("missing", file));
	}
	// Not looked at where nothing is named that could be one of them.
	const originals: string[] = [];
	const notes = [...drafted.notes];
	if (writes.length > 0 || order.kind === "stack") {
		const { paths, unknown } = await ground.originals();
		if (unknown !== "") notes.push(note("lightsUnknown", unknown));
		for (const one of paths) {
			if (!isPlain(one)) continue;
			// A file of whatever kind, or a folder.
			const { isThere, real } = await disk.file(one);
			originals.push(isThere ? real : await disk.folder(one));
		}
	}

	const files: ToolPlan["files"] = [];
	for (const file of writes) {
		const { real, isThere, isLink, twin } = await disk.file(file);
		files.push({ path: file, exists: isThere, real: real === file ? "" : real });
		// Alike but for capitals: on many disks that is the very file.
		const alike = (one: string) => one !== real && fold(one) === fold(real);
		const source = sources.find(alike);
		if (sources.includes(real)) obstacles.push(obstacle("sameFile", file));
		else if (source !== undefined) obstacles.push(obstacle("otherCase", source));
		else if (editsAt(address).some(({ path }) => fold(path) === fold(real)))
			obstacles.push(obstacle("editorFile", file));
		else if (isLink) obstacles.push(obstacle("targetLink", `${file} → ${real}`));
		// Beside the lights a new file may come; none that is there is replaced.
		else if (originals.some((one) => fold(one) === fold(real))) obstacles.push(obstacle("original", real));
		else if (
			isAnyPicture(real) &&
			originals.some((one) => (isThere || !isWithin(real, one)) && isWithin(fold(real), fold(one)))
		) {
			obstacles.push(obstacle("original", real));
		} else if (!isThere && twin !== "") {
			obstacles.push(obstacle("otherCase", joined(parentOf(file), twin)));
		}
	}

	const into = [...new Set([...files.map(({ path, real }) => parentOf(real || path))])];
	if (folder !== "") into.push(await disk.folder(folder));
	if (order.kind === "stack" && into.some((at) => originals.some((one) => isWithin(fold(at), fold(one))))) {
		obstacles.push(obstacle("intoOriginals", folder));
	}

	const jobs = await readJobs(address, signal);
	const names = new Map(runs.map(({ dir, name }) => [runFolder(dir), name]));
	/** The runs written into, by their folders: those listed, and any other folder that looks like one's. */
	const touched = new Map<string, string>();
	const busy = new Map<string, string>();
	const computed = [...runs.filter(({ status }) => status === "running").map(({ dir }) => runFolder(dir))];
	for (const dir of new Set([...computed, ...jobs.filter(isWriting).flatMap(runFoldersOf)])) {
		busy.set(await disk.folder(dir), names.get(dir) ?? nameOf(dir));
	}
	for (const at of into) {
		for (const [dir, name] of names) {
			// As it is listed; read for its links only where the names alone don't tell.
			if (isWithin(at, dir)) touched.set(dir, name);
		}
		const above = await disk.runAbove(at);
		if (above !== undefined && !touched.has(above)) {
			let known = names.get(above) ?? "";
			for (const [dir, name] of names) {
				if (known === "" && nameOf(dir) === nameOf(above) && (await disk.folder(dir)) === above) known = name;
			}
			touched.set(above, known || nameOf(above));
		}
		for (const [dir, name] of busy) if (isWithin(fold(at), fold(dir))) obstacles.push(obstacle("runBusy", name));
	}
	for (const dir of new Set([...touched.keys(), ...runs.map(({ dir }) => dir).filter((dir) => names.has(dir))])) {
		// A resume without an answer may still begin there. It is held by the folder as the run was listed.
		const isHere = touched.has(dir) || into.some((at) => isWithin(at, dir));
		if (isHere && (await ground.isHeld(dir))) obstacles.push(obstacle("runHeld", touched.get(dir) ?? nameOf(dir)));
	}

	// What another job writes now, or may still: neither is it written over, nor read half finished.
	const inWork = new Set<string>();
	for (const file of jobs.filter(isWriting).flatMap(filesOf)) inWork.add(fold((await disk.file(file)).real));
	const own = files[0] === undefined ? "" : bare(files[0].real || files[0].path);
	const mayCome = files.length === 0 ? [] : (await ground.heldStems()).filter((stem) => stem !== own);
	const isHeldFile = (at: string) =>
		mayCome.some(
			(stem) => fold(bare(at)) === fold(stem) || calibratedFiles(`${stem}.fits`).map(fold).includes(fold(at)),
		);
	for (const { path, real } of files) {
		const at = real || path;
		if (inWork.has(fold(at)) || isHeldFile(at)) obstacles.push(obstacle("fileBusy", at));
	}
	for (const source of sources) if (inWork.has(fold(source))) obstacles.push(obstacle("fileBusy", source));

	if (mark.type !== "" && jobs.some((job) => job.type === mark.type && isWriting(job))) {
		obstacles.push(obstacle("goesOn"));
	}
	if (DOWNLOADS.has(order.kind)) {
		const left = HOLD_MS - sinceCancel(address, mark.type, jobs);
		if (left > 0) obstacles.push(obstacle("justCancelled", String(Math.ceil(left / 1000))));
	}

	const inRuns = [...new Set(touched.values())];
	const latest = mark.type === "" ? "" : (jobs.find(({ type }) => type === mark.type)?.id ?? "");
	const token = createHash("sha256")
		.update(JSON.stringify([SALT, address, order, path, body, files, folder, inRuns, latest]))
		.digest("base64url");
	const [first] = files;
	const isReady = obstacles.length === 0;
	const plan = planOf(drafted, {
		...{ kind: isReady ? "ready" : "blocked", token: isReady ? token : "" },
		...{ obstacles: distinct(obstacles), files, inRuns, reads: [...reads], notes },
		stem:
			first !== undefined && WRITES_FILES.has(order.kind)
				? bare(first.real || first.path)
				: order.kind === "stack"
					? await disk.folder(folder)
					: "",
		others: othersOf(jobs, busy),
	});
	return { plan, drafted, before: jobs.map(({ id }) => id) };
}

const distinct = (obstacles: readonly Obstacle[]): Obstacle[] => [
	...new Map(obstacles.map((one) => [`${one.code} ${one.what}`, one])).values(),
];

/** How long ago the last download of `type` was cancelled, from here or from elsewhere; endless when none was. */
function sinceCancel(address: string, type: string, jobs: readonly BackendJob[]): number {
	const own = Date.now() - (cancelled.get(`${backendOf(address)} ${type}`) ?? 0);
	const theirs = jobs
		.filter((job) => job.type === type && job.state === "cancelled")
		.map(({ endedAt }) => Date.now() - Date.parse(endedAt))
		// Another machine's clock may be ahead a little.
		.filter((since) => since > -HOLD_MS);
	return Math.min(own, ...theirs);
}

function othersOf(jobs: readonly BackendJob[], busy: ReadonlyMap<string, string>): string[] {
	const tools = jobs.filter(({ type, isActive }) => isActive && COMPUTES.includes(type)).map(({ type }) => type);
	return [...new Set([...busy.values(), ...tools])];
}
