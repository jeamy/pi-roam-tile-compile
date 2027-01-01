// A run's event log as it grows. The first read takes the whole log, later ones only its end, joined where the last one
// stopped. Of a phase's progress only the last word is kept: a run tells it hundreds of times.

import type { RunRef } from "../contract.ts";
import { createHash } from "../shell/runtime.ts";
import { BackendFailure } from "./failure.ts";
import { readLines } from "./http.ts";
import { type Fields, isFields, phaseOf, textOf } from "./parse.ts";
import { plain } from "./plain.ts";

/** The most lines read of a log: many times a long run's. */
const WHOLE = 20_000;
/** The lines read again: more than a run writes between two reads. */
const END = 2000;
/** Lines that have to be the same where two reads are joined: one alone may stand there twice. */
const JOINT = 3;

export type Item = {
	readonly event: Fields;
	/** The line itself. */
	readonly raw: string;
	readonly type: string;
	readonly phase: string;
};

/** The log's events, a phase's progress as the last of it, where its first one was. */
export type Log = {
	readonly items: readonly Item[];
	/** The last event, also when it is a progress. */
	readonly last: Item | undefined;
	/** The log's beginning is missing. */
	readonly cut: boolean;
};
export const NO_LOG: Log = { items: [], last: undefined, cut: false };

/** What `rawEvent` finds an event by: the same in every read. */
export const idOf = (raw: string): string => createHash("sha1").update(raw).digest("base64url").slice(0, 16);

/** The event in a line, undefined for one that is still being written or isn't one. */
function itemOf(raw: string): Item | undefined {
	let event: unknown;
	try {
		event = JSON.parse(raw);
	} catch {
		return undefined;
	}
	if (!isFields(event)) return undefined;
	const type = plain(textOf(event.type, 40));
	return type === "" ? undefined : { event, raw, type, phase: plain(phaseOf(event)) };
}

export class EventLog {
	readonly #address: string;
	readonly #run: RunRef;
	#items: Item[] = [];
	#last: Item | undefined;
	/** Where a phase's running progress stands in `#items`. */
	readonly #progress = new Map<string, number>();
	/** The last lines taken in. */
	#joint: readonly string[] = [];
	#cut = false;
	#reading: Promise<unknown> = Promise.resolve();

	constructor(address: string, run: RunRef) {
		this.#address = address;
		this.#run = run;
	}

	get log(): Log {
		return { items: this.#items, last: this.#last, cut: this.#cut };
	}

	/** Takes in what the log has now; one read at a time. */
	read(signal: AbortSignal): Promise<Log> {
		const read = this.#reading.then(() => this.#read(signal));
		this.#reading = read.catch(() => {});
		return read;
	}

	async #read(signal: AbortSignal): Promise<Log> {
		if (this.#joint.length === JOINT) {
			const lines = await readLines(this.#address, this.#run, END, signal);
			const at = joined(lines, this.#joint);
			if (at !== -1) {
				this.#take(lines.slice(at + 1));
				return this.log;
			}
		}
		// The first read, or the log isn't the one read before.
		let [most, lines]: [number, readonly string[]] = [WHOLE, []];
		try {
			lines = await readLines(this.#address, this.#run, most, signal);
		} catch (error) {
			if (!(error instanceof BackendFailure) || error.problem !== "tooLarge") throw error;
			most = END;
			lines = await readLines(this.#address, this.#run, most, signal);
		}
		this.#items = [];
		this.#last = undefined;
		this.#progress.clear();
		this.#joint = [];
		this.#cut = lines.length >= most;
		this.#take(lines);
		return this.log;
	}

	#take(lines: readonly string[]): void {
		// A new list: whoever has the last one keeps it as it was.
		const items = [...this.#items];
		const taken: string[] = [];
		for (const [at, raw] of lines.entries()) {
			const item = itemOf(raw);
			if (item === undefined) {
				// The last line may be half written: it is read again. Any other is no event.
				if (at < lines.length - 1) taken.push(raw);
				continue;
			}
			taken.push(raw);
			this.#last = item;
			const { type, phase } = item;
			if (type === "phase_progress") {
				const before = this.#progress.get(phase);
				if (before !== undefined) {
					items[before] = item;
					continue;
				}
				this.#progress.set(phase, items.length);
			} else if (type === "phase_start" || type === "phase_end") this.#progress.delete(phase);
			items.push(item);
		}
		this.#items = items;
		this.#joint = [...this.#joint, ...taken].slice(-JOINT);
	}
}

/** Where `joint` ends in `lines`, -1 when it isn't there. */
function joined(lines: readonly string[], joint: readonly string[]): number {
	for (let at = lines.length - 1; at >= joint.length - 1; at -= 1) {
		if (joint.every((line, n) => lines[at - joint.length + 1 + n] === line)) return at;
	}
	return -1;
}
