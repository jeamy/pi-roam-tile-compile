// What the plugin's code never does, read off its sources.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const sources = readdirSync(ROOT, { recursive: true, encoding: "utf8" }).filter(
	(path) => /\.tsx?$/.test(path) && !/(^|\/)(node_modules|test|\.)/.test(path),
);

// Without a job of the run that route ends whatever process has its id or folder as a part of its command line.
it("never asks the backend to stop a run by its id", () => {
	assert.ok(sources.includes(join("backend", "resume.ts")));
	const calls = sources.filter((path) => /\/stop\b/.test(readFileSync(join(ROOT, path), "utf8")));
	assert.deepEqual(calls, []);
});
