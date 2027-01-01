// The backend's config over HTTP: its parameters, the file as it is now, presets, the help texts, and the two calls that
// carry a draft there: a check, and a save that names the text it was made from.
//
// Not used on purpose: `/api/config/patch`, which saves without looking whether someone else saved meanwhile, and
// `/api/config/revisions/<id>/restore`, which does so too. An older version is read and taken into the draft instead.

import { type Param, paramsOf } from "../config/catalog.ts";
import type { Basis } from "../config/draft.ts";
import type { HelpText } from "../contract.ts";
import { createHash } from "../shell/runtime.ts";
import { BackendFailure } from "./failure.ts";
import { json, type Limits, MIB } from "./http.ts";
import { fieldsAt, isFields, listOf, textOf } from "./parse.ts";

const SCHEMA: Limits = { ms: 20_000, bytes: 4 * MIB };
const CONFIG: Limits = { ms: 20_000, bytes: 2 * MIB };
const HELP: Limits = { ms: 20_000, bytes: 4 * MIB };
const CHECK: Limits = { ms: 60_000, bytes: 2 * MIB };

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

/** A text's hash as the backend writes it. */
export const hashOf = (text: string): string => `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;

/** The parameters, each with the default the runner has: the schema's own may lag behind it. */
export async function readParams(address: string, signal: AbortSignal): Promise<Param[]> {
	const params = paramsOf(await json(address, "/api/config/schema", SCHEMA, signal));
	if (params.length === 0) throw bad("the config's schema");
	const defaults = fieldsAt(await json(address, "/api/config/defaults", SCHEMA, signal), "config");
	return params.map((param) => {
		const keys = param.path.split(".");
		const at = fieldsAt(defaults, ...keys.slice(0, -1));
		const key = keys.at(-1)!;
		return Object.hasOwn(at, key) ? { ...param, fallback: JSON.stringify(at[key]) } : param;
	});
}

/** The config as it is saved now; with `path`, a preset the backend listed. */
export async function readCurrent(address: string, signal: AbortSignal, path?: string): Promise<Basis> {
	const query = path === undefined ? "" : `?${new URLSearchParams({ path })}`;
	const answer = await json(address, `/api/config/current${query}`, CONFIG, signal);
	if (!isFields(answer) || typeof answer.config !== "string") throw bad("the config");
	const sha = textOf(answer.source_sha256, 100);
	// The hash a save is checked with is the file's. One that isn't this text's would make every save fail or, worse, not.
	if (sha !== hashOf(answer.config)) throw bad("the config's hash");
	return { source: textOf(answer.source, 4096), sha, yaml: answer.config };
}

/** A version of a config file the backend keeps, the newest first. */
export type KeptVersion = { readonly id: string; readonly path: string; readonly source: string; readonly at: string };

export async function readVersions(address: string, signal: AbortSignal): Promise<KeptVersion[]> {
	const answer = await json(address, "/api/config/revisions", CHECK, signal);
	if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the versions");
	return answer.items.flatMap((item) => {
		const { revision_id, path, source, created_at, has_snapshot } = fieldsAt(item);
		const id = textOf(revision_id, 100);
		if (id === "" || has_snapshot === false) return [];
		return [{ id, path: textOf(path, 4096), source: textOf(source, 60), at: textOf(created_at, 40) }];
	});
}

/** The text of one version. A backend from before that answered it refuses. */
export async function readVersion(address: string, id: string, signal: AbortSignal): Promise<string> {
	const answer = await json(address, `/api/config/revisions/${encodeURIComponent(id)}`, CONFIG, signal);
	if (!isFields(answer) || typeof answer.config !== "string") throw bad("the version");
	return answer.config;
}

export type Preset = { readonly name: string; readonly path: string };

export async function readPresets(address: string, signal: AbortSignal): Promise<Preset[]> {
	return (await readPresetFolder(address, signal)).presets;
}

/** The presets with the folder they lie in, `""` when the backend doesn't tell it. */
export async function readPresetFolder(
	address: string,
	signal: AbortSignal,
): Promise<{ readonly dir: string; readonly presets: Preset[] }> {
	const answer = await json(address, "/api/config/presets", CONFIG, signal);
	if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the presets");
	const presets = answer.items.flatMap((item) => {
		const { path, name, is_dir } = fieldsAt(item);
		return is_dir === true || textOf(path, 4096) === ""
			? []
			: [{ path: textOf(path, 4096), name: textOf(name, 300) }];
	});
	return { dir: textOf(answer.dir, 4096), presets };
}

/** Writes a preset file. `expected`: the hash of the one it replaces; without, the file is taken to be new. */
export async function writePreset(
	address: string,
	path: string,
	yaml: string,
	expected: string | undefined,
	signal: AbortSignal,
): Promise<void> {
	const guard = expected === undefined ? {} : { expected_source_sha256: expected };
	const answer = await json(address, "/api/config/save", CHECK, signal, { path, yaml, ...guard });
	if (!isFields(answer) || answer.saved !== true) throw bad("the template");
}

/** The help texts of tile_compile's own web page, by parameter. They stay where they are kept: none is copied here. */
export async function readHelp(
	address: string,
	language: "de" | "en",
	signal: AbortSignal,
): Promise<Record<string, HelpText>> {
	const answer = await json(address, `/ui/i18n/${language}.json`, HELP, signal);
	if (!isFields(answer)) throw bad("the help texts");
	const help = new Map<string, { label: string; short: string; detail: string }>();
	const parts = { label: "label", short_help: "short", explain: "detail" } as const;
	for (const [key, text] of Object.entries(answer)) {
		const [, path, part] = /^param\.(.+)\.(label|short_help|explain)$/.exec(key) ?? [];
		if (path === undefined || part === undefined || path === "__proto__") continue;
		const entry = help.get(path) ?? { label: "", short: "", detail: "" };
		entry[parts[part as keyof typeof parts]] = textOf(text, 12_000);
		help.set(path, entry);
	}
	return Object.fromEntries(help);
}

export type Check = {
	readonly ok: boolean;
	readonly errors: string[];
	readonly warnings: string[];
	readonly pathIssues: string[];
};

/** Has the backend check `yaml` as the runner reads it. It saves nothing. */
export async function checkConfig(address: string, yaml: string, signal: AbortSignal): Promise<Check> {
	const answer = await json(address, "/api/config/validate", CHECK, signal, { yaml });
	if (!isFields(answer) || typeof answer.ok !== "boolean") throw bad("the check");
	return {
		ok: answer.ok,
		errors: words(answer.errors),
		warnings: words(answer.warnings),
		pathIssues: listOf(answer.path_issues).map((item) => {
			const { key, configured, message } = fieldsAt(item);
			return [textOf(key, 200), textOf(configured, 600), textOf(message, 600)].filter(Boolean).join(": ");
		}),
	};
}

/**
 * Saves `yaml` as the backend's config if that is still the text with the hash `expected`; answers the hash it has then.
 * A refusal has the code `CONFIG_SOURCE_CHANGED` when it isn't.
 */
export async function writeConfig(
	address: string,
	yaml: string,
	expected: string,
	signal: AbortSignal,
): Promise<string> {
	const answer = await json(address, "/api/config/save", CHECK, signal, { yaml, expected_source_sha256: expected });
	if (!isFields(answer) || answer.saved !== true) throw bad("the save");
	return textOf(answer.source_sha256, 100);
}

const words = (list: unknown): string[] =>
	listOf(list)
		.map((item) => textOf(item, 2000) || textOf(fieldsAt(item).message, 2000))
		.filter(Boolean)
		.slice(0, 200);
