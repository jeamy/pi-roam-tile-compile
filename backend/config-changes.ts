// Where two runs' configs differ, value by value.

import { parse } from "yaml";
import type { ConfigChange } from "../contract.ts";
import { isFields } from "./parse.ts";

/** The values two configs (YAML) differ in, by key; undefined when one of them is no config. */
export function configChanges(before: string, after: string): ConfigChange[] | undefined {
	const old = valuesOf(before);
	const now = valuesOf(after);
	if (old === undefined || now === undefined) return undefined;
	return [...new Set([...old.keys(), ...now.keys()])]
		.sort()
		.filter((key) => old.get(key) !== now.get(key))
		.map((key) => ({ key, before: old.get(key) ?? null, after: now.get(key) ?? null }));
}

/** Each value of a config as JSON, by its path (`bge.fit.method`). A list is one value. */
function valuesOf(yaml: string): Map<string, string> | undefined {
	let config: unknown;
	try {
		config = parse(yaml, { maxAliasCount: 100, logLevel: "error" });
	} catch {
		return undefined;
	}
	if (!isFields(config)) return undefined;
	const values = new Map<string, string>();
	const walk = (value: unknown, path: string) => {
		if (isFields(value) && Object.keys(value).length > 0) {
			for (const [key, inner] of Object.entries(value)) walk(inner, path === "" ? key : `${path}.${key}`);
		} else values.set(path, JSON.stringify(value) ?? "null");
	};
	walk(config, "");
	return values;
}
