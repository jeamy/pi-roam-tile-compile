// What the desk's tiles share on the page: the parameters with their help, the draft's values, and what the reader may
// do with them. The tiles take it from here, so that no tile keeps a copy of a value of its own.

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import type { Param } from "./config/catalog.ts";
import { scanned } from "./config/lights.ts";
import type {
	Config,
	ConfigChange,
	Draft,
	Filter,
	HelpText,
	Lights,
	Listing,
	Origin,
	Review,
	Saved,
	Scan,
	ScanResult,
	Templated,
} from "./contract.ts";
import { PI_WORKSPACE } from "./shell/objects.ts";
import { useAction, useWorkspace } from "./shell/page.ts";
import type { Arranger, Reading } from "./table-view.tsx";
import { useWords } from "./words.ts";

/** A call's end: its answer, or why it was refused, in words. */
export type Outcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

/** What an Editor may do; each answers how it went, for the place that asked. */
export type Doing = {
	/** Sets values of the draft, null taking a change back. */
	readonly edit: (changes: Readonly<Record<string, string | null>>, from: Origin) => Promise<Outcome<null>>;
	readonly clear: () => Promise<Outcome<null>>;
	readonly situation: (id: string, on: boolean) => Promise<Outcome<null>>;
	/** Loads a preset, or with null the shown run's config. */
	readonly load: (
		preset: string | null,
	) => Promise<Outcome<{ changed: number; unknown: string[]; programs: string[] }>>;
	/** Keeps the draft as a preset of its own. */
	readonly template: (name: string, replace: boolean) => Promise<Outcome<Templated>>;
	/** The versions the backend keeps of the shared config. */
	readonly versions: () => Promise<Outcome<{ id: string; at: string; source: string }[]>>;
	/** Takes in a version as a whole, or with null every default. */
	readonly restore: (
		version: string | null,
	) => Promise<Outcome<{ changed: number; unknown: string[]; programs: string[] }>>;
	/** An owner's word that a program value may be sent. */
	readonly confirmProgram: (path: string, value: string) => Promise<Outcome<null>>;
	readonly rebase: (theirs: string[]) => Promise<Outcome<null>>;
	readonly lights: (fields: Partial<Omit<Lights, "filters">>) => Promise<Outcome<null>>;
	readonly addFilter: () => Promise<Outcome<null>>;
	readonly filter: (id: string, fields: Partial<Omit<Filter, "id">> | null) => Promise<Outcome<null>>;
	readonly scan: (folders: readonly string[], besideRun: boolean) => Promise<Outcome<null>>;
	readonly browse: (path: string | null, files: boolean) => Promise<Outcome<Listing>>;
	readonly review: () => Promise<Outcome<Review>>;
	readonly save: (rev: number) => Promise<Outcome<Saved>>;
};

export type Desk = {
	readonly config: Config;
	readonly draft: Draft;
	readonly lights: Lights;
	readonly scan: Scan;
	/** The scan's result while it is of the folders chosen now. */
	readonly found: ScanResult | null;
	/** The folders a scan would be of. */
	readonly folders: readonly string[];
	readonly params: readonly Param[];
	readonly byPath: ReadonlyMap<string, Param>;
	readonly help: Readonly<Record<string, HelpText>>;
	readonly runs: "none" | "running" | "unknown";
	/** Undefined for a reader. */
	readonly doing: Doing | undefined;
	/** Whether the reader may reach the machine: an Admin of the Pi. The server decides it again. */
	readonly machine: boolean;
	/** A value as JSON: the draft's, else the config's, else the default. */
	readonly valueAt: (path: string) => string | undefined;
	readonly savedOf: (path: string) => string | undefined;
	/** Where the draft differs from the shown run; undefined while its config isn't known. */
	readonly deviations: readonly ConfigChange[] | undefined;
	readonly open: (path?: string) => void;
	/** The table's backend, and what the reader's roles let them call, for views of their own. */
	readonly address: string;
	readonly read: Reading | undefined;
	readonly arrange: Arranger | undefined;
};

const DeskContext = createContext<Desk | undefined>(undefined);
export function useDesk(): Desk {
	const desk = useContext(DeskContext);
	if (desk === undefined) throw new Error("tile-compile: a desk tile outside the table");
	return desk;
}
export function DeskProvider({ desk, children }: { readonly desk: Desk; readonly children: ReactNode }) {
	return <DeskContext value={desk}>{children}</DeskContext>;
}

