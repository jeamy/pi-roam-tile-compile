// The two shells behind the one seam: what one gives, the other gives as well.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** What `text` exports as values, types left out. */
function valuesOf(text: string): string[] {
	const listed = [...text.matchAll(/^export \{([^}]*)\}/gm)].flatMap(([, names]) =>
		names!
			.split(",")
			.map((name) => name.trim())
			.filter((name) => name !== "" && !name.startsWith("type "))
			.map((name) => name.split(" as ").at(-1)!),
	);
	const made = [...text.matchAll(/^export (?:const|function|async function|class) (\w+)/gm)].map(([, name]) => name!);
	return [...listed, ...made].sort();
}

describe("the seam", () => {
	for (const file of readdirSync(join(ROOT, "shell"))) {
		it(`${file} is there for the web too, with every name the core may use`, () => {
			const own = [`webapp/shell/${file}`, `webapp/shell/${file}x`].find((path) => existsSync(join(ROOT, path)));
			assert.ok(own !== undefined);
			const theirs = new Set(valuesOf(read(own)));
			assert.deepEqual(
				valuesOf(read(join("shell", file))).filter((name) => !theirs.has(name)),
				[],
			);
		});
	}
});

it("the web shell takes nothing but types from a Pi's", () => {
	for (const file of readdirSync(join(ROOT, "webapp"), { recursive: true, encoding: "utf8" })) {
		if (!/\.tsx?$/.test(file)) continue;
		for (const [line] of read(join("webapp", file)).matchAll(/^(?:import|export)\b[^;]*?from "[^"]*";$/gm)) {
			if (/"(?:\.\.\/)+shell\//.test(line) && file.startsWith("shell/")) {
				assert.match(line, /^(?:import|export) type /, `${file}: ${line}`);
			}
			assert.doesNotMatch(line, /"@earendil-works\/pi-roam|"node:/, `${file}: ${line}`);
		}
	}
});
