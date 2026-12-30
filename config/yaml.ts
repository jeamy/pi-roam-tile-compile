// A config's text: its values by parameter, and changes to it that touch nothing but the values changed. The text is
// spliced where a value stands, never written anew, so comments, order and every other line stay as they are.
import { isAlias, isCollection, isMap, isScalar, LineCounter, type Pair, parseDocument, type YAMLMap } from "yaml";
import { isFields } from "../backend/parse.ts";

/** The values of `text` by path as JSON, a list as one value; none of an empty file, undefined when it is no config. */
export function configValues(text: string): Map<string, string> | undefined {
	const document = parseDocument(text, { logLevel: "error" });
	if (document.errors.length > 0) return undefined;
	let config: unknown;
	try {
		config = document.toJS({ maxAliasCount: 100 });
	} catch {
		return undefined;
	}
	if (config === null || config === undefined) return new Map();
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
 * Why a text can't take a change: it is no YAML (`syntax`), the value is an alias or carries an anchor or tag (`alias`),
 * a group stands where a value belongs or the other way round (`group`), or only by touching something else (`layout`).
 */
export type Blocked = { readonly path: string; readonly why: "syntax" | "alias" | "group" | "layout" };
export type Changed = { readonly ok: true; readonly text: string } | ({ readonly ok: false } & Blocked);

/** Keys to add below one place, a value as its source. */
type Tree = Map<string, Tree | string>;
/** `text` in the place of what stands from `from` to `to`; of two at one place the deeper one comes first in the text. */
type Piece = { readonly from: number; readonly to: number; readonly text: string; readonly depth: number };

/**
 * `text` with `changes` made: read once, then spliced from its end to its start. What comes out is read again: it holds
 * exactly the changes, or it isn't answered.
 */
export function withChanges(text: string, changes: readonly Splice[]): Changed {
	const no = (why: Blocked["why"], path = ""): Changed => ({ ok: false, path, why });
	if (changes.length === 0) return { ok: true, text };
	const before = configValues(text);
	const lines = new LineCounter();
	const document = parseDocument(text, { lineCounter: lines, logLevel: "error" });
	if (before === undefined || document.errors.length > 0) return no("syntax");
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const pieces: Piece[] = [];
	const additions = new Map<unknown, { readonly tree: Tree; readonly put: (tree: Tree) => Piece }>();
	const add = (place: unknown, keys: readonly string[], source: string, put: (tree: Tree) => Piece): boolean => {
		const at = additions.get(place) ?? { tree: new Map(), put };
		additions.set(place, at);
		return grow(at.tree, keys, source);
	};

	for (const { path, source } of changes) {
		const keys = path.split(".");
		let node: unknown = document.contents;
		if (node === null || isEmpty(node)) {
			const put = (tree: Tree): Piece => {
				const start = text === "" || text.endsWith("\n") ? "" : eol;
				return { from: text.length, to: text.length, text: `${start}${block(tree, "", eol)}`, depth: 0 };
			};
			if (!add(document, keys, source, put)) return no("group", path);
			continue;
		}
		for (let depth = 0; ; depth += 1) {
			if (isAlias(node)) return no("alias", path);
			if (!isMap(node)) return no("group", path);
			const map: YAMLMap = node;
			const rest = keys.slice(depth + 1);
			const pair = pairOf(map, keys[depth]!);
			if (pair === undefined) {
				if (!add(map, keys.slice(depth), source, (tree) => intoMap(text, map, tree, depth, lines, eol))) {
					return no("group", path);
				}
				break;
			}
			if (rest.length === 0) {
				const piece = replacement(text, pair, source, depth);
				if (typeof piece === "string") return no(piece, path);
				pieces.push(piece);
				break;
			}
			if (pair.value === null || isEmpty(pair.value)) {
				// A key without a value (`bge:`) is a group without keys.
				const put = (tree: Tree) => underKey(text, pair, tree, depth, lines, eol);
				if (map.flow === true || !add(pair, rest, source, put)) return no("layout", path);
				break;
			}
			node = pair.value;
		}
	}
	for (const { tree, put } of additions.values()) pieces.push(put(tree));

	pieces.sort((a, b) => b.from - a.from || a.depth - b.depth);
	let changed = text;
	for (const piece of pieces) changed = `${changed.slice(0, piece.from)}${piece.text}${changed.slice(piece.to)}`;
	const wrong = differing(before, changes, configValues(changed));
	return wrong === undefined ? { ok: true, text: changed } : no("layout", wrong);
}

/** The first path at which `after` isn't `before` with `changes`, undefined when it is. */
function differing(
	before: ReadonlyMap<string, string>,
	changes: readonly Splice[],
	after: ReadonlyMap<string, string> | undefined,
): string | undefined {
	const paths = changes.map(({ path }) => path);
	if (after === undefined) return paths[0] ?? "";
	const wanted = new Map(before);
	for (const { path, json } of changes) wanted.set(path, json);
	const groups = new Set(paths.flatMap((path) => path.split(".").map((_, at, keys) => keys.slice(0, at).join("."))));
	for (const [path, json] of wanted) {
		// A group without keys became one with the key added.
		const filled = (json === "null" || json === "{}") && groups.has(path);
		if (after.get(path) !== json && !filled) return path;
	}
	return [...after.keys()].find((path) => !wanted.has(path));
}

/** Puts `source` below `keys` in `tree`; false when a value stands in the way. */
function grow(tree: Tree, keys: readonly string[], source: string): boolean {
	let at = tree;
	for (const key of keys.slice(0, -1)) {
		const below = at.get(key) ?? new Map();
		if (typeof below === "string") return false;
		at.set(key, below);
		at = below;
	}
	if (at.has(keys.at(-1)!)) return false;
	at.set(keys.at(-1)!, source);
	return true;
}

const pairOf = (map: YAMLMap, key: string): Pair | undefined =>
	map.items.find((pair) => isScalar(pair.key) && String(pair.key.value) === key);

const rangeOf = (node: unknown) => (node as { range?: readonly [number, number, number] } | null)?.range;

/** Whether nothing is written where `node` stands: `key:` alone, not `key: ""` or `key: null`. */
function isEmpty(node: unknown): boolean {
	const range = rangeOf(node);
	return isScalar(node) && node.value === null && (range === undefined || range[0] === range[1]);
}

/** The value of `pair` written as `source`, or why it can't be. */
function replacement(text: string, pair: Pair, source: string, depth: number): Piece | Blocked["why"] {
	const key = rangeOf(pair.key)!;
	const { value } = pair;
	if (isAlias(value) || (value as { anchor?: string } | null)?.anchor || (value as { tag?: string } | null)?.tag) {
		return "alias";
	}
	if (isMap(value) && value.items.length > 0) return "group";
	const colon = text.indexOf(":", key[1]);
	const range = rangeOf(value);
	if (colon === -1) return "layout";
	if (range === undefined || value === null || isEmpty(value)) {
		return { from: colon + 1, to: colon + 1, text: ` ${source}`, depth };
	}
	const between = text.slice(colon + 1, range[0]);
	if (between.includes("#")) return "layout";
	// A list or text on lines of its own moves up behind its key.
	const from = between.includes("\n") ? colon + 1 : range[0];
	const to = range[0] + text.slice(range[0], range[1]).trimEnd().length;
	// `{"a":1}`: without quotes a value needs the space.
	return { from, to, text: from === colon + 1 ? ` ${source}` : source, depth };
}

/** `tree` at the end of `map`. */
function intoMap(text: string, map: YAMLMap, tree: Tree, depth: number, lines: LineCounter, eol: string): Piece {
	const last = map.items.at(-1);
	if (last === undefined) {
		// `{}`: only braces can hold no keys.
		const open = rangeOf(map)![0] + 1;
		const gap = text[open] === " " ? "" : " ";
		return { from: open, to: open, text: ` ${inline(tree)}${gap}`, depth };
	}
	const end = Math.max(rangeOf(last.key)![1], contentEnd(last.value));
	if (map.flow === true) return { from: end, to: end, text: `, ${inline(tree)}`, depth };
	const at = lineEnd(text, end);
	const indent = indentAt(lines, rangeOf(last.key)![0]);
	return { from: at, to: at, text: `${eol}${block(tree, indent, eol).trimEnd()}`, depth };
}

/** `tree` below the key of `pair`, which has no value yet. */
function underKey(text: string, pair: Pair, tree: Tree, depth: number, lines: LineCounter, eol: string): Piece {
	const key = rangeOf(pair.key)!;
	const at = lineEnd(text, key[1]);
	const indent = `${indentAt(lines, key[0])}  `;
	return { from: at, to: at, text: `${eol}${block(tree, indent, eol).trimEnd()}`, depth };
}

/** Where the last thing written in `node` ends: a group's own range runs on over the comments after it. */
function contentEnd(node: unknown): number {
	if (isCollection(node) && node.flow !== true && node.items.length > 0) {
		const last = node.items.at(-1);
		return isMap(node)
			? Math.max(rangeOf((last as Pair).key)?.[1] ?? 0, contentEnd((last as Pair).value))
			: contentEnd(last);
	}
	return rangeOf(node)?.[1] ?? 0;
}

const block = (tree: Tree, indent: string, eol: string): string =>
	[...tree]
		.map(([key, value]) =>
			typeof value === "string"
				? `${indent}${key}: ${value}${eol}`
				: `${indent}${key}:${eol}${block(value, `${indent}  `, eol)}`,
		)
		.join("");

const inline = (tree: Tree): string =>
	[...tree].map(([key, value]) => `${key}: ${typeof value === "string" ? value : `{ ${inline(value)} }`}`).join(", ");

const indentAt = (lines: LineCounter, at: number) => " ".repeat(Math.max(0, lines.linePos(at).col - 1));

/** The end of the line `at` lies in, before its line break. */
function lineEnd(text: string, at: number): number {
	// A block text's range ends behind its last line break.
	const from = at > 0 && text[at - 1] === "\n" ? at - 1 : at;
	const next = text.indexOf("\n", from);
	const end = next === -1 ? text.length : next;
	return text[end - 1] === "\r" ? end - 1 : end;
}