export function useDeskOf(props: {
	readonly config: Config;
	readonly draft: Draft;
	readonly lights: Lights;
	readonly scan: Scan;
	readonly address: string;
	readonly read: Reading | undefined;
	readonly arrange: Arranger | undefined;
	readonly runs: "none" | "running" | "unknown";
	readonly open: (path?: string) => void;
}): Desk {
	const { config, draft, lights, scan, address, read, arrange, runs, open } = props;
	const t = useWords();
	const params = useParams(read, config.stamp);
	const help = useHelp(read, t("language") === "de" ? "de" : "en", address);
	const doing = useDoing(arrange);
	const pi = useWorkspace(PI_WORKSPACE, []);
	const machine = pi.kind === "ready" && pi.held.can.share !== undefined;
	const byPath = useMemo(() => new Map(params.map((param) => [param.path, param])), [params]);
	return useMemo(() => {
		const savedOf = (path: string) => config.values[path] ?? byPath.get(path)?.fallback;
		const valueAt = (path: string) => draft.edits[path]?.json ?? savedOf(path);
		const mode = valueAt("data.color_mode");
		const folders = scanned(lights, mode === undefined ? "" : String(JSON.parse(mode)));
		const found = scan.state === "done" && same(folders, scan.folders) ? scan.result : null;
		const { run } = config;
		const deviations =
			run === null || params.length === 0
				? undefined
				: params.flatMap((param): ConfigChange[] => {
						const [before, after] = [run.values[param.path] ?? param.fallback, valueAt(param.path) ?? null];
						return before === after ? [] : [{ key: param.path, before, after }];
					});
		return {
			...{ config, draft, lights, scan, found, folders, params, byPath, help, runs, doing, machine },
			...{ valueAt, savedOf, deviations, open, address, read, arrange },
		};
	}, [config, draft, lights, scan, params, byPath, help, runs, doing, machine, open, address, read, arrange]);
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((one) => b.includes(one));

const NO_PARAMS: readonly Param[] = [];
const NO_HELP: Readonly<Record<string, HelpText>> = {};

/** The parameters, asked for again when the backend has others. */
function useParams(read: Reading | undefined, stamp: string): readonly Param[] {
	const action = useAction(read);
	const [params, setParams] = useState(NO_PARAMS);
	const { overlap } = action;
	useEffect(() => {
		if (read === undefined || stamp === "") return;
		let over = false;
		void overlap((ctx) => read.catalog(ctx)).then((result) => {
			if (!over && result.kind === "done") setParams(result.value.params);
		});
		return () => {
			over = true;
		};
	}, [read, stamp, overlap]);
	return params;
}

function useHelp(read: Reading | undefined, language: "de" | "en", address: string) {
	const action = useAction(read);
	const [help, setHelp] = useState(NO_HELP);
	const { overlap } = action;
	// biome-ignore lint/correctness/useExhaustiveDependencies: another backend has other texts
	useEffect(() => {
		if (read === undefined) return;
		let over = false;
		void overlap((ctx) => read.help({ language }, ctx)).then((result) => {
			if (!over && result.kind === "done") setHelp(result.value);
		});
		return () => {
			over = true;
		};
	}, [read, language, address, overlap]);
	return help;
}

function useDoing(arrange: Arranger | undefined): Doing | undefined {
	const { overlap } = useAction(arrange);
	return useMemo(() => {
		if (arrange === undefined) return undefined;
		const run = async <T,>(call: Parameters<typeof overlap<T>>[0]): Promise<Outcome<T>> => {
			const result = await overlap(call);
			if (result.kind === "done") return { ok: true, value: result.value };
			return { ok: false, error: result.kind === "failed" ? result.error : "" };
		};
		return {
			edit: (changes, from) => {
				const list = Object.entries(changes).map(([path, typed]) => ({ path, typed }));
				return run((ctx) => arrange.editParams({ changes: list, from }, ctx));
			},
			clear: () => run((ctx) => arrange.clearDraft(ctx)),
			situation: (situation, on) => run((ctx) => arrange.setSituation({ situation, on }, ctx)),
			load: (preset) => run((ctx) => arrange.loadValues({ preset }, ctx)),
			template: (name, replace) => run((ctx) => arrange.saveTemplate({ name, replace }, ctx)),
			versions: () => run((ctx) => arrange.versions(ctx)),
			restore: (version) => run((ctx) => arrange.restore({ version }, ctx)),
			confirmProgram: (path, value) => run((ctx) => arrange.confirmProgram({ path, value }, ctx)),
			rebase: (theirs) => run((ctx) => arrange.rebase({ theirs }, ctx)),
			lights: (fields) => run((ctx) => arrange.setLights(fields, ctx)),
			addFilter: () => run((ctx) => arrange.addFilter(ctx)),
			filter: (id, fields) =>
				run((ctx) =>
					fields === null ? arrange.removeFilter({ id }, ctx) : arrange.setFilter({ id, ...fields }, ctx),
				),
			scan: (folders, besideRun) => run((ctx) => arrange.scanLights({ folders: [...folders], besideRun }, ctx)),
			browse: (path, files) => run((ctx) => arrange.browse({ path, files }, ctx)),
			review: () => run((ctx) => arrange.review(ctx)),
			save: (rev) => run((ctx) => arrange.saveConfig({ rev }, ctx)),
		};
	}, [arrange, overlap]);
}
