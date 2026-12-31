// The programs the backend's machine runs for a config, and who says which. The runner hands `astap_bin` to the shell, and
// looks for `astap_cli` or `astap` in `astap_data_dir`: whoever writes either decides what runs there. An owner of the Pi
// alone does. Every way of sending a config asks `programChanges` about the text it is about to send, so it doesn't matter
// how a value got into it.
import { bool, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { parseDocument } from "yaml";
import { fieldsAt } from "./backend/parse.ts";

/** The config's keys that name a program or where it is looked for (`astap_paths.cpp`, `runner_downstream.cpp`). */
export const PROGRAM_KEYS = ["astrometry.astap_bin", "astrometry.astap_data_dir"] as const;
export type ProgramKey = (typeof PROGRAM_KEYS)[number];
export const isProgramKey = (path: string): path is ProgramKey => PROGRAM_KEYS.some((key) => key === path);

/** What each key says; `""` for the backend's own choice. */
export type Programs = Readonly<Record<ProgramKey, string>>;

const word = (value: unknown): string =>
	value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(value);
const programs = (of: (key: ProgramKey) => unknown): Programs =>
	Object.fromEntries(PROGRAM_KEYS.map((key) => [key, word(of(key))])) as Programs;

/** The programs of a config's text, read where the runner reads them. Ask of a text that is one. */
export function programsOf(yaml: string): Programs {
	let config: unknown;
	try {
		config = parseDocument(yaml, { logLevel: "error" }).toJS({ maxAliasCount: 100 });
	} catch {
		config = undefined;
	}
	return programs((key) => key.split(".").reduce<unknown>((at, part) => fieldsAt(at)[part], config));
}
/** As `programsOf`, of values by path as JSON (`Config.values`). */
export const programsAmong = (values: Readonly<Record<string, string>>): Programs =>
	programs((key) => (values[key] === undefined ? "" : (JSON.parse(values[key]) as unknown)));

export const ProgramChange = obj({
	key: str(),
	value: str(),
	/** False while it needs an owner's word: it isn't sent until then. */
	confirmed: bool(),
});
export type ProgramChange = Static<typeof ProgramChange>;

/**
 * The programs `next` names otherwise than the `saved` config, to be shown before it is sent. One is let through when an
 * owner `confirmed` that very value, or when it runs already: it stands in one of `kept`.
 */
export function programChanges(
	next: Programs,
	saved: Programs,
	confirmed: Readonly<Record<string, string>>,
	kept: readonly Programs[] = [],
): ProgramChange[] {
	return PROGRAM_KEYS.filter((key) => next[key] !== saved[key]).map((key) => ({
		key,
		value: next[key],
		confirmed: confirmed[key] === next[key] || kept.some((one) => one[key] === next[key]),
	}));
}
