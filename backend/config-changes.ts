// Where two runs' configs differ, value by value.

import { configValues } from "../config/yaml.ts";
import type { ConfigChange } from "../contract.ts";

/** The values two configs (YAML) differ in, by key; undefined when one of them is no config. */
export function configChanges(before: string, after: string): ConfigChange[] | undefined {
	const old = configValues(before);
	const now = configValues(after);
	// A file without a single value is none a run was made with.
	return !old?.size || !now?.size ? undefined : differences(old, now);
}

export function differences(old: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): ConfigChange[] {
	return [...new Set([...old.keys(), ...now.keys()])]
		.sort()
		.filter((key) => old.get(key) !== now.get(key))
		.map((key) => ({ key, before: old.get(key) ?? null, after: now.get(key) ?? null }));
}
