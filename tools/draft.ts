// What an order says it would do. It only says so: the plan (`plan.ts`) looks at what is there, and nothing here sends.
import type { Fields } from "../backend/parse.ts";
import type { ProgramChange } from "../programs.ts";
import type { Astap, Obstacle, Order, Siril, ToolForm, ToolJob } from "./model.ts";
import type { StackList } from "./stack-params.ts";

/** `unknown`: the shown run, when nothing tells its lights; `""` otherwise. */
export type Originals = { readonly paths: readonly string[]; readonly unknown: string };
export type Ground = {
	readonly address: string;
	readonly form: ToolForm;
	/** The table's last jobs. */
	readonly jobs: readonly ToolJob[];
	readonly signal: AbortSignal;
	/** Has the backend look for ASTAP. */
	readonly detect: () => Promise<Astap>;
	/** ASTAP's folder, without having anything in it run where it is known. */
	readonly astapFolder: () => Promise<string>;
	/** Files and folders nothing may be written over: the lights and what calibrates them. */
	readonly originals: () => Promise<Originals>;
	/** Has it look for Siril's catalog. */
	readonly siril: () => Promise<Siril>;
	/** The colour calibration's values, all of them, as JSON by path. */
	readonly pccValues: () => Promise<Readonly<Record<string, string>>>;
	/** The programs a config about to be sent names otherwise than the saved one, by its text. */
	readonly programs: (text: string) => readonly ProgramChange[];
	/** The raw stack's parameters in the backend's answer. */
	readonly stackList: (answer: Fields) => Promise<StackList>;
	/** The output folder set for the lights, `""` for none. */
	readonly lightsRuns: string;
	/** Whether a resume sent without an answer may still begin in a run's folder. */
	readonly isHeld: (dir: string) => Promise<boolean>;
	/** What the files begin with that an order without an answer may still write. */
	readonly heldStems: () => Promise<readonly string[]>;
};

export type Drafted = {
	readonly obstacles: readonly Obstacle[];
	/** Files that have to be there. */
	readonly reads: readonly string[];
	readonly writes: readonly string[];
	readonly folder: string;
	readonly bytes: number | null;
	readonly computes: boolean;
	readonly notes: readonly { readonly code: string; readonly what: string }[];
	/** The program it has run and the folder that is looked for in; where a download is from and what it stores first. */
	readonly program: string;
	readonly programFolder: string;
	/** What a config that is sent has run otherwise than the saved one. */
	readonly programs: readonly ProgramChange[];
	readonly source: string;
	readonly archives: readonly string[];
	readonly path: string;
	readonly body: Fields;
	/** The type of the backend's job and what in its data tells it from others; `type` `""`: it answers at once. */
	readonly mark: {
		readonly type: string;
		readonly key: string;
		readonly value: string;
		/** What else it was given: another's may write to the same place. */
		readonly also?: readonly { readonly key: string; readonly value: string }[];
	};
	readonly target: string;
	/** The statuses of a refusal after which nothing was done. All others may come from halfway. */
	readonly undone: readonly number[];
	/** What is missing of what was asked for in an answer that says yes. */
	readonly lacks: (answer: Fields) => readonly string[];
};
export type Drafting = (ground: Ground, order: Order) => Promise<Drafted> | Drafted;

export const obstacle = (code: string, what = "", words = ""): Obstacle => ({ code, what, words });
export const note = (code: string, what = "") => ({ code, what });
export const NOTHING: Drafted = {
	...{ obstacles: [], reads: [], writes: [], folder: "", bytes: null, computes: false, notes: [] },
	...{ path: "", body: {}, mark: { type: "", key: "", value: "" }, target: "" },
	...{ program: "", programFolder: "", programs: [], source: "", archives: [], lacks: () => [] },
	// Every call that starts a job checks what it was given before it does.
	undone: [400, 403],
};
export const blockedBy = (...obstacles: Obstacle[]): Drafted => ({ ...NOTHING, obstacles });

/** What sets a download that goes on or begins anew apart: another call, or a flag. */
export const downloading = (path: string, { again, restart }: Order) => ({
	path: again && !restart ? `${path}/retry` : path,
	flags: restart ? { force_restart: true } : {},
});
