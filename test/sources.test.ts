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
it("asks the backend to stop a run at one place alone, with its folder and after it named the process", () => {
	const text = (path: string) => readFileSync(join(ROOT, path), "utf8");
	const resume = join("backend", "resume.ts");
	assert.deepEqual(
		sources.filter((path) => /\/stop\b/.test(text(path))),
		[resume],
	);
	assert.match(text(resume), /\/stop`;\n.*signal, \{ run_dir: run\.dir \}\);/);
	assert.deepEqual(
		sources.filter((path) => path !== resume && /\bstopProcess\(/.test(text(path))),
		["run-control-object.ts"],
	);
});
