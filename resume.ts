// Resuming a run, the one thing here that writes into a run's folder and starts a computation. First a plan: what the
// run's own config would become, from which phase on it is computed anew, and what speaks against it. A start makes the
// plan again and is sent only when that is the very one a person confirmed (`run-control-object.ts`).

import { checkConfig } from "./backend/config.ts";
import { differences } from "./backend/config-changes.ts";
import { BackendFailure, problemOf } from "./backend/failure.ts";
import { readConfig, readFiles, readJsonFile } from "./backend/http.ts";
import { fieldsAt, textOf } from "./backend/parse.ts";
import { checkResume, readActive, readEntries } from "./backend/resume.ts";
import { readStatus } from "./backend/socket.ts";
import { unseenOf } from "./busy-messages.ts";
import type { Param } from "./config/catalog.ts";
import {
	type Effect,
	ENTRIES,
	type Entry,
	effectOf,
	inputsOf,
	isEarlier,
	isEntry,
	latestEntry,
	replacedFrom,
	rerunFrom,
	type Values,
} from "./config/resume.ts";
import { configValues, withChanges } from "./config/yaml.ts";
import type { Draft, Monitor, Run, RunRef } from "./contract.ts";
import { sameRun } from "./contract.ts";
import { programChanges, programsAmong, programsOf } from "./programs.ts";
import type { Protocol } from "./protocol.ts";
import type { Obstacle, Option, Plan } from "./run-control.ts";
import { busyBy, busyOf, foldersOf } from "./send-once.ts";
import { createHash } from "./shell/runtime.ts";

/** What the table knows as a plan is made. */
export type Table = {
	readonly address: string;
	readonly monitor: Monitor | null;
	readonly protocol: Protocol | null;
	readonly runs: readonly Run[];
	/** The runs whose start or resume was sent and has no answer yet. */
	readonly onTheirWay: readonly string[];
	readonly draft: Draft;
	/** The values of the shared config by path, as JSON. */
	readonly saved: Readonly<Record<string, string>>;
	/** The program values an owner let be sent (`programs.ts`). */
	readonly confirmed: Readonly<Record<string, string>>;
	readonly params: ReadonlyMap<string, Param>;
};
/** `paths`: the changes chosen, null for all of the draft that count. `from`: the phase chosen, null for the latest that does. */
export type Wanted = {
	readonly run: RunRef;
	readonly paths: readonly string[] | null;
	readonly from: Entry | null;
	/** The run's config as a person wrote it, in the place of chosen changes. */
	readonly text?: string;
};
/** A plan with what would be sent: `yaml` null leaves the run's config as it is. */
export type Looked = { readonly plan: Plan; readonly yaml: string | null };

type Offered = { readonly json: string; readonly source: string; readonly isSaved: boolean };

const STATE = "artifacts/downstream_state.json";
const CHECKPOINT = "artifacts/forward_drizzle_checkpoint.json";

const obstacle = (code: Obstacle["code"], what = "", words = ""): Obstacle => ({ code, what, words });
const emptyPlan = ({ id, dir }: RunRef): Plan => ({
	...{ kind: "blocked", problem: "none", run: { id, dir }, token: "", from: null, latest: null, entries: [] },
	...{ options: [], leftover: [], rerun: [], kept: [], files: [], writesConfig: false },
	...{ programs: [], held: {}, others: [] },
	...{ obstacles: [], warnings: [], pathIssues: [], errors: [] },
});

/** Makes the plan of a resume. It reads, and has the backend check the config and do a dry run; it starts nothing. */
export async function planResume(table: Table, wanted: Wanted, signal: AbortSignal): Promise<Looked> {
	try {
		return await look(table, wanted, signal);
	} catch (error) {
		if (signal.aborted || !(error instanceof BackendFailure)) throw error;
		// What can't be read may speak against it.
		return { plan: { ...emptyPlan(wanted.run), kind: "failed", problem: problemOf(error) }, yaml: null };
	}
}

