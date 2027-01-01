// The seam between the core and its shells: the core reaches Pi Roam, Chord and Node through `shell/` alone, so that
// another shell can take a Pi's place.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** What is a Pi's own: its shell, its entries and what the shell hands on. The core may not import these either. */
const PI_ONLY = new Set([
	...["admin.ts", "file-routes.ts", "ai/access.ts", "ai/pi-prices.ts"],
	...["web.tsx", "worker.ts", "table-settings.tsx"],
]);
const NOT_CORE = /^(shell|webapp|test|node_modules|out174|dist)\/|^\./;
/** The packages both shells bring along. */
const SHARED = new Set(["react", "react-dom", "@earendil-works/elanor-react", "yaml", "marked"]);

const core = readdirSync(ROOT, { recursive: true, encoding: "utf8" }).filter(
	(path) => /\.tsx?$/.test(path) && !NOT_CORE.test(path) && !PI_ONLY.has(path),
);

const IMPORT = /^(?:import|export)\b(?:[^;"]*?\bfrom)? "([^"]+)";$/gm;
const importsOf = (path: string): string[] =>
	[...readFileSync(join(ROOT, path), "utf8").matchAll(IMPORT)].map(([, at]) => at!);

it("the core takes nothing from Pi Roam, Chord or Node but through the seam", () => {
	assert.ok(core.length > 190, `only ${core.length} files looked at`);
	const wrong = core.flatMap((path) =>
		importsOf(path)
			.filter((at) =>
				at.startsWith(".") ? PI_ONLY.has(relative(ROOT, join(ROOT, path, "..", at))) : !SHARED.has(at),
			)
			.map((at) => `${path}: ${at}`),
	);
	assert.deepEqual(wrong, []);
});

it("the core uses nothing that only Node has without an import", () => {
	const wrong = core.filter((path) =>
		/\bBuffer\.(?:from|alloc|concat|byteLength)|\bprocess\.(?:env|on|cwd)|\brandomUUID\b/.test(
			readFileSync(join(ROOT, path), "utf8"),
		),
	);
	assert.deepEqual(wrong, []);
});

it("the page reaches nothing that only a server has", () => {
	const reached = new Set(["web.tsx"]);
	// A set gives what is added while it is walked.
	for (const path of reached) {
		if (!/\.tsx?$/.test(path)) continue;
		const text = readFileSync(join(ROOT, path), "utf8").replace(/^(?:import|export) type [^;]*;$/gm, "");
		for (const [, at] of text.matchAll(IMPORT)) {
			assert.ok(!/^node:|\/v1\/(?:server|worker)/.test(at!), `${path}: ${at}`);
			if (at!.startsWith(".")) reached.add(join(dirname(path), at!));
		}
	}
	assert.ok(reached.size > 90, `only ${reached.size} files reached`);
});
