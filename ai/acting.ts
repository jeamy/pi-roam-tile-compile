// What a card that acts on runs or on a picture asks for, as far as the table can fill in one of its own looks with it.
//
// The backend could carry such a card out alone, with `POST /api/ki/karten/<id>/anwenden`. The table never has it do so:
// a start, a resume and a stop have a look before them here, which names what they cost and overwrite, and a send that
// is written down before it goes. A card only fills that look in; whoever confirms it there has it carried out by the
// plugin's own way, and the card is dismissed (`ai/carried.ts`), so that nothing is done twice.
//
// Read here by the page and once more by the server, from the card as the backend has it.
import { visible } from "../backend/plain.ts";
import { type Entry, isEntry } from "../config/resume.ts";
import { runName } from "../config/run-names.ts";
import type { StartPlan } from "../launch.ts";
import type { Plan } from "../run-control.ts";
import type { Card } from "./model.ts";

/**
 * Why a card fills in nothing. `more`: it says something the plugin doesn't know. `unreadable`: too long, of another kind than it should be, or
 * with characters nobody would see.
 */
export type WhyNot = "export" | "more" | "unreadable" | "phase" | "folders" | "pattern" | "notHere";

/**
 * A config the card brings, which takes the place of the run's or of the saved one: its own text, or with `revision` a
 * version the run keeps. The text itself is read as the look opens (`cardConfig`): it is long, and a card shows a part.
 */
export type OwnConfig = { readonly own?: { readonly revision: string } };

/** `run`: its id, as the card names it. `mode`, `name`: `""` when the card leaves them open. */
export type Want =
	| ({ readonly kind: "resume"; readonly run: string; readonly from: Entry } & OwnConfig)
	| { readonly kind: "stop"; readonly run: string }
	| ({ readonly kind: "start"; readonly folder: string; readonly name: string; readonly mode: string } & OwnConfig)
	| { readonly kind: "export"; readonly format: "png" | "fits" }
	| { readonly kind: "no"; readonly why: WhyNot; readonly what: string };

/** The card a look was filled in from. `run`: the one to be resumed, as `keyOf` names it. */
export type Carried =
	| { readonly card: string; readonly title: string; readonly run: string; readonly want: WantOf<"resume"> }
	| { readonly card: string; readonly title: string; readonly run: ""; readonly want: WantOf<"start"> };
export type WantOf<K extends Want["kind"]> = Extract<Want, { kind: K }>;

const KNOWN: Readonly<Record<string, readonly string[]>> = {
	tc_lauf_starten: ["name", "eingabe_ordner", "muster", "farbmodus", "yaml"],
	tc_lauf_fortsetzen: ["lauf", "ab_phase", "config_revision", "yaml"],
	tc_lauf_stoppen: ["lauf"],
};

const no = (why: WhyNot, what = ""): Want => ({ kind: "no", why, what });

export function wantOf({ tool, given }: Card): Want {
	if (tool === "tc_live_editor") return exportOf(given);
	const known = Object.hasOwn(KNOWN, tool) ? KNOWN[tool]! : undefined;
	if (known === undefined) return no("notHere");
	// The backend takes an empty text for none.
	const filled = given.filter(({ json, long }) => long || (json !== '""' && json !== "null"));
	const has = (name: string) => filled.some((one) => one.name === name);
	const more = filled.find(({ name }) => !known.includes(name));
	if (more !== undefined) return no("more", more.name);
	// The config is no value to fill in: it is checked as a whole where it is read.
	const long = filled.find((one) => one.long && one.name !== "yaml");
	if (long !== undefined) return no("unreadable", long.name);
	const values = new Map(filled.map(({ name, json }) => [name, JSON.parse(json) as unknown]));
	/** Undefined for what is no text, or none that shows as it is. */
	const text = (value: unknown) => (typeof value === "string" && visible(value) === value ? value : undefined);
	const wrong = filled.find(
		({ name }) => name !== "eingabe_ordner" && name !== "yaml" && text(values.get(name)) === undefined,
	);
	if (wrong !== undefined) return no("unreadable", wrong.name);
	const of = (name: string) => text(values.get(name)) ?? "";
	// The backend takes the text before the version.
	const own: OwnConfig =
		has("yaml") || has("config_revision") ? { own: { revision: has("yaml") ? "" : of("config_revision") } } : {};

	if (tool === "tc_lauf_starten") {
		const folders = values.get("eingabe_ordner");
		if (!Array.isArray(folders) || folders.length === 0) return no("unreadable", "eingabe_ordner");
		if (folders.length > 1) return no("folders", String(folders.length));
		const folder = text(folders[0]);
		if (folder === undefined || folder.trim() === "") return no("unreadable", "eingabe_ordner");
		if (has("muster")) return no("pattern", of("muster"));
		return { kind: "start", folder, name: of("name"), mode: of("farbmodus"), ...own };
	}
	const run = of("lauf");
	if (run === "") return no("unreadable", "lauf");
	if (tool === "tc_lauf_stoppen") return { kind: "stop", run };
	const from = of("ab_phase");
	return isEntry(from) ? { kind: "resume", run, from, ...own } : no("phase", from);
}

