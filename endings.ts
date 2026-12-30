// Why the listed runs ended without a result: each is looked up once and again when it changed. The run the table shows
// is followed by its own watch, which tells its ending here.
import { EventLog } from "./backend/event-log.ts";
import { isAway } from "./backend/failure.ts";
import type { Records } from "./backend/records.ts";
import { isOver, type RunStatus, readStatus } from "./backend/socket.ts";
import type { Run, RunRef } from "./contract.ts";
import type { Ending } from "./protocol.ts";

export const keyOf = ({ id, dir }: RunRef): string => JSON.stringify([id, dir]);

type Heard = {
	readonly told: (endings: Ending[]) => void;
	/** The list calls a run running that is over: its log has no end. */
	readonly over: (run: Run, status: string) => void;
};

export class Endings {
	readonly #address: string;
	readonly #records: Records;
	readonly #unknownMs: number;
	readonly #heard: Heard;
	readonly #life = new AbortController();
	readonly #endings = new Map<string, Ending>();
	/** The runs looked up, as they were modified then. */
	readonly #looked = new Map<string, string>();
	/** Since when a run's state is unknown: it may be between two phases. */
	readonly #unknown = new Map<string, { readonly modified: string; readonly since: number }>();
	#looking = false;

	constructor(address: string, records: Records, unknownMs: number, heard: Heard) {
		this.#address = address;
		this.#records = records;
		this.#unknownMs = unknownMs;
		this.#heard = heard;
	}

	stop(): void {
		this.#life.abort();
	}

	/** Takes in what the watch of `run` found. */
	set(run: RunRef, ending: Ending | null): void {
		const key = keyOf(run);
		const before = this.#endings.get(key);
		if (JSON.stringify(before ?? null) === JSON.stringify(ending)) return;
		if (ending === null) this.#endings.delete(key);
		else this.#endings.set(key, ending);
		this.#tell();
	}

	/** Looks up those of `runs` that are new or changed, one after the other, but for the one `watched`. */
	async look(runs: readonly Run[], watched: RunRef | undefined): Promise<void> {
		if (this.#looking) return; // the list comes again soon
		this.#looking = true;
		try {
			this.#forget(runs);
			for (const run of runs) {
				if (this.#life.signal.aborted) return;
				if (watched === undefined || keyOf(run) !== keyOf(watched)) await this.#lookUp(run);
			}
		} catch {
			// The backend is away or the table went: the next list asks again.
		} finally {
			this.#looking = false;
		}
	}

	#tell(): void {
		if (!this.#life.signal.aborted) this.#heard.told([...this.#endings.values()]);
	}

	#forget(runs: readonly Run[]): void {
		const listed = new Set(runs.map(keyOf));
		for (const map of [this.#looked, this.#unknown]) {
			for (const key of map.keys()) if (!listed.has(key)) map.delete(key);
		}
		const gone = [...this.#endings.keys()].filter((key) => !listed.has(key));
		for (const key of gone) this.#endings.delete(key);
		if (gone.length > 0) this.#tell();
	}

	async #lookUp(run: Run): Promise<void> {
		const { signal } = this.#life;
		const key = keyOf(run);
		const resumed = await this.#records.resumedSince(run, run.modified, signal);
		// A run with a result has nothing to tell, unless a later resume of it came to nothing.
		if (run.status === "completed" && resumed === "") return this.set(run, null);
		const stamp = `${run.modified} ${resumed}`;
		if (this.#looked.get(key) === stamp) return;

		const status = await this.#status(run);
		const word = status?.status ?? run.status;
		if (!isOver(word)) return this.set(run, null);
		if (word === "unknown" && !this.#stays(run)) return;
		if (!isOver(run.status)) this.#heard.over(run, word);

		const log = new EventLog(this.#address, run);
		const read = await log.read(signal).then(
			() => true,
			(error) => {
				if (isAway(error) || signal.aborted) throw error;
				return false;
			},
		);
		const { ending, away, pending } = await this.#records.of(run, read ? log : undefined, status, true, signal);
		if (away !== undefined) throw away;
		if (!pending) this.#looked.set(key, stamp);
		this.set(run, ending);
	}

	/** The run's status, undefined when the backend can't tell it. */
	async #status(run: Run): Promise<RunStatus | undefined> {
		try {
			return await readStatus(this.#address, run, this.#life.signal);
		} catch (error) {
			if (isAway(error) || this.#life.signal.aborted) throw error;
			return undefined;
		}
	}

	#stays(run: Run): boolean {
		const key = keyOf(run);
		const before = this.#unknown.get(key);
		if (before?.modified === run.modified) return Date.now() - before.since >= this.#unknownMs;
		this.#unknown.set(key, { modified: run.modified, since: Date.now() });
		return false;
	}
}
