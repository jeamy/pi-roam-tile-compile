// Which of a run's files a page may open: its result picture, of the furthest step of the pipeline that wrote one, and
// the HTML report the backend made of it, if someone had it make one.

import { createHash } from "node:crypto";
import type { RunRef } from "../contract.ts";
import type { RunFile } from "./http.ts";

const RESULTS = ["stacked_rgb_hms", "stacked_rgb_pcc", "stacked_rgb_bge", "stacked_rgb", "stacked"].map(
	(name) => `outputs/${name}.fits`,
);

/** A file with the key a page names it by: the page never sends a path. */
export type Picture = { readonly key: string; readonly file: string };

/** The result among `files`. `at` tells one state of the run from another: a resumed run writes the same files again. */
export function pictureOf(run: RunRef, files: readonly RunFile[], at: string): Picture | null {
	const sizes = new Map(files.map(({ path, size }) => [path, size]));
	const file = RESULTS.find((path) => sizes.has(path));
	return file === undefined ? null : keyed(run, file, sizes.get(file)!, at);
}

export function reportOf(run: RunRef, files: readonly RunFile[], at: string): Picture | null {
	const report = files.find(({ path }) => path === "artifacts/report.html");
	return report === undefined ? null : keyed(run, report.path, report.size, at);
}

function keyed(run: RunRef, file: string, size: number, at: string): Picture {
	const key = createHash("sha256").update(JSON.stringify([run.dir, file, size, at]));
	return { key: key.digest("hex").slice(0, 24), file };
}
