// What a table knows of its backend: one loop asks for the runs, one connection follows the run the table shows, and
// two runs are read for the comparison. One feed serves everyone who has the table open; `stop` ends all it started.
// Everything comes from the backend again after a restart: the feed keeps nothing.

import { configChanges } from "./backend/config-changes.ts";
import { problemOf } from "./backend/failure.ts";
import { type RunFile, readConfig, readFiles, readLog, readPicture, readRuns } from "./backend/http.ts";
import { logLines } from "./backend/log.ts";
import { readMeasures } from "./backend/measures.ts";
import { type Picture, pictureOf } from "./backend/picture.ts";
import { followRun, isOver, type RunStatus, readStatus } from "./backend/socket.ts";
import {
	type Choice,
	type Compared,
	type Comparison,
	type Connection,
	type Measures,
	type Monitor,
	type Phase,
	type Run,
	type RunRef,
	sameRun,
} from "./contract.ts";
import { secondsOf } from "./durations.ts";

/** What the feed tells, each part replaced whole when it changes. */
export type Told = {
	readonly connection: Connection;
	readonly runs: Run[];
	readonly monitor: Monitor | null;
	readonly measures: Measures | null;
	readonly comparison: Comparison;
};

export const NO_COMPARISON: Comparison = { state: "none", runs: [], changes: null };
export const NOTHING: Told = {
	connection: { state: "connecting", problem: "none", seenAt: "", nextAt: "" },
	runs: [],
	monitor: null,
	measures: null,
	comparison: NO_COMPARISON,
};

export type Pace = {
	/** Between two reads of the list: the backend walks all its runs for one. */
	readonly listMs: number;
	/** Between two tries while something can't be reached, the last one from then on. */
	readonly retryMs: readonly number[];
	/** Between two reads of the log of a run that goes on. */
	readonly logMs: number;
};
const PACE: Pace = { listMs: 15_000, retryMs: [2000, 4000, 8000, 15_000], logMs: 3000 };

/** The run the table shows: the one chosen, else the newest that runs, else the newest. */
export const shownRun = (runs: readonly Run[], choice: Choice): Run | undefined => {
	const { watched } = choice;
	if (watched === null) return runs.find(({ status }) => status === "running") ?? runs[0];
	// A chosen run the list doesn't hold (any more) is still followed by what is known of it.
	return runs.find((run) => sameRun(run, watched)) ?? { ...watched, name: watched.id, status: "", modified: "" };
};

export class Feed {
	readonly #tell: (part: Partial<Told>) => void;
	readonly #pace: Pace;
	#address = "";
	#choice: Choice = { watched: null, compared: [] };
	/** The runs as the backend listed them, and as they are known (`#known`). */
	#listing: readonly Run[] = [];
	#runs: Run[] = [];
	#listed = false;
	/** What a run's own connection told of its end, for the run as it was modified then. */
	readonly #over = new Map<string, { readonly modified: string; readonly status: string }>();
	/** Ends everything under way for the address. */
	#life: AbortController | undefined;
	#wake: () => void = () => {};
	#watch: Watch | undefined;
	#comparing: { readonly key: string; readonly over: AbortController } | undefined;
	#seenAt = "";

	constructor(tell: (part: Partial<Told>) => void, pace: Pace = PACE) {
		this.#tell = tell;
		this.#pace = pace;
	}