async function look(table: Table, wanted: Wanted, signal: AbortSignal): Promise<Looked> {
	const { address, monitor, protocol, draft, saved, params } = table;
	const run: RunRef = { id: wanted.run.id, dir: wanted.run.dir };
	const plan = emptyPlan(run);
	if (monitor === null || !sameRun(monitor.run, run)) {
		return { plan: { ...plan, obstacles: [obstacle("notShown")] }, yaml: null };
	}
	const [known, yaml, active, files, status] = await Promise.all([
		readEntries(address, signal),
		readConfig(address, run, signal),
		readActive(address, run, signal),
		readFiles(address, run, signal),
		readStatus(address, run, signal),
	]);
	const names = new Set(files.map(({ path }) => path));
	const [state, checkpoint] = await Promise.all(
		[STATE, CHECKPOINT].map(async (path) =>
			names.has(path) ? fieldsAt(await readJsonFile(address, run, path, signal)) : undefined,
		),
	);

	const obstacles: Obstacle[] = [];
	const goesOn = ["running", "pending"].includes(status.status) || active.some(({ own, alike }) => own || alike);
	if (goesOn || monitor.state !== "ended") {
		const busy = busyBy(status.activity);
		obstacles.push(obstacle("running", unseenOf(busy) ?? ""));
	}
	const others = [
		...active.filter(({ own, alike }) => !own && !alike).map(({ run, id }) => run || id),
		...table.runs.filter((one) => one.status === "running" && !sameRun(one, run)).map(({ id }) => id),
		...table.onTheirWay.filter((id) => id !== run.id),
	];

	// The run's own values, and the draft's changes against them.
	const own = configValues(yaml);
	if (own === undefined || own.size === 0) {
		return { plan: { ...plan, obstacles: [...obstacles, obstacle("noConfig")] }, yaml: null };
	}
	const runValue = (path: string) => own.get(path) ?? params.get(path)?.fallback;
	// What the run could take over: the draft's changes, and what the shared config says otherwise by now.
	const offered = new Map<string, Offered>();
	for (const [path, json] of Object.entries(saved)) {
		// A value as JSON is one in YAML too.
		if (params.has(path)) offered.set(path, { json, source: json, isSaved: true });
	}
	for (const [path, { json, source }] of Object.entries(draft.edits))
		offered.set(path, { json, source, isSaved: false });
	// A value chosen that no config states is the default, which someone may well choose.
	for (const path of wanted.paths ?? []) {
		const json = params.get(path)?.fallback;
		if (!offered.has(path) && json !== undefined) offered.set(path, { json, source: json, isSaved: true });
	}
	const wants = (path: string) =>
		wanted.paths === null ? offered.get(path)?.isSaved === false : wanted.paths.includes(path);
	// With a text of one's own, what it changes in the run's config is what is chosen.
	const written = wanted.text === undefined ? undefined : configValues(wanted.text);
	if (wanted.text !== undefined) {
		if (written === undefined || written.size === 0) {
			return { plan: { ...plan, obstacles: [...obstacles, obstacle("noText")] }, yaml: null };
		}
		offered.clear();
		for (const key of new Set([...own.keys(), ...written.keys()])) {
			const json = written.get(key) ?? params.get(key)?.fallback;
			// One the text no longer names and the backend has no default for is gone all the same.
			if (json !== runValue(key)) offered.set(key, { json: json ?? "null", source: "", isSaved: false });
		}
		wanted = { ...wanted, paths: [...offered.keys()] };
	}
	const effects = new Map<string, Effect>();
	const values: Values = (path) => {
		const before = runValue(path);
		const edit = offered.get(path);
		return { before, after: edit !== undefined && wants(path) ? edit.json : before };
	};
	const options = [...offered]
		.flatMap(([key, { json, isSaved }]): Option[] => {
			const before = runValue(key) ?? null;
			if (before === json) return []; // the run has it already
			// As if it were chosen: a switch counts by what it is switched to.
			const effect = effectOf(key, (path) =>
				path === key ? { before: before ?? undefined, after: json } : values(path),
			);
			effects.set(key, effect);
			const from = "from" in effect ? effect.from : null;
			const useless = "useless" in effect ? effect.useless : "";
			return [{ key, before, after: json, chosen: from !== null && wants(key), from, useless, isSaved }];
		})
		.sort((a, b) => a.key.localeCompare(b.key));
	const chosen = options.filter(({ chosen }) => chosen);
	const held = Object.fromEntries(
		(wanted.paths ?? []).flatMap((path) => {
			const json = runValue(path);
			return json !== undefined && options.every(({ key }) => key !== path) ? [[path, json]] : [];
		}),
	);

	// The results there are made with the config of the last resume that finished; the file may be a later one's.
	const made = state === undefined ? undefined : configValues(textOf(state.config_yaml, 2 * 1024 * 1024));
	const leftover = made === undefined ? [] : differences(made, own);
	const latest = latestEntry([
		...chosen.map(({ key }) => effects.get(key)!),
		...leftover.map(({ key, before, after }) =>
			effectOf(key, (path) =>
				path === key ? { before: before ?? undefined, after: after ?? undefined } : values(path),
			),
		),
	]);
	const from = wanted.from ?? latest ?? null;

	const last = textOf(state?.latest_resume_phase, 80);
	const against = (entry: Entry): Obstacle | null => {
		if (!known.includes(entry)) return obstacle("backend");
		if (latest !== undefined && isEarlier(latest, entry)) return obstacle("tooLate", latest);
		if (!isEarlier(entry, "ASTROMETRY") && isEntry(last) && isEarlier(last, entry))
			return obstacle("unfinished", last);
		if (isEarlier(entry, "ASTROMETRY") && checkpoint?.source_cache_retained !== true) return obstacle("cacheMissing");
		const missing = inputsOf(entry).find((any) => !any.some((file) => names.has(file)));
		if (missing !== undefined) return obstacle("inputMissing", missing[0]!);
		if (entry === "HYPERMETRIC_STRETCH" && values("hypermetric_stretch.enabled").after === "false") {
			return obstacle("stretchOff");
		}
		return null;
	};
	const entries = ENTRIES.map((phase) => ({ phase, obstacle: against(phase) }));
	const shown = {
		...plan,
		from,
		latest: latest ?? null,
		entries,
		options,
		held,
		leftover,
		others: [...new Set(others)].sort(),
	};
	if (from === null) {
		return { plan: { ...shown, kind: obstacles.length > 0 ? "blocked" : "choose", obstacles }, yaml: null };
	}
	const entered = entries.find(({ phase }) => phase === from)?.obstacle ?? null;
	if (entered !== null) obstacles.push(entered);

	// The text is sent whole: a part of it that does nothing on a resume would be taken for done.
	if (wanted.text !== undefined) {
		const useless = options.filter(({ useless }) => useless !== "").map(({ key }) => key);
		if (useless.length > 0) obstacles.push(obstacle("textUseless", useless.join(", ")));
	}
	const changes = wanted.text === undefined ? chosen.map(({ key }) => ({ path: key, ...offered.get(key)! })) : [];
	const changed = withChanges(yaml, changes);
	if (!changed.ok) obstacles.push(obstacle("unwritable", changed.path));
	const spliced = changed.ok && changes.length > 0 ? changed.text : null;
	const sent = wanted.text === undefined ? spliced : wanted.text === yaml ? null : wanted.text;

	const without = {
		stretchOff: values("hypermetric_stretch.enabled").after === "false",
		withoutBge: values("bge.method").after === '"none"',
	};
	const rerun = rerunFrom(from, without);
	// What runs already runs on; anything else needs an owner's word.
	const programs = programChanges(programsOf(sent ?? yaml), programsAmong(table.saved), table.confirmed, [
		programsOf(yaml),
	]);
	for (const { key, value, confirmed } of programs) {
		if (!confirmed) obstacles.push(obstacle("program", `${key}: ${value}`));
	}
	const outputs = ["hypermetric_stretch.output_rgb", "annotation.output"].flatMap((path) => {
		const json = values(path).after;
		const name: unknown = json === undefined ? "" : JSON.parse(json);
		return typeof name === "string" && name !== "" ? [{ path, name }] : [];
	});
	// The runner writes there all the same: nothing here can tell what that replaces.
	for (const { path, name } of outputs) {
		if (isOutside(name)) obstacles.push(obstacle("outputPath", `${path}: ${name}`));
	}
	const named = outputs.map(({ name }) => name);
	const replaced = new Set(replacedFrom(from, [...names], named, without));
	const described: Plan = {
		...shown,
		rerun: rerun.map((phase) => {
			const step = protocol?.steps.findLast(
				(one) => one.kind === "phase" && one.phase === phase && one.status === "ok",
			);
			return { phase, seconds: step?.seconds ?? null, at: step?.end ?? "" };
		}),
		kept: monitor.phases
			.filter(({ name, status }) => !rerun.includes(name) && ["ok", "completed", "done"].includes(status))
			.map(({ name }) => name),
		files: files.filter(({ path }) => replaced.has(path)).map(({ path, size }) => ({ path, size })),
		writesConfig: sent !== null,
		programs,
	};
	if (obstacles.length > 0) return { plan: { ...described, obstacles }, yaml: sent };

	// Only what nothing speaks against so far is asked of the backend.
	const { ok, ...found } = await checkConfig(address, sent ?? yaml, signal);
	if (!ok) return { plan: { ...described, ...found, obstacles: [obstacle("invalid")] }, yaml: sent };
	const refusal = await refusalOf(() => checkResume(address, run, from, sent, signal));
	if (refusal !== undefined) return { plan: { ...described, ...found, obstacles: [refusal] }, yaml: sent };
	const all = JSON.stringify([address, run, from, hash(yaml), sent === null ? "" : hash(sent), described.others]);
	return { plan: { ...described, ...found, kind: "ready", token: hash(all) }, yaml: sent };
}

