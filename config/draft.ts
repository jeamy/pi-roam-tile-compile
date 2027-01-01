// The rules of the config draft: changes over the config they were begun from (`basis`). Each function answers a new
// draft or the same one; none asks the backend. Shared by the server, which stores what they answer, and the tests.
import { differences } from "../backend/config-changes.ts";
import type { ConfigChange, Edit, Origin } from "../contract.ts";
import type { Param } from "./catalog.ts";
import { SITUATIONS, type SituationId } from "./situations.ts";
import { type Refusal, readValue } from "./values.ts";
import { type Changed, configValues, withChanges } from "./yaml.ts";

/** The backend's config: its file, the file's hash as the backend makes it, and its text. */
export type Basis = { readonly source: string; readonly sha: string; readonly yaml: string };
export type StoredDraft = {
	readonly rev: number;
	readonly basis: Basis | null;
	readonly edits: Readonly<Record<string, Edit>>;
	readonly situations: readonly string[];
	/** The last save sent, kept until it is known how it went: by its hash the file is recognised as this table's. */
	readonly sent: { readonly sha: string; readonly edits: Readonly<Record<string, Edit>> } | null;
};
export const NO_DRAFT: StoredDraft = { rev: 0, basis: null, edits: {}, situations: [], sent: null };

/** What the draft is worked on with: the parameters and the config as the backend has them now. */
export type Ground = { readonly params: ReadonlyMap<string, Param>; readonly current: Basis };

export class DraftRefusal extends Error {
	readonly path: string;
	readonly why: Refusal | { readonly kind: "unknown" };
	constructor(path: string, why: Refusal | { readonly kind: "unknown" }) {
		super(`tile-compile: ${path}: ${why.kind}${"allowed" in why ? ` (${why.allowed})` : ""}`);
		this.path = path;
		this.why = why;
	}
}

const isUntouched = ({ edits }: StoredDraft) => Object.keys(edits).length === 0;

const valuesOf = memo((yaml: string) => configValues(yaml) ?? new Map<string, string>());

/** The last few answers of `read`, by its text: a config is looked at again and again. */
function memo<T>(read: (text: string) => T): (text: string) => T {
	let kept: { readonly text: string; readonly value: T }[] = [];
	return (text) => {
		const found = kept.find((one) => one.text === text);
		if (found !== undefined) return found.value;
		const value = read(text);
		kept = [{ text, value }, ...kept].slice(0, 4);
		return value;
	};
}

/** What someone saved since the draft was begun, none when that changes no value. */
export function foreignChanges(draft: StoredDraft, current: Basis): ConfigChange[] {
	if (isUntouched(draft) || draft.basis === null || draft.basis.sha === current.sha) return [];
	return differences(valuesOf(draft.basis.yaml), valuesOf(current.yaml));
}

/** The config the draft stands on: the one it was begun from while others changed values since, else the one now. */
export const basisOf = (draft: StoredDraft, current: Basis): Basis =>
	foreignChanges(draft, current).length > 0 ? draft.basis! : current;

/** The value `path` has without the draft's changes. */
export const savedValue = (basis: Basis, param: Param): string =>
	valuesOf(basis.yaml).get(param.path) ?? param.fallback;

type Edits = Record<string, Edit>;

function next(draft: StoredDraft, basis: Basis, edits: Edits, situations = draft.situations): StoredDraft {
	return { rev: draft.rev + 1, basis, edits, situations, sent: draft.sent };
}

/** `edits` with `path` set to what was typed, or without it where that is what the config says anyway. */
function put(edits: Edits, basis: Basis, param: Param, typed: string, from: Origin): void {
	const read = readValue(param, typed);
	if (!read.ok) throw new DraftRefusal(param.path, read.why);
	if (read.value.json === savedValue(basis, param)) delete edits[param.path];
	else edits[param.path] = { ...read.value, from };
}

