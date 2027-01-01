// A new run, before anyone confirms it: which folders with how many files, which config, what differs from the last run
// over the same folder, and what speaks against it. A start makes the plan again and is sent only when it is the very
// one a person confirmed. Nothing here starts or saves anything.

import { hashOf, readCurrent } from "./backend/config.ts";
import { differences } from "./backend/config-changes.ts";
import { BackendFailure, problemOf } from "./backend/failure.ts";
import { readConfig, readLogHead } from "./backend/http.ts";
import {
	checkStart,
	type Folder,
	lookInto,
	type NowJob,
	readGoingOn,
	readGuardrails,
	readRoots,
	type Start,
	type StartCheck,
	takesQueueIds,
} from "./backend/launch.ts";
import { inputOf } from "./backend/run-start.ts";
import { Traces } from "./backend/traces.ts";
import type { Param } from "./config/catalog.ts";
import { draftChanges, draftText, foreignChanges, type StoredDraft, settled } from "./config/draft.ts";
import {
	FLAT_PATTERN,
	type Flat,
	filterKey,
	flatChanges,
	isAmong,
	isOwn,
	NO_FLAT,
	settledFlat,
	USE_FLAT,
} from "./config/flats.ts";
import { isListed, rowsOf, scanned } from "./config/lights.ts";
import { matches, queueIds, runName, sanitized } from "./config/run-names.ts";
import { configValues, withChanges } from "./config/yaml.ts";
import type { ConfigChange, Lights, Run, Scan } from "./contract.ts";
import type { ConfigChoice, StartHint, StartObstacle, StartPlan } from "./launch.ts";
import { programChanges, programsOf } from "./programs.ts";
import { keyOf } from "./run-key.ts";
import { createHash } from "./shell/runtime.ts";

/** What the table knows as a plan is made. */
export type StartTable = {
	readonly address: string;
	readonly lights: Lights;
	readonly scan: Scan;
	readonly draft: StoredDraft;
	readonly params: ReadonlyMap<string, Param>;
	readonly runs: readonly Run[];
	/** The folders of lights known runs were started with. */
	readonly inputs: Map<string, string>;
	/** Whether a queue this table started goes on. */
	readonly queueRuns: boolean;
	/** The program values an owner let be sent (`programs.ts`). */
	readonly confirmed: Readonly<Record<string, string>>;
};
/** `filter`: one filter alone, by its id; `""` for all. `text`: the config of the choice `text`. */
export type StartWanted = { readonly config: ConfigChoice; readonly filter: string; readonly text?: string };
/** A plan with what would be sent, but for the run's id: it is made as it is sent. */
export type StartLooked = { readonly plan: StartPlan; readonly start: Omit<Start, "id"> };

/** How many runs are looked through for one over the same folder: each is a call. */
const LOOKED_THROUGH = 30;
const CALIBRATION = ["bias", "dark", "flat"] as const;
const FOLDERS = { bias: "bias_dir", dark: "darks_dir", flat: "flats_dir" } as const;

const NOTHING: StartPlan = {
	...{ kind: "blocked", problem: "none", token: "", config: "saved", changes: [], queue: false, items: [] },
	...{ filters: [], filter: "" },
	...{ scan: { state: "none", at: "", frames: null, mode: null }, mode: "", calibration: [], name: "" },
	...{ runsDir: "", ownRunsDir: false, last: null, others: [], programs: [], held: null, obstacles: [], hints: [] },
	...{ errors: [], warnings: [], pathIssues: [] },
};
const UNCHECKED = { blocking: [], ok: true, errors: [], warnings: [], pathIssues: [] };
const NO_START = { yaml: "", runsDir: "", items: [], queue: false };

export async function planStart(table: StartTable, wanted: StartWanted, signal: AbortSignal): Promise<StartLooked> {
	const { config, filter } = wanted;
	try {
		return await look(table, wanted, signal);
	} catch (error) {
		if (signal.aborted || !(error instanceof BackendFailure)) throw error;
		// What can't be read may speak against it.
		return { plan: { ...NOTHING, config, filter, kind: "failed", problem: problemOf(error) }, start: NO_START };
	}
}