/** Whether a file's name in the config may lead out of the run's `outputs/`: absolute, or with `..`. */
const isOutside = (name: string): boolean => /^([\\/]|[A-Za-z]:)/.test(name) || name.split(/[\\/]/).includes("..");

const hash = (text: string) => createHash("sha256").update(text).digest("base64url");

/** Why a dry run was refused, undefined when it wasn't; rejects when the backend is away. */
async function refusalOf(check: () => Promise<void>): Promise<Obstacle | undefined> {
	try {
		await check();
		return undefined;
	} catch (error) {
		if (!(error instanceof BackendFailure)) throw error;
		if (error.problem === "otherFolder") return obstacle("otherFolder");
		if (error.answer === undefined) throw error;
		const { code, reason, words } = error.answer;
		const busy = busyOf(error);
		if (busy === "twoFolders") return obstacle("twoFolders", foldersOf(error), words);
		if (busy !== undefined) return obstacle("running", busy === "active" ? "" : busy, words);
		if (code === "RUN_ID_ALIAS_CONFLICT") return obstacle("otherFolder", "", words);
		if (reason === "run_scope_unsupported") return obstacle("scope", "", words);
		if (reason === "normalized_source_cache_missing") return obstacle("cacheMissing", "", words);
		if (reason === "config_scope_mismatch") {
			const unfinished = /DOWNSTREAM_STATE_INCOMPLETE.*resume from ([A-Z_]+) or earlier/s.exec(words)?.[1];
			if (unfinished !== undefined) return obstacle("unfinished", unfinished, words);
			return obstacle("mismatch", /outside scope: (.+)$/s.exec(words)?.[1] ?? "", words);
		}
		return obstacle("refused", "", words || code);
	}
}
