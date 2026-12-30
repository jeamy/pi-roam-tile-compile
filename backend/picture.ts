// Which of a run's files is its result picture: the furthest step of the pipeline that wrote one.

import { createHash } from "node:crypto";
import type { RunRef } from "../contract.ts";
import type { RunFile } from "./http.ts";

const RESULTS = ["stacked_rgb_hms", "stacked_rgb_pcc", "stacked_rgb_bge", "stacked_rgb", "stacked"].map(
	(name) => `outputs/${name}.fits`,
);

export type Picture = { readonly key: string; readonly file: string };

/** The result among `files`. `at` tells one state of the run from another: a resumed run writes the same files again. */
export function pictureOf(run: RunRef, files: readonly RunFile[], at: string): Picture | null {
	const sizes = new Map(files.map(({ path, size }) => [path, size]));
	const file = RESULTS.find((path) => sizes.has(path));
	if (file === undefined) return null;
	const key = createHash("sha256").update(JSON.stringify([run.dir, file, sizes.get(file), at]));
	return { key: key.digest("hex").slice(0, 24), file };
}