async function look(table: StartTable, wantedStart: StartWanted, signal: AbortSignal): Promise<StartLooked> {
	const { config, filter, text = "" } = wantedStart;
	const { address, lights, scan, params } = table;
	const obstacles: StartObstacle[] = [];
	const hints: StartHint[] = [];
	const against = (code: StartObstacle["code"], what = "") => void obstacles.push({ code, what });
	const hint = (code: StartHint["code"], what = "") => void hints.push({ code, what });

	const [current, jobs, rails, { runsDir: ownDir }, asked] = await Promise.all([
		readCurrent(address, signal),
		readGoingOn(address, signal),
		readGuardrails(address, signal),
		readRoots(address, signal),
		new Traces(address).asked(signal),
	]);

	// The config: the saved text as it is, or with the draft's changes in it. Neither is saved.
	const draft = settled(table.draft, current);
	const saved = configValues(current.yaml);
	let yaml = current.yaml;
	if (saved === undefined || saved.size === 0) against("noConfig");
	if (config === "draft") {
		if (foreignChanges(draft, current).length > 0) against("foreign");
		else {
			const changed = draftText(draft, current);
			if (changed.ok) yaml = changed.text;
			else against("unwritable", changed.path);
		}
	}
	if (config === "text") yaml = text;
	const values = configValues(yaml) ?? new Map<string, string>();
	if (config === "text" && values.size === 0) against("noText");
	const valueAt = (path: string) => values.get(path) ?? params.get(path)?.fallback;
	const textOf = (path: string) => {
		const json = valueAt(path);
		return json === undefined ? "" : String(JSON.parse(json));
	};
	const mode = textOf("data.color_mode");

	// What is computed, each folder read as it is now.
	const listed = isListed(lights, mode) ? lights.filters : [];
	const filters = rowsOf(lights, mode);
	// With every row off nothing is chosen: the folder above the list is not meant then.
	if (listed.length > 0 && filters.length === 0) against("allOff");
	const alone = filters.find(({ id }) => id === filter);
	const queue = filters.length > 0 && alone === undefined;
	const wanted =
		listed.length > 0
			? (alone === undefined ? filters : [alone]).map(({ name, folder, pattern, flat }) => ({
					flat,
					filter: name.trim(),
					folder: (folder || lights.input).trim(),
					pattern: pattern.trim(),
				}))
			: [{ filter: "", folder: lights.input.trim(), pattern: "", flat: NO_FLAT }];
	for (const { filter } of wanted) if (/^\.\.?$/.test(filter)) against("filterName", filter);
	if (queue) {
		if (!(await takesQueueIds(address, signal))) against("queueIds");
		if (table.queueRuns) against("queueRuns");
		const ids = queueIds(
			"",
			wanted.map(({ filter }) => filter),
		);
		const twice = ids.find((id, at) => ids.indexOf(id) !== at);
		if (twice !== undefined) against("sameId", twice.slice(1));
	}
	const folders = new Map<string, Folder>();
	for (const folder of new Set(wanted.map(({ folder }) => folder))) {
		if (isAbsolute(folder)) folders.set(folder, await lookInto(address, folder, signal));
	}
	const taken = new Set<string>();
	/** The files each item takes, by their names: others of the same number are another run. */
	const names: (readonly string[])[] = [];
	const lit = wanted.map(({ flat: _flat, ...item }, at) => {
		const { filter, folder, pattern } = item;
		const found = folders.get(folder);
		const name = filter || (queue ? String(at + 1) : "");
		const files = found?.kind === "there" ? found.files.filter((file) => matches(pattern, file)) : undefined;
		if (folder === "") against("noInput", name);
		else if (found === undefined) against("relative", folder);
		else if (files === undefined) against(found.kind as Exclude<Folder["kind"], "there">, folder);
		else if (files.length === 0) against("noFiles", pattern === "" ? folder : `${folder}: ${pattern}`);
		else if (alone !== undefined && found.kind === "there" && files.length < found.files.length) {
			against("patternAlone", pattern);
		} else {
			const same = JSON.stringify([folder, files]);
			if (taken.has(same)) hint("sameFiles", name);
			taken.add(same);
			if (files.length < lights.framesMin) hint("fewFrames", `${files.length}|${lights.framesMin}`);
		}
		names.push([...(files ?? [])].sort());
		return { ...item, files: files?.length ?? null };
	});

	// By what each is divided: its filter's own flats, null for the config's.
	const usesFlats = valueAt(USE_FLAT) === "true";
	const flats = wanted.map(({ flat }) => (usesFlats && isOwn(flat) ? settledFlat(flat) : null));
	const nameAt = (at: number) => wanted[at]!.filter || String(at + 1);
	const takesFlats = params.has(FLAT_PATTERN);
	if (!usesFlats && wanted.some(({ flat }) => isOwn(flat))) hint("flatsOff");
	// One from before leaves an entry's flats out without a word.
	const isUnknown = !takesFlats && flats.some((flat) => flat !== null && (queue || flat.pattern !== ""));
	if (isUnknown) against("flatOldBackend");
	const keys = wanted.map(({ filter }, at) => (filter === "" ? `#${at}` : filterKey(filter)));
	if (usesFlats && queue && new Set(keys).size > 1 && !isUnknown) {
		const without = flats.flatMap((flat, at) => (flat === null ? [nameAt(at)] : []));
		if (without.length > 0 && takesFlats) against("flatMissing", without.join(", "));
		else if (without.length > 0) hint("sameFlats");
	}
	const found = isUnknown
		? []
		: await Promise.all(
				flats.map((flat) =>
					flat === null
						? undefined
						: flatsOf(
								address,
								flat,
								textOf("calibration.flats_dir").trim(),
								textOf("calibration.pattern"),
								signal,
							),
				),
			);
	const flatNames = found.map((one) => one?.files ?? []);
	for (const [at, one] of found.entries()) {
		if (one?.no !== undefined) against(one.no, one.no === "flatNoSource" ? nameAt(at) : one.what);
		const twin = one === undefined ? -1 : found.findIndex((other) => other !== undefined && sameFiles(other, one));
		if (twin >= 0 && twin < at && keys[twin] !== keys[at]) hint("sameFlats", nameAt(at));
	}
	const items = lit.map((item, at) => ({ ...item, flat: found[at]?.what ?? "" }));
	/** The config each is computed with, as the backend makes it. */
	const yamls = flats.map((flat) => {
		if (flat === null) return yaml;
		// All it knows: one from before has no pattern for flats, and none is asked for.
		const changed = withChanges(
			yaml,
			flatChanges(flat).filter(({ path }) => params.has(path)),
		);
		if (!changed.ok) against("unwritable", changed.path || USE_FLAT);
		return changed.ok ? changed.text : yaml;
	});
	// A run of its own has no entry to name its flats in: its config does.
	if (!queue) yaml = yamls[0]!;

	// Where to: the backend makes a folder of its own there.
	const runsDir = lights.runsDir.trim();
	if (runsDir !== "") {
		if (!isAbsolute(runsDir)) against("relative", runsDir);
		else {
			const { kind } = await lookInto(address, runsDir, signal);
			if (kind === "denied") against("runsDirDenied", runsDir);
			else if (kind === "noFolder") against("noFolder", runsDir);
			else if (kind === "missing") hint("runsDirNew", runsDir);
			if (ownDir !== "" && !isIn(runsDir, ownDir)) hint("runsDirUnlisted", ownDir);
		}
	}
	const typed = alone === undefined ? lights.runName.trim() : `${lights.runName.trim() || "run"}_${alone.name.trim()}`;
	const name = runName(typed);
	if (typed !== "" && name !== typed) hint("renamed", name);

	// The table's own scan: a job of another table or page says nothing of these lights.
	const { result } = scan;
	const over = scanned(lights, mode);
	const ofThese = same(over, scan.folders);
	const isCurrent = scan.state === "done" && result !== null && ofThese;
	if (scan.state === "none" || (ofThese && !isCurrent)) hint("noScan");
	else if (!isCurrent) hint("scanOther", scan.folders.join(", "));
	else {
		for (const { folder, frames } of result.folders) {
			const now = folders.get(folder);
			if (now?.kind === "there" && now.files.length !== frames) {
				hint("scanStale", `${now.files.length}|${frames}`);
				break;
			}
		}
		if (result.errors.length > 0) hint("scanErrors");
		if (result.colorMode !== null && result.colorMode !== mode) hint("modeDiffers", `${result.colorMode}|${mode}`);
	}

	const calibration = CALIBRATION.flatMap((kind) => {
		const key = (name: string) => `calibration.${name}`;
		if (valueAt(key(`use_${kind}`)) !== "true") return [];
		// Each of the queue's names its own: the config's is nobody's.
		if (kind === "flat" && queue && !flats.includes(null)) return [{ kind, source: "" }];
		if (kind === "flat" && !queue && flats[0] !== null) return [{ kind, source: items[0]!.flat }];
		const master = valueAt(key(`${kind}_use_master`)) === "true";
		const source = textOf(key(master ? `${kind}_master` : FOLDERS[kind]));
		if (source === "") hint("noSource", kind);
		return [{ kind, source }];
	});

	for (const id of rails) hint("guardrail", id);
	const others = othersOf(jobs, table.runs);
	for (const job of jobs) if (!job.computes) hint("job", job.type);

	// Another program than the saved config names is sent nowhere before an owner let it, not even to be checked.
	const programs = programChanges(programsOf(yaml), programsOf(current.yaml), table.confirmed);
	const unconfirmed = programs.filter(({ confirmed }) => !confirmed);
	for (const { key, value } of unconfirmed) against("program", `${key}: ${value}`);
	// The shared config of a queue may lack what each entry brings: it isn't what any run is computed with.
	const checked = await Promise.all(
		unconfirmed.length > 0 ? [] : [...new Set(yamls)].map((text) => checkStart(address, text, signal)),
	);
	const { blocking, ok, ...said } = checked.length === 0 ? UNCHECKED : together(checked);
	if (!ok) against("invalid");
	for (const key of blocking) against("path", key);

	const shown: StartPlan = {
		...NOTHING,
		...said,
		config,
		changes:
			config === "text"
				? textChanges(saved ?? new Map(), values, params)
				: foreignChanges(draft, current).length > 0
					? []
					: draftChanges(draft, current, params),
		queue,
		filters: filters.map(({ id, name }, at) => ({ id, name: name.trim() || String(at + 1) })),
		filter: alone?.id ?? "",
		items,
		scan: {
			state: isCurrent ? "current" : scan.state === "done" ? "other" : "none",
			at: result?.at ?? "",
			frames: result?.frames ?? null,
			mode: result?.colorMode ?? null,
		},
		mode,
		calibration,
		programs,
		name,
		runsDir: runsDir || ownDir,
		ownRunsDir: runsDir !== "",
		last: queue || wanted.length === 0 ? null : await lastOver(table, wanted[0]!.folder, valueAt, signal),
		others,
		obstacles,
		hints,
	};
	// The filters as the backend would name them: what is sent is what the ids are made of.
	const sent = wanted.map((item, at) => ({
		...item,
		filter: item.filter === "" ? "" : sanitized(item.filter),
		flat: flats[at]!,
	}));
	const start = { yaml, runsDir, queue, items: sent };
	if (obstacles.length > 0) return { plan: { ...shown, kind: "blocked" }, start };
	// Whatever began since is another state: a plan is good for one start.
	const began = asked.findLast(({ kind }) => ["start", "queue", "resume"].includes(kind))?.seq ?? 0;
	const all = JSON.stringify([address, hashOf(yaml), items, names, flatNames, runsDir, ownDir, name, others, began]);
	return { plan: { ...shown, kind: "ready", token: hash(all) }, start };
}

