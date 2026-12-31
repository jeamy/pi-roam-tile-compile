// The flats of each filter. A queue's runs would all be divided by the average of every filter's flats if they shared a
// folder, so with several filters each needs its own; the backend refuses a queue without (`runs_routes.cpp`,
// `prepare_queue_configs`). What it does with an entry's flats is done here for a filter computed alone, and to have each
// run's config checked before anything is sent.
import { matches } from "./run-names.ts";
import type { Splice } from "./yaml.ts";

/** `config`: the calibration's own folder, with a `pattern` for this filter's. `path`: a folder, or a master file. */
export type Flat = {
	readonly from: "config" | "folder" | "master";
	readonly path: string;
	readonly pattern: string;
};
export const NO_FLAT: Flat = { from: "config", path: "", pattern: "" };

const at = (key: string) => `calibration.${key}`;
export const USE_FLAT = at("use_flat");
/** A backend whose schema has it takes flats per entry; one from before leaves them out without a word. */
export const FLAT_PATTERN = at("flat_pattern");

/** `flat` as it counts: without blanks around, and a master without a pattern. */
export const settledFlat = ({ from, path, pattern }: Flat): Flat => ({
	from,
	path: from === "config" ? "" : path.trim(),
	pattern: from === "master" ? "" : pattern.trim(),
});
/** Whether a filter says where its own flats are. */
export const isOwn = (flat: Flat): boolean => flat.from !== "config" || flat.pattern.trim() !== "";

/** A filter's name as the backend compares them: `H-alpha` and `Ha` are one. */
export const filterKey = (name: string): string => {
	const plain = name.replace(/[\s_-]/g, "").toUpperCase();
	return plain === "HALPHA" ? "HA" : plain;
};

/** Whether `file` is one of those `patterns` stands for: several are separated by `;` or `,`. */
export const isAmong = (patterns: string, file: string): boolean =>
	patterns
		.split(/[;,]/)
		.map((one) => one.trim())
		.filter(Boolean)
		.some((one) => matches(one, file));

/** What the backend changes in a run's config for `flat`: all of it together, as the runner falls back from one to the other. */
export function flatChanges({ from, path, pattern }: Flat): Splice[] {
	const text = (key: string, value: string): Splice => {
		const json = JSON.stringify(value);
		return { path: at(key), json, source: json };
	};
	const isMaster = from === "master";
	const use = String(isMaster);
	return [
		{ path: at("flat_use_master"), json: use, source: use },
		text("flat_master", isMaster ? path : ""),
		...(from === "config" ? [] : [text("flats_dir", isMaster ? "" : path)]),
		text("flat_pattern", pattern),
	];
}

/** `flat` as a queue's entry has it. */
export const flatFields = ({ from, path, pattern }: Flat): Readonly<Record<string, string>> => ({
	...(from === "folder" ? { flats_dir: path } : {}),
	...(from === "master" ? { flat_master: path } : {}),
	...(pattern === "" ? {} : { flat_pattern: pattern }),
});