	/** Asks `address` from now on; what came from another one goes. */
	setAddress(address: string): void {
		if (address === this.#address && this.#life !== undefined) return;
		this.stop();
		this.#address = address;
		this.#listing = [];
		this.#runs = [];
		this.#over.clear();
		this.#listed = false;
		this.#seenAt = "";
		this.#tell(NOTHING);
		this.#life = new AbortController();
		void this.#list(this.#life.signal);
	}

	setChoice(choice: Choice): void {
		this.#choice = choice;
		if (this.#listed) this.#follow();
	}

	/** Asks again now, without waiting for the next try. */
	retry(): void {
		this.#watch?.retry();
		this.#wake();
	}

	/** Whether `run` is one the backend listed: only such a run may be chosen. */
	lists(run: RunRef): boolean {
		return this.#runs.some((one) => sameRun(one, run));
	}

	/** The result picture with `key`, undefined when the table shows another one (by now). */
	picture(key: string): Promise<Uint8Array> | undefined {
		return this.#watch?.picture(key);
	}

	stop(): void {
		this.#life?.abort();
		this.#life = undefined;
		this.#watch?.stop();
		this.#watch = undefined;
		this.#comparing?.over.abort();
		this.#comparing = undefined;
	}

	async #list(signal: AbortSignal): Promise<void> {
		let failures = 0;
		while (!signal.aborted) {
			let wait = this.#pace.listMs;
			try {
				const runs = await readRuns(this.#address, signal);
				if (signal.aborted) return;
				const back = failures > 0;
				failures = 0;
				this.#listing = runs;
				this.#runs = this.#known();
				this.#listed = true;
				this.#seenAt = new Date().toISOString();
				this.#tell({
					runs: this.#runs,
					connection: { state: "online", problem: "none", seenAt: this.#seenAt, nextAt: "" },
				});
				if (back) this.#watch?.retry();
				this.#follow();
			} catch (error) {
				if (signal.aborted) return;
				wait = delayOf(this.#pace, failures++);
				const nextAt = new Date(Date.now() + wait).toISOString();
				// The runs known so far stay: the page says from when they are.
				this.#tell({ connection: { state: "offline", problem: problemOf(error), seenAt: this.#seenAt, nextAt } });
			}
			await this.#sleep(wait, signal);
		}
	}

	/**
	 * The listed runs, one that died shown as what it is: the list reads the logs alone and takes a run without an end
	 * for one that goes on. Once such a run has written more, the list's word counts again.
	 */
	#known(): Run[] {
		return this.#listing.map((run) => {
			const over = this.#over.get(keyOf(run));
			return over === undefined || over.modified !== run.modified || isOver(run.status)
				? run
				: { ...run, status: over.status };
		});
	}

	/** Takes in that `run`'s connection told it is over. */
	#ended(run: Run, status: string): void {
		this.#over.set(keyOf(run), { modified: run.modified, status });
		this.#runs = this.#known();
		this.#tell({ runs: this.#runs });
		this.#follow();
	}

	#sleep(ms: number, signal: AbortSignal): Promise<void> {
		return sleep(ms, signal, (wake) => {
			this.#wake = wake;
		});
	}

	/** Brings what is followed and compared in line with the list and the choice. */
	#follow(): void {
		const run = shownRun(this.#runs, this.#choice);
		if (run === undefined) {
			this.#watch?.stop();
			this.#watch = undefined;
			this.#tell({ monitor: null, measures: null });
		} else if (this.#watch === undefined || !sameRun(this.#watch.run, run)) {
			this.#watch?.stop();
			this.#watch = new Watch(this.#address, run, this.#tell, this.#pace, {
				lost: () => this.#wake(),
				ended: (run, status) => this.#ended(run, status),
			});
		} else this.#watch.listed(run);
		this.#compare();
	}

	#compare(): void {
		const chosen = this.#choice.compared
			.map((run) => shownRun(this.#runs, { watched: run, compared: [] })!)
			.sort((a, b) => a.modified.localeCompare(b.modified));
		// A run that goes on is read when it is chosen and once it ends, not at each of its steps.
		const key = JSON.stringify(chosen.map((run) => [run.id, run.dir, run.status === "running" ? "" : run.modified]));
		if (key === (this.#comparing?.key ?? "[]")) return;
		this.#comparing?.over.abort();
		this.#comparing = { key, over: new AbortController() };
		if (chosen.length === 0) {
			this.#tell({ comparison: NO_COMPARISON });
			return;
		}
		const { signal } = this.#comparing.over;
		const address = this.#address;
		const reading = chosen.map((run): Compared => ({ run, problem: "none", seconds: null, measures: null }));
		this.#tell({ comparison: { state: "reading", runs: reading, changes: null } });
		void (async () => {
			const runs: Compared[] = [];
			for (const run of chosen) runs.push(await readCompared(address, run, signal));
			const changes = chosen.length === 2 ? await readChanges(address, chosen[0]!, chosen[1]!, signal) : null;
			if (signal.aborted) return;
			this.#tell({ comparison: { state: "ready", runs, changes } });
			// What didn't come is read again with the next list.
			if (runs.some(({ problem }) => problem === "unreachable" || problem === "timeout")) {
				this.#comparing = { key: "", over: new AbortController() };
			}
		})();
	}
}

const keyOf = ({ id, dir }: RunRef): string => JSON.stringify([id, dir]);

/** What a watch tells its feed: its connection broke off, or its run is over. */
type WatchHeard = { readonly lost: () => void; readonly ended: (run: Run, status: string) => void };

/** The run the table shows, followed until `stop` or until it is over. */
class Watch {
	run: Run;
	readonly #address: string;
	readonly #tell: (part: Partial<Told>) => void;
	readonly #pace: Pace;
	readonly #feed: WatchHeard;
	readonly #life = new AbortController();
	#monitor: Monitor;
	#wake: () => void = () => {};
	/** The run's modification when it was found over; undefined while it is followed. */
	#overAt: string | undefined;
	#log: { readonly events: readonly unknown[] } = { events: [] };
	#picture: { readonly shown: Picture; bytes?: Promise<Uint8Array> } | undefined;
	readonly #readLog: Latest;
	readonly #readResults: Latest;

	constructor(address: string, run: Run, tell: (part: Partial<Told>) => void, pace: Pace, feed: WatchHeard) {
		this.#address = address;
		this.run = run;
		this.#tell = tell;
		this.#pace = pace;
		this.#feed = feed;
		const empty = { status: run.status, phase: "", progress: 0, phases: [], log: [], picture: null };
		this.#monitor = { run, state: "reading", problem: "none", ...empty };
		tell({ monitor: this.#monitor, measures: null });
		this.#readLog = new Latest(() => this.#logs(), pace.logMs, this.#life.signal);
		this.#readResults = new Latest(() => this.#results(), pace.logMs, this.#life.signal);
		void this.#follow();
	}

	stop(): void {
		this.#life.abort();
	}

	retry(): void {
		this.#wake();
	}

	/** The list's newest word on the run: one that was over and changed since is followed again (someone resumed it). */
	listed(run: Run): void {
		const changed = run.modified !== this.run.modified || run.status !== this.run.status;
		this.run = run;
		if (changed) this.#set({ run });
		if (this.#overAt !== undefined && this.#overAt !== run.modified) {
			this.#overAt = undefined;
			void this.#follow();
		}
	}

	picture(key: string): Promise<Uint8Array> | undefined {
		const picture = this.#picture;
		if (picture === undefined || picture.shown.key !== key) return undefined;
		// Rendered once for everyone; a failed one is tried again at the next ask.
		picture.bytes ??= readPicture(this.#address, this.run, picture.shown.file, this.#life.signal).catch((error) => {
			delete picture.bytes;
			throw error;
		});
		return picture.bytes;
	}

	#set(part: Partial<Monitor>): void {
		if (this.#life.signal.aborted) return;
		this.#monitor = { ...this.#monitor, ...part };
		this.#tell({ monitor: this.#monitor });
	}

	async #follow(): Promise<void> {
		const { signal } = this.#life;
		let failures = 0;
		while (!signal.aborted) {
			const over = new AbortController();
			let ended = false;
			try {
				await followRun(
					this.#address,
					this.run,
					{
						status: (status) => {
							failures = 0;
							ended = isOver(status.status);
							this.#heard(status, ended);
							if (ended) over.abort();
						},
						event: () => this.#readLog.ask(),
					},
					AbortSignal.any([signal, over.signal]),
				);
				if (ended && !signal.aborted) {
					// The backend reads the whole log every second for an open connection: a run that is over needs none.
					this.#overAt = this.run.modified;
					this.#feed.ended(this.run, this.#monitor.status);
					return;
				}
			} catch (error) {
				const problem = problemOf(error);
				// What is known stays on the page; `problem` says that it may be old.
				this.#set({
					state: this.#monitor.phases.length > 0 && problem !== "otherFolder" ? "live" : "failed",
					problem,
				});
				if (failures === 0) this.#feed.lost();
			}
			if (signal.aborted) return;
			await sleep(delayOf(this.#pace, failures++), signal, (wake) => {
				this.#wake = wake;
			});
		}
	}

	#heard({ status, phase, progress, phases }: RunStatus, ended: boolean): void {
		const before = finished(this.#monitor.phases);
		const again = this.#monitor.state !== "live" || this.#monitor.problem !== "none";
		this.#set({ state: ended ? "ended" : "live", problem: "none", status, phase, progress, phases: [...phases] });
		this.#readLog.ask();
		// Each phase writes its files as it ends.
		if (again || ended || before !== finished(phases)) this.#readResults.ask();
	}

	async #logs(): Promise<void> {
		const events = await readLog(this.#address, this.run, this.#life.signal);
		this.#log = { events };
		this.#set({ log: logLines(events) });
	}

	async #results(): Promise<void> {
		const { signal } = this.#life;
		const done = finished(this.#monitor.phases);
		const files = await readFiles(this.#address, this.run, signal);
		const picture = pictureOf(this.run, files, done);
		if (picture?.key !== this.#picture?.shown.key) this.#picture = picture === null ? undefined : { shown: picture };
		this.#set({ picture });
		// The log holds the colour calibration's figures: read it now rather than show an older one's.
		const events = await readLog(this.#address, this.run, signal).catch(() => this.#log.events);
		const measures = await readMeasures(this.#address, this.run, files, events, signal);
		if (!signal.aborted) this.#tell({ measures });
	}
}

/** The phases that ended, with what each took: another text when one more did, or did again. */
const finished = (phases: readonly Phase[]): string =>
	JSON.stringify(phases.filter(({ status }) => status !== "pending" && status !== "running"));

/** Runs `read` when asked, one at a time and at most every `ms`: asks meanwhile become one more. */
class Latest {
	readonly #read: () => Promise<void>;
	readonly #ms: number;
	readonly #signal: AbortSignal;
	#running = false;
	#asked = false;

	constructor(read: () => Promise<void>, ms: number, signal: AbortSignal) {
		this.#read = read;
		this.#ms = ms;
		this.#signal = signal;
	}

	ask(): void {
		this.#asked = true;
		if (!this.#running) void this.#run();
	}

	async #run(): Promise<void> {
		this.#running = true;
		let failures = 0;
		while (this.#asked && !this.#signal.aborted) {
			this.#asked = false;
			try {
				await this.#read();
				failures = 0;
			} catch {
				// A few more tries; after that the next change of the run asks again.
				if (++failures <= 3) this.#asked = true;
			}
			await sleep(this.#ms * 2 ** failures, this.#signal);
		}
		this.#running = false;
	}
}

/** The two configs' differences, null when one of them can't be read. */
async function readChanges(address: string, before: RunRef, after: RunRef, signal: AbortSignal) {
	try {
		return configChanges(await readConfig(address, before, signal), await readConfig(address, after, signal)) ?? null;
	} catch {
		return null;
	}
}

async function readCompared(address: string, run: Run, signal: AbortSignal): Promise<Compared> {
	try {
		const { phases } = await readStatus(address, run, signal);
		const files: RunFile[] = await readFiles(address, run, signal);
		const log = await readLog(address, run, signal);
		const measures = await readMeasures(address, run, files, log, signal);
		return { run, problem: "none", seconds: secondsOf(phases), measures };
	} catch (error) {
		return { run, problem: problemOf(error), seconds: null, measures: null };
	}
}

const delayOf = ({ retryMs }: Pace, failures: number): number => retryMs[Math.min(failures, retryMs.length - 1)]!;

/** Waits `ms`, less when `signal` ends or the function `waker` is given is called. */
function sleep(ms: number, signal: AbortSignal, waker: (wake: () => void) => void = () => {}): Promise<void> {
	if (signal.aborted) return Promise.resolve();
	return new Promise((resolve) => {
		const wake = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", wake);
			resolve();
		};
		const timer = setTimeout(wake, ms);
		signal.addEventListener("abort", wake, { once: true });
		waker(wake);
	});
}
