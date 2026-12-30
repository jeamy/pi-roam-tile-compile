// A config's text: its values by parameter, and changes to it that touch nothing but the values changed. The text is
// spliced where a value stands, never written anew, so comments, order and every other line stay as they are.
import { isMap, isScalar, LineCounter, type Pair, parseDocument, type YAMLMap } from "yaml";
import { isFields } from "../backend/parse.ts";

/** The values of `text` by path as JSON, a list as one value; undefined when it is no config. */
export function configValues(text: string): Map<string, string> | undefined {
	const document = parseDocument(text, { logLevel: "error" });
	if (document.errors.length > 0) return undefined;
	let config: unknown;
	try {
		config = document.toJS({ maxAliasCount: 100 });
	} catch {
		return undefined;
	}
	if (!isFields(config)) return undefined;
	const values = new Map<string, string>();
	const walk = (value: unknown, path: string) => {
		if (isFields(value) && Object.keys(value).length > 0) {
			for (const [key, inner] of Object.entries(value)) walk(inner, path === "" ? key : `${path}.${key}`);
		} else if (path !== "") values.set(path, JSON.stringify(value) ?? "null");
	};
	walk(config, "");
	return values;
}

/** A change of one value. `source`: how it is written in the file. */
export type Splice = { readonly path: string; readonly json: string; readonly source: string };

/**
 * `text` with `changes` made; undefined when they can't be made without touching anything else (an alias, a map where a
 * value belongs). What comes out is read again: it holds exactly the changes, or it isn't answered.
 */
export function withChanges(text: string, changes: readonly Splice[]): string | undefined {
	const before = configValues(text);
	if (before === undefined) return undefined;
	let changed = text;
	for (const change of changes) {
		const next = splice(changed, change);
		if (next === undefined) return undefined;
		changed = next;
	}
	const after = configValues(changed);
	if (after === undefined) return undefined;
	const wanted = new Map(before);
	for (const { path, json } of changes) wanted.set(path, json);
	const paths = changes.map(({ path }) => path);
	for (const [path, json] of wanted) {
		if (after.get(path) === json) continue;
		// A map without keys became one with the key added.
		if ((json === "null" || json === "{}") && paths.some((changedPath) => changedPath.startsWith(`${path}.`)))
			continue;
		return undefined;
	}
	return [...after.keys()].every((path) => wanted.has(path)) ? changed : undefined;
}

function splice(text: string, { path, source }: Splice): string | undefined {
	const lines = new LineCounter();
	const document = parseDocument(text, { lineCounter: lines, keepSourceTokens: true, logLevel: "error" });
	if (document.errors.length > 0) return undefined;
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const keys = path.split(".");
	let map = document.contents as unknown;
	if (map === null || (isScalar(map) && map.value === null)) {
		return `${text}${text === "" || text.endsWith("\n") ? "" : eol}${nested(keys, source, "", eol)}`;
	}
	for (let depth = 0; depth < keys.length; depth += 1) {
		if (!isMap(map)) return undefined;
		const pair = pairOf(map, keys[depth]!);
		if (pair === undefined) return added(text, map, keys.slice(depth), source, lines, eol);
		const last = depth === keys.length - 1;
		if (last) return replaced(text, pair, source);
		if (isMap(pair.value)) {
			map = pair.value;
			continue;
		}
		// A key without a value (`bge:`) is a map without keys.
		if (pair.value !== null && !(isScalar(pair.value) && pair.value.value === null && pair.value.source === "")) {
			return undefined;
		}
		const key = rangeOf(pair.key)!;
		const indent = indentAt(lines, key[0]);
		const end = lineEnd(text, key[1]);
		return `${text.slice(0, end)}${eol}${nested(keys.slice(depth + 1), source, `${indent}  `, eol).trimEnd()}${text.slice(end)}`;
	}
	return undefined;
}

const pairOf = (map: YAMLMap, key: string): Pair | undefined =>
	map.items.find((pair) => isScalar(pair.key) && String(pair.key.value) === key);

const rangeOf = (node: unknown) => (node as { range?: readonly [number, number, number] } | null)?.range;

/** The value of `pair` written as `source`. */
function replaced(text: string, pair: Pair, source: string): string | undefined {
	const key = rangeOf(pair.key);
	const value = rangeOf(pair.value);
	if (key === undefined) return undefined;
	const colon = text.indexOf(":", key[1]);
	if (value === undefined || value[0] === value[1]) {
		return `${text.slice(0, colon + 1)} ${source}${text.slice(colon + 1)}`;
	}
	// A list or text on lines of its own moves up behind its key.
	const between = text.slice(colon + 1, value[0]);
	if (between.includes("#") || between.includes("&") || between.includes("!")) return undefined;
	const from = between.includes("\n") ? colon + 1 : value[0];
	const old = text.slice(value[0], value[1]);
	const rest = /\s*$/.exec(old)?.[0] ?? "";
	return `${text.slice(0, from)}${between.includes("\n") ? " " : ""}${source}${rest}${text.slice(value[1])}`;
}

/** `text` with `keys` added at the end of `map`. */
function added(
	text: string,
	map: YAMLMap,
	keys: readonly string[],
	source: string,
	lines: LineCounter,
	eol: string,
): string | undefined {
	const range = rangeOf(map);
	const last = map.items.at(-1);
	if (range === undefined) return undefined;
	if (map.flow === true) {
		const close = text.lastIndexOf("}", range[1]);
		const inner = keys.reduceRight(
			(value, key, at) => (at === 0 ? `${key}: ${value}` : `{ ${key}: ${value} }`),
			source,
		);
		const before = text.slice(0, close).trimEnd();
		return `${before}${last === undefined ? " " : ", "}${inner} ${text.slice(close)}`;
	}
	if (last === undefined) return undefined;
	const indent = indentAt(lines, rangeOf(last.key)![0]);
	const end = lineEnd(text, Math.max(rangeOf(last.key)![1], contentEnd(last.value)));
	return `${text.slice(0, end)}${eol}${nested(keys, source, indent, eol).trimEnd()}${text.slice(end)}`;
}

/** Where the last thing written in `node` ends: a map's own range runs on over the comments after it. */
function contentEnd(node: unknown): number {
	if (isMap(node) && node.flow !== true) {
		const last = node.items.at(-1);
		return last === undefined ? 0 : Math.max(rangeOf(last.key)?.[1] ?? 0, contentEnd(last.value));
	}
	const items = (node as { items?: readonly unknown[]; flow?: boolean } | null)?.items;
	if (items !== undefined && (node as { flow?: boolean }).flow !== true) return contentEnd(items.at(-1));
	return rangeOf(node)?.[1] ?? 0;
}

function nested(keys: readonly string[], source: string, indent: string, eol: string): string {
	return keys
		.map(
			(key, depth) => `${indent}${"  ".repeat(depth)}${key}:${depth === keys.length - 1 ? ` ${source}` : ""}${eol}`,
		)
		.join("");
}

const indentAt = (lines: LineCounter, at: number) => " ".repeat(Math.max(0, lines.linePos(at).col - 1));

/** The end of the line `at` lies in, before its line break. */
function lineEnd(text: string, at: number): number {
	// A block text's range ends behind its last line break.
	const from = at > 0 && text[at - 1] === "\n" ? at - 1 : at;
	const next = text.indexOf("\n", from);
	const end = next === -1 ? text.length : next;
	return text[end - 1] === "\r" ? end - 1 : end;
}