/** `draft` with the values named changed, null taking a change back. All of them, or a `DraftRefusal`. */
export function edited(
	draft: StoredDraft,
	{ params, current }: Ground,
	changes: readonly { readonly path: string; readonly typed: string | null }[],
	from: Origin,
): StoredDraft {
	const basis = basisOf(draft, current);
	const edits: Edits = { ...draft.edits };
	for (const { path, typed } of changes) {
		if (typed === null) {
			delete edits[path]; // also one the backend no longer has
			continue;
		}
		const param = params.get(path);
		if (param === undefined) throw new DraftRefusal(path, { kind: "unknown" });
		put(edits, basis, param, typed, from);
	}
	return next(draft, basis, edits);
}

export const cleared = (draft: StoredDraft, current: Basis): StoredDraft => next(draft, current, {}, []);

export const SITUATION_IDS: readonly SituationId[] = SITUATIONS.map(({ id }) => id);

/** The values the chosen situations give each parameter: more than one where they contradict each other. */
export function situationValues(
	situations: readonly string[],
	params: ReadonlyMap<string, Param>,
): Map<string, { readonly json: string; readonly typed: string; readonly by: readonly SituationId[] }[]> {
	const values = new Map<string, { json: string; typed: string; by: SituationId[] }[]>();
	for (const { id, values: own } of SITUATIONS) {
		if (!situations.includes(id)) continue;
		for (const [path, typed] of Object.entries(own)) {
			const param = params.get(path);
			const read = param && readValue(param, typed);
			// Gone from the schema, or out of its bounds by now.
			if (read === undefined || !read.ok) continue;
			const at = values.get(path) ?? [];
			const same = at.find(({ json }) => json === read.value.json);
			if (same === undefined) at.push({ json: read.value.json, typed, by: [id] });
			else same.by.push(id);
			values.set(path, at);
		}
	}
	return values;
}

/**
 * `draft` with a situation chosen or not. Its values become changes where nothing speaks against them: a value two
 * situations disagree on, or one a person set, is left to people. Taken back, a situation takes its own values along.
 */
export function withSituation(draft: StoredDraft, { params, current }: Ground, id: string, on: boolean): StoredDraft {
	if (!SITUATIONS.some((situation) => situation.id === id) || draft.situations.includes(id) === on) return draft;
	const basis = basisOf(draft, current);
	const others = draft.situations.filter((one) => one !== id);
	const situations = on ? [...others, id] : others;
	const edits: Edits = {};
	for (const [path, edit] of Object.entries(draft.edits)) if (edit.from !== "situation") edits[path] = edit;
	for (const [path, values] of situationValues(situations, params)) {
		if (values.length === 1 && edits[path] === undefined) {
			put(edits, basis, params.get(path)!, values[0]!.typed, "situation");
		}
	}
	return next(draft, basis, edits, situations);
}

/** `draft` with every value `yaml` names as a change; `unknown`: its keys the backend has no parameter for. */
export function withValues(
	draft: StoredDraft,
	{ params, current }: Ground,
	yaml: string,
	from: Origin,
): { readonly draft: StoredDraft; readonly changed: number; readonly unknown: string[] } | undefined {
	const values = configValues(yaml);
	if (values === undefined) return undefined;
	const basis = basisOf(draft, current);
	const edits: Edits = { ...draft.edits };
	const unknown: string[] = [];
	let changed = 0;
	for (const [path, json] of values) {
		const param = params.get(path);
		const read = param && readValue(param, typedJson(json));
		if (read === undefined || !read.ok) {
			unknown.push(path);
			continue;
		}
		if ((edits[path]?.json ?? savedValue(basis, param!)) === read.value.json) continue;
		changed += 1;
		if (read.value.json === savedValue(basis, param!)) delete edits[path];
		else edits[path] = { ...read.value, from };
	}
	return { draft: next(draft, basis, edits), changed, unknown };
}

/**
 * `draft` with the config `yaml` taken as a whole, as changes: a value it names counts, and one only the config now (or
 * the draft) names goes back to its default, as the file it stands for didn't say it. An empty text is all defaults.
 * `unknown`: its keys the backend has no parameter for; undefined where the text is no config.
 */