/** What a config given as text has otherwise than the saved one. What neither names is the backend's default in both. */
function textChanges(
	saved: ReadonlyMap<string, string>,
	given: ReadonlyMap<string, string>,
	params: ReadonlyMap<string, Param>,
): ConfigChange[] {
	const whole = (values: ReadonlyMap<string, string>, other: ReadonlyMap<string, string>) =>
		new Map(
			[...new Set([...values.keys(), ...other.keys()])].flatMap((key) => {
				const json = values.get(key) ?? params.get(key)?.fallback;
				return json === undefined ? [] : [[key, json] as const];
			}),
		);
	return differences(whole(saved, given), whole(given, saved));
}

/** The flats a filter names, as they are now. `what`: where they are, in words; `no`: why they can't be used. */
type Flats = { readonly files: readonly string[]; readonly what: string; readonly no?: StartObstacle["code"] };

/** `shared`: the config's folder. `usual`: the config's pattern, for a folder without one of its own. */
async function flatsOf(
	address: string,
	{ from, path, pattern }: Flat,
	shared: string,
	usual: string,
	signal: AbortSignal,
): Promise<Flats> {
	const no = (no: StartObstacle["code"], what: string): Flats => ({ files: [], what, no });
	const isMaster = from === "master";
	const place = from === "config" ? shared : path;
	const what = pattern === "" ? place : `${place}: ${pattern}`;
	if (place === "") return no("flatNoSource", "");
	// The config's own the backend looks for from its folder, which the table doesn't see.
	if (!isAbsolute(place)) return from === "config" ? { files: [], what } : no("relative", place);
	const slash = Math.max(place.lastIndexOf("/"), place.lastIndexOf("\\"));
	const folder = await lookInto(address, isMaster ? place.slice(0, slash) || "/" : place, signal);
	if (folder.kind !== "there") return no(folder.kind, place);
	const isTaken = (file: string) =>
		isMaster ? file === place.slice(slash + 1) : isAmong(pattern || usual || "*", file);
	const files = folder.files.filter(isTaken).map((file) => `${folder.path}/${file}`);
	return files.length > 0 ? { files: files.sort(), what } : no(isMaster ? "missing" : "noFlats", what);
}
const sameFiles = (a: Flats, b: Flats) => a.files.length > 0 && JSON.stringify(a.files) === JSON.stringify(b.files);

