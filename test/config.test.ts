// The config without a backend: parameters from a made-up schema, values as people type them, and changes to a config's
// text that leave every other line as it is.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Param, paramsOf } from "../config/catalog.ts";
import { exposureTolerance, fitsWithin, uncheckedBy } from "../config/match.ts";
import { readValue } from "../config/values.ts";
import { configValues, type Splice, withChanges } from "../config/yaml.ts";

const SCHEMA = {
	properties: {
		alpha: {
			properties: {
				count: { type: "integer", minimum: 3, default: 10, description: "An invented count." },
				share: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 1, default: 0.5 },
				mode: { type: "string", enum: ["soft", "hard"], default: "soft" },
				on: { type: "boolean", default: false },
				pair: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2, default: [-1, 1] },
				picture: { type: "string", pattern: "\\.jpg$", default: "a.jpg" },
			},
		},
		beta: { properties: { deep: { properties: { x: { type: "number", default: 1 } } } } },
	},
};
const param = (path: string): Param => paramsOf(SCHEMA).find((one) => one.path === path)!;

describe("a schema's parameters", () => {
	it("are its leaves with their bounds, however deep and many", () => {
		assert.deepEqual(
			paramsOf(SCHEMA).map(({ path }) => path),
			["alpha.count", "alpha.share", "alpha.mode", "alpha.on", "alpha.pair", "alpha.picture", "beta.deep.x"],
		);
		const { min, max, above, below } = param("alpha.share");
		assert.deepEqual([min, max, above, below], [0, 1, true, true]);
		assert.deepEqual(paramsOf("none"), []);
	});
});

describe("a value as typed", () => {
	const read = (path: string, typed: string) => {
		const answer = readValue(param(path), typed);
		return answer.ok ? [answer.value.json, answer.value.source] : answer.why.kind;
	};
	it("keeps how a number is written, and takes a decimal comma", () => {
		assert.deepEqual(read("beta.deep.x", "5.0"), ["5", "5.0"]);
		assert.deepEqual(read("beta.deep.x", "1e-2"), ["0.01", "1e-2"]);
		assert.deepEqual(read("beta.deep.x", "0,35"), ["0.35", "0.35"]);
		assert.deepEqual(read("alpha.count", "12"), ["12", "12"]);
	});
	it("is refused where a separator could mean thousands or decimals", () => {
		for (const typed of ["1.000", "1,000", "1.5", "12,0", "1e2", "5."])
			assert.equal(read("alpha.count", typed), "integer");
		for (const typed of ["1,000", "12,500", "1.000", "-1,000"]) assert.equal(read("beta.deep.x", typed), "ambiguous");
		assert.deepEqual(read("beta.deep.x", "0,125"), ["0.125", "0.125"]);
		assert.deepEqual(read("beta.deep.x", "2.125"), ["2.125", "2.125"]);
		assert.deepEqual(read("beta.deep.x", "1000"), ["1000", "1000"]);
		assert.deepEqual(read("beta.deep.x", "1,5"), ["1.5", "1.5"]);
		assert.equal(read("beta.deep.x", "1.000,5"), "number");
	});

	it("is refused outside its bounds, the bound itself too where the schema leaves it out", () => {
		assert.equal(read("alpha.count", "2"), "range");
		assert.deepEqual(read("alpha.count", "3"), ["3", "3"]);
		assert.equal(read("alpha.count", "3.5"), "integer");
		for (const typed of ["0", "1", "-1"]) assert.equal(read("alpha.share", typed), "range");
		for (const typed of ["", "x", "0x10", "Infinity", "1 2", "NaN"])
			assert.equal(read("alpha.share", typed), "number");
	});
	it("is refused when it is none of the choices, no list of the length, or not of the pattern", () => {
		assert.equal(read("alpha.mode", "softer"), "choice");
		assert.equal(read("alpha.on", "yes"), "boolean");
		assert.deepEqual(read("alpha.pair", "[-3, 3.5]"), ["[-3,3.5]", "[-3,3.5]"]);
		assert.equal(read("alpha.pair", "[1]"), "items");
		assert.equal(read("alpha.pair", '["a", 1]'), "number");
		assert.equal(read("alpha.pair", "1, 2"), "list");
		assert.equal(read("alpha.picture", "a.png"), "pattern");
		assert.equal(read("alpha.picture", "a\nb.jpg"), "control");
	});
});