export function withWhole(
	draft: StoredDraft,
	{ params, current }: Ground,
	yaml: string,
	from: Origin,
): { readonly draft: StoredDraft; readonly changed: number; readonly unknown: string[] } | undefined {
	const values = configValues(yaml);
	if (values === undefined) return undefined;
	const basis = basisOf(draft, current);
	const edits: Edits = { ...draft.edits };
	const unknown: string[] = [];
	let changed = 0;
	const named = new Set([...values.keys(), ...valuesOf(basis.yaml).keys(), ...Object.keys(draft.edits)]);
	for (const path of named) {
		const param = params.get(path);
		const wanted = values.get(path) ?? param?.fallback;
		const read = param && wanted !== undefined ? readValue(param, typedJson(wanted)) : undefined;
		if (read === undefined || !read.ok) {
			if (values.has(path)) unknown.push(path);
			continue;
		}
		if ((edits[path]?.json ?? savedValue(basis, param!)) === read.value.json) continue;
		changed += 1;
		if (read.value.json === savedValue(basis, param!)) delete edits[path];
		else edits[path] = { ...read.value, from };
	}
	return { draft: next(draft, basis, edits), changed, unknown };
}

function typedJson(json: string): string {
	const value: unknown = JSON.parse(json);
	return typeof value === "string" ? value : json;
}

/** `draft` begun again from the config now: own changes stay but at `theirs`, and where the config says the same by now. */
export function rebased(draft: StoredDraft, { params, current }: Ground, theirs: readonly string[]): StoredDraft {
	const edits: Edits = {};
	for (const [path, edit] of Object.entries(draft.edits)) {
		const param = params.get(path);
		if (theirs.includes(path) || (param !== undefined && savedValue(current, param) === edit.json)) continue;
		edits[path] = edit;
	}
	// Whatever became of a save from before: the text it sent is no longer what this draft goes on from.
	return { ...next(draft, current, edits), sent: null };
}

/** The config with the draft's changes, or where and why its text can't take them. */
export function draftText({ edits }: StoredDraft, basis: Basis): Changed {
	const changes = Object.entries(edits).map(([path, { json, source }]) => ({ path, json, source }));
	return withChanges(basis.yaml, changes);
}

/** What the draft changes, with the defaults where the file says nothing. */
export const draftChanges = (
	{ edits }: StoredDraft,
	basis: Basis,
	params: ReadonlyMap<string, Param>,
): ConfigChange[] =>
	Object.entries(edits)
		.map(([key, { json }]) => {
			const param = params.get(key);
			return { key, before: param === undefined ? null : savedValue(basis, param), after: json };
		})
		.sort((a, b) => a.key.localeCompare(b.key));

/** `draft` with a save of `edits` under way: `sha` is the hash of the text sent. */
export const sending = (draft: StoredDraft, sha: string, edits: StoredDraft["edits"]): StoredDraft => ({
	...draft,
	sent: { sha, edits },
});

/** `draft` once the save of the text `sha` was refused: found in the file later, that text is someone else's. */
export const refused = (draft: StoredDraft, sha: string): StoredDraft =>
	draft.sent?.sha === sha ? { ...draft, sent: null } : draft;

/**
 * `draft` with its last save taken in, once the file is the text that was sent: what changed since stays a change. The
 * same draft while it isn't.
 */
export function settled(draft: StoredDraft, current: Basis): StoredDraft {
	const { sent } = draft;
	if (sent === null || sent.sha !== current.sha) return draft;
	const edits: Edits = {};
	for (const [path, edit] of Object.entries(draft.edits)) {
		if (sent.edits[path]?.json !== edit.json) edits[path] = edit;
	}
	const situations = Object.keys(edits).length === 0 ? [] : draft.situations;
	return { rev: draft.rev + 1, basis: current, edits, situations, sent: null };
}