/** Of the live editor's operations only the export comes as a card. */
function exportOf(given: Card["given"]): Want {
	const text = (name: string) => {
		const json = given.find((one) => one.name === name && !one.long)?.json;
		return json === undefined ? "" : String(JSON.parse(json));
	};
	const format = text("ziel") || "png";
	return text("operation") === "export" && (format === "png" || format === "fits")
		? { kind: "export", format }
		: no("export");
}

/** A folder without the slashes at its end: written either way it is the same. */
export const sameFolder = (a: string, b: string): boolean => bare(a) === bare(b);
const bare = (path: string) => path.trim().replace(/(?<=.)\/+$/, "");

/**
 * Something a look would send otherwise than the card has it: `card` as the card says, `sent` as it would go. `config`:
 * open changes, which this card hasn't; `card` is `""` then. `text`: another config than the one the card brings.
 */
export type Difference = {
	readonly of: "phase" | "folder" | "filter" | "name" | "mode" | "config" | "text";
	readonly card: string;
	readonly sent: string;
};

/**
 * What a plan would send otherwise than `want` says. The page shows it before it is sent, the server goes by it.
 * `isIts`: whether the config that would be sent is the one the card brings.
 */
export function resumeDiffers(
	want: WantOf<"resume">,
	{ from, options }: Pick<Plan, "from" | "options">,
	isIts = false,
): Difference[] {
	const list: Difference[] = [];
	if (from !== want.from) list.push({ of: "phase", card: want.from, sent: from ?? "" });
	const changes = changesOf(options.filter(({ chosen }) => chosen));
	return [...list, ...configDiffers(want, changes, isIts)];
}
function configDiffers({ own }: OwnConfig, changes: string, isIts: boolean): Difference[] {
	if (own !== undefined) return isIts ? [] : [{ of: "text", card: "", sent: changes }];
	return changes === "" ? [] : [{ of: "config", card: "", sent: changes }];
}
export function startDiffers(want: WantOf<"start">, plan: Started, isIts = false): Difference[] {
	const { items, name, mode } = plan;
	const list: Difference[] = [];
	const folders = [...new Set(items.map(({ folder }) => folder))];
	if (!folders.every((folder) => sameFolder(folder, want.folder))) {
		list.push({ of: "folder", card: want.folder, sent: folders.join(", ") });
	}
	const filters = items.map(({ filter, pattern }) => [filter, pattern].filter(Boolean).join(": ")).filter(Boolean);
	if (filters.length > 0) list.push({ of: "filter", card: "", sent: filters.join(", ") });
	// A filter alone is in the run's name too: that is told already.
	else if (want.name !== "" && runName(want.name) !== name) list.push({ of: "name", card: want.name, sent: name });
	if (want.mode !== "" && want.mode !== mode) list.push({ of: "mode", card: want.mode, sent: mode });
	return [...list, ...configDiffers(want, startChanges(plan), isIts)];
}
type Started = Pick<StartPlan, "items" | "name" | "mode" | "config" | "changes">;

const LISTED = 20;
/** Changes of a config as one text, `""` without any. */
const changesOf = (changes: readonly { readonly key: string; readonly after: string | null }[]): string => {
	const all = changes.map(({ key, after }) => `${key} = ${after ?? "–"}`);
	const more = all.length > LISTED ? [`… (+${all.length - LISTED})`] : [];
	return [...all.slice(0, LISTED), ...more].join(", ");
};
/** What a new run's config has otherwise than the saved one, `""` for that itself. */
export const startChanges = ({ config, changes }: Started): string => (config === "saved" ? "" : changesOf(changes));