/** What the checks of several configs say, each thing once. */
function together(checks: readonly StartCheck[]): StartCheck {
	const all = (of: (check: StartCheck) => readonly string[]) => [...new Set(checks.flatMap(of))];
	return {
		ok: checks.every(({ ok }) => ok),
		errors: all(({ errors }) => errors),
		warnings: all(({ warnings }) => warnings),
		pathIssues: all(({ pathIssues }) => pathIssues),
		blocking: all(({ blocking }) => blocking),
	};
}

const hash = (text: string) => createHash("sha256").update(text).digest("base64url");
const isAbsolute = (path: string) => /^(\/|[A-Za-z]:[\\/])/.test(path);
const isIn = (path: string, root: string) => `${path.replace(/\/+$/, "")}/`.startsWith(`${root.replace(/\/+$/, "")}/`);
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((one) => b.includes(one));

/** The runs that are computed now, by the backend's jobs and by its list. */
function othersOf(jobs: readonly NowJob[], runs: readonly Run[]): string[] {
	const computing = jobs.filter(({ computes }) => computes).map(({ run, type }) => run || type);
	const listed = runs.filter(({ status }) => status === "running").map(({ id }) => id);
	return [...new Set([...computing, ...listed])].sort();
}

/** The newest run over `folder`, with what the new config changes against it. */
async function lastOver(
	{ address, runs, inputs, params }: StartTable,
	folder: string,
	valueAt: (path: string) => string | undefined,
	signal: AbortSignal,
): Promise<StartPlan["last"]> {
	if (folder === "") return null;
	const wanted = folder.replace(/(?<=.)\/+$/, "");
	for (const run of runs.slice(0, LOOKED_THROUGH)) {
		const key = keyOf(run);
		let input = inputs.get(key);
		if (input === undefined) {
			input = await readLogHead(address, run, signal).then(inputOf, (error) => {
				if (error instanceof BackendFailure && error.answer !== undefined) return "";
				throw error;
			});
			if (input !== "") inputs.set(key, input);
		}
		if (input !== wanted) continue;
		const before = configValues(await readConfig(address, run, signal));
		if (before === undefined) return null;
		const changes = [...params.values()].flatMap(({ path, fallback }): ConfigChange[] => {
			const [was, is] = [before.get(path) ?? fallback, valueAt(path) ?? fallback];
			return was === is ? [] : [{ key: path, before: was, after: is }];
		});
		return { run: run.name, at: run.modified, changes: changes.sort((a, b) => a.key.localeCompare(b.key)) };
	}
	return null;
}