const TEXT = `# A made-up config
alpha:
  count: 10   # how many
  share: 5.0e-1
  # a note between
  mode: "soft"
  pair: [-1.0, 1.0]
  list:
    - 1
    - 2

beta: { deep: { x: 1.50 } }  # in one line
empty:
text: 'it''s'
blank: ""
last:
  one: 1
  # the end of last
`;
/** `text` with `changes`, which it has to take. */
const made = (text: string, changes: readonly Splice[]): string => {
	const answer = withChanges(text, changes);
	assert.ok(answer.ok, JSON.stringify(answer));
	return answer.text;
};
const change = (path: string, value: unknown, source = JSON.stringify(value)): Splice => ({
	path,
	json: JSON.stringify(value),
	source,
});
/** The lines of `after` that `TEXT` doesn't have, and the other way round. */
const moved = (after: string) => {
	const [old, now] = [TEXT.split("\n"), after.split("\n")];
	return [old.filter((line) => !now.includes(line)), now.filter((line) => !old.includes(line))];
};

describe("a change to a config's text", () => {
	it("touches the value alone: comments, order and how other numbers are written stay", () => {
		const after = made(TEXT, [change("alpha.count", 12), change("beta.deep.x", 2, "2.0"), change("text", "a: b")]);
		assert.deepEqual(moved(after), [
			["  count: 10   # how many", "beta: { deep: { x: 1.50 } }  # in one line", "text: 'it''s'"],
			["  count: 12   # how many", "beta: { deep: { x: 2.0 } }  # in one line", 'text: "a: b"'],
		]);
	});

	it("writes a list on lines of its own behind its key", () => {
		const after = made(TEXT, [change("alpha.list", [3, 4])]);
		assert.deepEqual(moved(after), [["  list:", "    - 1", "    - 2"], ["  list: [3,4]"]]);
	});

	it("adds a missing key at the end of its group, before the comments and lines that follow", () => {
		const after = made(TEXT, [
			change("alpha.on", true),
			change("beta.deep.y", 2),
			change("empty.inner.z", 1),
			change("last.two", 2),
			change("fresh.group.key", "v"),
		])!;
		assert.deepEqual(moved(after)[0], ["beta: { deep: { x: 1.50 } }  # in one line"]);
		assert.ok(after.includes("    - 2\n  on: true\n\nbeta: { deep: { x: 1.50, y: 2 } }  # in one line\n"));
		assert.ok(after.includes("empty:\n  inner:\n    z: 1\ntext:"));
		assert.ok(after.includes("  one: 1\n  two: 2\n"));
		assert.equal(configValues(after)?.get("fresh.group.key"), '"v"');
	});

	it("keeps Windows line ends and a file without a last one", () => {
		const after = made("a:\r\n  b: 1\r\nc: 2", [change("a.d", 3), change("c", 4)]);
		assert.equal(after, "a:\r\n  b: 1\r\n  d: 3\r\nc: 4");
	});

	it("writes into an empty file, and changes nothing without changes", () => {
		assert.equal(configValues(made("{}\n", [change("a.b", 1)]))?.get("a.b"), "1");
		assert.equal(made(TEXT, []), TEXT);
	});

	it("isn't made where it would change something else, and says where and why", () => {
		const why = (text: string, path: string) => {
			const answer = withChanges(text, [change(path, 2)]);
			return answer.ok ? answer.text : [answer.why, answer.path];
		};
		assert.deepEqual(why("a: &x 1\nb: *x\n", "a"), ["alias", "a"]);
		assert.deepEqual(why("a: &x 1\nb: *x\n", "b"), ["alias", "b"]);
		assert.deepEqual(why("a: 1\n", "a.b"), ["group", "a.b"]);
		assert.deepEqual(why("a:\n  b: 1\n", "a"), ["group", "a"]);
		assert.deepEqual(why("a: # note\n  - 1\n", "a"), ["layout", "a"]);
		assert.deepEqual(why("a: [", "a"), ["syntax", ""]);
	});

	it("takes some hundred changes in one go", () => {
		const groups = Array.from({ length: 40 }, (_, at) => at);
		const keys = Array.from({ length: 10 }, (_, at) => at);
		const text = groups
			.map((g) => `g${g}:\n${keys.map((k) => `  k${k}: ${k}  # note ${g}.${k}\n`).join("")}`)
			.join("");
		const all = groups.flatMap((g) => [...keys.map((k) => change(`g${g}.k${k}`, k + 1)), change(`g${g}.new.one`, 1)]);
		const from = process.cpuUsage().user;
		const after = made(text, all);
		assert.ok(process.cpuUsage().user - from < 1_000_000, "less than a second of work");
		assert.equal(after.split("# note").length, 401);
	});

	it("adds several keys at one place in their order, the deeper group's first", () => {
		const after = made("a:\n  b:\n    c: 1\nz: 1\n", [
			change("a.e", 1),
			change("a.b.d", 2),
			change("a.f", 3),
			change("a.b.c", 4),
		]);
		assert.equal(after, "a:\n  b:\n    c: 4\n    d: 2\n  e: 1\n  f: 3\nz: 1\n");
	});

	it("writes into an empty file, one of comments alone, and tight braces", () => {
		assert.equal(made("", [change("a.b", 1), change("a.c", 2)]), "a:\n  b: 1\n  c: 2\n");
		assert.equal(made("# only a note\n", [change("a", 1)]), "# only a note\na: 1\n");
		assert.equal(made("a: {b: 1}\n", [change("a.b", 2), change("a.c", 3)]), "a: {b: 2, c: 3}\n");
		assert.equal(made("a: {b: 1,}\n", [change("a.c", 3)]), "a: {b: 1, c: 3,}\n");
		assert.equal(made('{"a":{"b":1}}\n', [change("a.b", 2), change("a.c", 3)]), '{"a":{"b": 2, c: 3}}\n');
		assert.equal(made("a: {}\n", [change("a.b.c", 3)]), "a: { b: { c: 3 } }\n");
	});

	it("survives every value of a config changed one after the other and at once", () => {
		const paths = [...configValues(TEXT)!.keys()].filter((path) => path !== "empty");
		const all = paths.map((path, at) => change(path, `v ${at} # "x"`));
		for (const one of all) assert.equal(configValues(made(TEXT, [one]))?.get(one.path), one.json, one.path);
		const after = made(TEXT, all)!;
		for (const note of ["# how many", "# a note between", "# in one line", "# the end of last"])
			assert.ok(after.includes(note));
	});
});

describe("a dark and the lights", () => {
	it("are compared by the run only as the config says", () => {
		const by = (what: "exposure" | "gain" | "temperature", values: Record<string, boolean>) =>
			uncheckedBy(what, (path) => (path in values ? String(values[path]) : undefined));
		const [master, select, temp] = [
			"calibration.dark_use_master",
			"calibration.dark_auto_select",
			"calibration.dark_match_use_temp",
		] as const;
		const all = { [master]: false, [select]: true, [temp]: true };
		for (const what of ["exposure", "gain", "temperature"] as const) assert.equal(by(what, all), undefined);
		assert.deepEqual(by("temperature", { ...all, [temp]: false }), { path: temp, on: false });
		assert.equal(by("exposure", { ...all, [temp]: false }), undefined);
		assert.deepEqual(by("exposure", { ...all, [select]: false }), { path: select, on: false });
		assert.deepEqual(by("temperature", { ...all, [master]: true }), { path: master, on: true });
		// The gain is always compared.
		assert.equal(by("gain", { [master]: true, [select]: false, [temp]: false }), undefined);
		assert.equal(by("temperature", {}), undefined, "a backend without these parameters tells nothing");
	});

	const at = (value: number) => ({ low: value, high: value });
	it("fit by a fixed distance in degrees, below zero, at zero and above it", () => {
		assert.equal(fitsWithin(at(-10), -10, 2), true);
		assert.equal(fitsWithin(at(-10), -20, 2), false);
		assert.equal(fitsWithin(at(0), 0, 2), true);
		assert.equal(fitsWithin(at(0), 2, 2), true);
		assert.equal(fitsWithin(at(0), -2.1, 2), false);
		assert.equal(fitsWithin({ low: -12, high: -5 }, -10, 2), false, "each of the lights");
	});
	it("fit by a share of the lights' exposure", () => {
		assert.equal(fitsWithin(at(20), 21, exposureTolerance(at(20), 5)), true);
		assert.equal(fitsWithin(at(20), 21.1, exposureTolerance(at(20), 5)), false);
	});
});
