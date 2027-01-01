// Which of a run's files a page may open: its result picture, of the furthest step of the pipeline that wrote one, and
// the HTML report the backend made of it, if someone had it make one.

import type { RunRef } from "../contract.ts";
import { createHash } from "../shell/runtime.ts";
import type { RunFile } from "./http.ts";

const RESULTS = ["stacked_rgb_hms", "stacked_rgb_pcc", "stacked_rgb_bge", "stacked_rgb", "stacked"].map(
	(name) => `outputs/${name}.fits`,
);

/** A file with the key a page names it by: the page never sends a path. */
export type Picture = { readonly key: string; readonly file: string };

/** The result's file: the furthest step's. */
export function resultAmong(files: readonly RunFile[]): RunFile | undefined {
	const known = new Map(files.map((file) => [file.path, file]));
	return RESULTS.flatMap((path) => known.get(path) ?? [])[0];
}

/**
 * The files the live editor may take for the result: the backend ranks them by their names (`pi_routes.cpp`,
 * `pi_preview_artifact_score`) and, of those with the same rank, takes the one its folder lists first.
 */
export function editorPicks(files: readonly RunFile[]): string[] {
	const rankOf = (path: string): number => {
		const name = path.toLowerCase();
		if (!/\.(?:fits|fit|fts)$/.test(name)) return -1;
		const place = /(?:^|\/)outputs\//.test(name) ? 1 : 0;
		const step = [/stacked_rgb/, /stacked_rgb_bge/, /stacked_rgb_pcc|pcc_/, /stacked_rgb_hms|hms_/];
		// The step counts first: no place makes up for it.
		return (step.findLastIndex((names) => names.test(name)) + 1) * 2 + place;
	};
	const ranked = files.map(({ path }) => ({ path, rank: rankOf(path) }));
	const best = Math.max(0, ...ranked.map(({ rank }) => rank));
	return ranked
		.filter(({ rank }) => rank === best)
		.map(({ path }) => path)
		.sort();
}

/** The result among `files`. `at` tells one state of the run from another: a resumed run writes the same files again. */
export function pictureOf(run: RunRef, files: readonly RunFile[], at: string): Picture | null {
	const file = resultAmong(files);
	return file === undefined ? null : keyed(run, file.path, file.size, at);
}

export function reportOf(run: RunRef, files: readonly RunFile[], at: string): Picture | null {
	const report = files.find(({ path }) => path === "artifacts/report.html");
	return report === undefined ? null : keyed(run, report.path, report.size, at);
}

function keyed(run: RunRef, file: string, size: number, at: string): Picture {
	const key = createHash("sha256").update(JSON.stringify([run.dir, file, size, at]));
	return { key: key.digest("hex").slice(0, 24), file };
}
