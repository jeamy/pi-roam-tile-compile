// What a table knows of its backend: one loop asks for the runs, one connection follows the run the table shows, and
// two runs are read for the comparison. One feed serves everyone who has the table open; `stop` ends all it started.
// Everything comes from the backend again after a restart: the feed keeps nothing.

import { configChanges } from "./backend/config-changes.ts";
import { EventLog, type Log } from "./backend/event-log.ts";
import { isAway, problemOf } from "./backend/failure.ts";
import { NO_FRAMES } from "./backend/frames.ts";
import { readConfig, readFiles, readLogHead, readPicture, readReport, readRuns } from "./backend/http.ts";
import { readMeasures } from "./backend/measures.ts";
import { afterResume, brokenOff, progressOf } from "./backend/phases.ts";
import { type Picture, pictureOf, reportOf } from "./backend/picture.ts";
import { type AskedNow, Records, type Resumed } from "./backend/records.ts";
import { inputOf } from "./backend/run-start.ts";
import { followRun, isOver, type RunStatus, readStatus, revived } from "./backend/socket.ts";
import {
	type Against,
	type Choice,
	type Compared,
	type Comparison,
	type ConfigChange,
	type Connection,
	type FrameValues,
	type Measures,
	type Monitor,
	type Phase,
	type Problem,
	type Run,
	type RunRef,
	sameRun,
} from "./contract.ts";
import { secondsOf } from "./durations.ts";
import { Endings } from "./endings.ts";
import { unsized } from "./picture-sizes.ts";
import type { Ending, Protocol } from "./protocol.ts";
import { keyOf } from "./run-key.ts";
import { sleep } from "./sleep.ts";

/** What the feed tells, each part replaced whole when it changes. */
export type Told = {
	readonly connection: Connection;
	readonly runs: Run[];
	readonly monitor: Monitor | null;
	readonly measures: Measures | null;
	readonly comparison: Comparison;
	/** The shown run's errors, warnings and course. */
	readonly protocol: Protocol | null;
	/** How the runs ended that have no result. */
	readonly endings: Ending[];
	readonly against: Against;
};

export const NO_COMPARISON: Comparison = { state: "none", runs: [], changes: null };
export const NO_AGAINST: Against = { state: "none", rule: "sameInput", input: "", run: null };
export const NOTHING: Told = {
	connection: { state: "connecting", problem: "none", seenAt: "", nextAt: "" },
	runs: [],
	monitor: null,
	measures: null,
	comparison: NO_COMPARISON,
	protocol: null,
	endings: [],
	against: NO_AGAINST,
};

export type Pace = {
	/** Between two reads of the list: the backend walks all its runs for one. */
	readonly listMs: number;
	/** Between two tries while something can't be reached, the last one from then on. */
	readonly retryMs: readonly number[];
	/** Between two reads of the log of a run that goes on. */
	readonly logMs: number;
	/** Between two pings of the run's connection: one unanswered by the next ends it. */
	readonly pingMs: number;
	/** How long a run may stay of unknown state before it counts as over. */
	readonly unknownMs: number;
	/** How long after its last entry the log of a run the backend finds no process of still counts as one that grows. */
	readonly quietMs: number;
};
const PACE: Pace = {
	listMs: 15_000,
	retryMs: [2000, 4000, 8000, 15_000],
	logMs: 3000,
	pingMs: 30_000,
	unknownMs: 60_000,
	quietMs: 120_000,
};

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
	readonly #comparing = new Keyed();
	/** The runs compared now, and what was read of their pictures. */
	#compared: readonly Compared[] = [];
	readonly #pictures = new Map<string, Promise<Uint8Array>>();
	readonly #relating = new Keyed();
	/** The folders of lights the runs were started with, `""` for one that doesn't tell; `sure` once it never will. */
	readonly #inputs = new Map<string, { readonly input: string; readonly sure: boolean }>();
	/** The run whose folder is asked for now. */
	#asking = "";
	#against: Against = NO_AGAINST;
	#records: Records | undefined;
	#endings: Endings | undefined;
	/** The logs read, the one used last at the end: each is read whole once, whoever asks for it. */
	readonly #logs = new Map<string, EventLog>();
	#seenAt = "";

	constructor(tell: (part: Partial<Told>) => void, pace: Pace = PACE) {
		this.#tell = tell;
		this.#pace = pace;
	}

	/** Asks `address` from now on; what came from another one goes. Undefined: there is none to ask. */
	setAddress(address: string | undefined): void {
		if (address === this.#address && this.#life !== undefined) return;
		this.stop();
		this.#address = address ?? "";
		this.#listing = [];
		this.#runs = [];
		this.#over.clear();
		this.#inputs.clear();
		this.#logs.clear();
		this.#asking = "";
		this.#against = NO_AGAINST;
		this.#listed = false;
		this.#seenAt = "";
		this.#tell(NOTHING);
		if (address === undefined) {
			this.#tell({ connection: { state: "offline", problem: "badDefault", seenAt: "", nextAt: "" } });
			return;
		}
		this.#records = new Records(
			address,
			this.#pace.quietMs,
			({ id }) => this.#listing.filter((run) => run.id === id).length <= 1,
		);
		this.#endings = new Endings(address, this.#records, this.#pace.unknownMs, {
			told: (endings) => this.#tell({ endings }),
			over: (run, status) => this.#ended(run, status),
			// Many runs are looked up once: their logs aren't kept.
			logOf: (run) => this.#logs.get(keyOf(run)) ?? new EventLog(address, run),
		});
		this.#life = new AbortController();
		void this.#list(this.#life.signal);
	}

	setChoice(choice: Choice): void {
		this.#choice = choice;
		if (this.#listed) this.#follow();
	}

	/** Asks again now, without waiting for the next try. */
	retry(): void {
		this.#watch?.renew();
		// The list's next answer reads both again.
		this.#comparing.askAgain();
		this.#relating.askAgain();
		this.#wake();
	}

	/** The backend the table asks, `""` while there is none. */
	get address(): string {
		return this.#address;
	}

	/** Whether `run` is one the backend listed: only such a run may be chosen. */
	lists(run: RunRef): boolean {
		return this.#runs.some((one) => sameRun(one, run));
	}

	/** The result picture or the report with `key`, undefined when the table shows another one (by now). */
	file(of: "picture" | "report", key: string): Promise<Uint8Array> | undefined {
		return this.#watch?.file(of, key) ?? this.#comparedFile(of, key);
	}

	/** A compared run's picture or report, read once for everyone as long as it is compared. */
	#comparedFile(of: "picture" | "report", asked: string): Promise<Uint8Array> | undefined {
		const { key, edge } = unsized(asked);
		const found = this.#compared.find((one) => one[of]?.key === key);
		const shown = found?.[of];
		if (found === undefined || shown == null) return undefined;
		const known = this.#pictures.get(asked);
		if (known !== undefined) return known;
		const signal = AbortSignal.timeout(180_000);
		const load =
			of === "picture"
				? readPicture(this.#address, found.run, shown.file, signal, edge)
				: readReport(this.#address, found.run, shown.file, signal);
		const read = load.catch((error) => {
			this.#pictures.delete(asked);
			throw error;
		});
		this.#pictures.set(asked, read);
		return read;
	}
	#takeCompared(runs: readonly Compared[]): void {
		this.#compared = runs;
		for (const asked of this.#pictures.keys()) {
			const { key } = unsized(asked);
			if (!runs.some(({ picture, report }) => picture?.key === key || report?.key === key)) {
				this.#pictures.delete(asked);
			}
		}
	}

	/** Each frame's values of the shown run, none as long as it has none. */
	frames(): FrameValues {
		return this.#watch?.frames ?? NO_FRAMES;
	}

	/** An event of the shown run's log as it was written, `""` when it isn't there. */
	async raw(run: RunRef, id: string): Promise<string> {
		return this.#watch !== undefined && sameRun(this.#watch.run, run) ? this.#watch.raw(id) : "";
	}

	stop(): void {
		this.#life?.abort();
		this.#life = undefined;
		this.#endings?.stop();
		this.#endings = undefined;
		this.#watch?.stop();
		this.#watch = undefined;
		this.#comparing.stop();
		this.#relating.stop();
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
				void this.#lookUp(signal);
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

	/** Reads what was asked of the backend, once for all runs, and looks up those that ended. */
	async #lookUp(signal: AbortSignal): Promise<void> {
		try {
			const asked = await this.#records?.asked(signal);
			if (signal.aborted) return;
			void this.#watch?.asked(asked);
			await this.#endings?.look(this.#runs, this.#watch?.run, asked);
		} catch {
			// The backend is away: the next list asks again.
		}
	}

	/**
	 * The listed runs, one that died shown as what it is: the list reads the logs alone and takes a run without an end
	 * for one that goes on. Once such a run has written more, the list's word counts again.
	 */
	#known(): Run[] {
		return this.#listing.map((run) => {
			// The list calls a run completed that is resumed: it reads the log alone.
			if (this.#watch !== undefined && sameRun(this.#watch.run, run) && this.#watch.runs) {
				return { ...run, status: "running" };
			}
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

	#logOf(run: RunRef): EventLog {
		const key = keyOf(run);
		const log = this.#logs.get(key) ?? new EventLog(this.#address, run);
		this.#logs.delete(key);
		this.#logs.set(key, log);
		if (this.#logs.size > KEPT_LOGS) this.#logs.delete(this.#logs.keys().next().value!);
		return log;
	}

	/** Brings what is followed and compared in line with the list and the choice. */
	#follow(): void {
		const run = shownRun(this.#runs, this.#choice);
		if (run === undefined) {
			this.#watch?.stop();
			this.#watch = undefined;
			this.#tell({ monitor: null, measures: null, protocol: null });
		} else if (this.#watch === undefined || !sameRun(this.#watch.run, run)) {
			this.#watch?.stop();
			this.#watch = new Watch(this.#address, run, this.#logOf(run), this.#tell, this.#pace, this.#records!, {
				lost: () => this.#wake(),
				ended: (run, status) => this.#ended(run, status),
				ending: (run, ending) => this.#endings?.set(run, ending),
			});
		} else this.#watch.listed(run);
		this.#compare();
		this.#relate();
	}

	#compare(): void {
		const chosen = this.#choice.compared
			.map((run) => shownRun(this.#runs, { watched: run, compared: [] })!)
			.sort((a, b) => a.modified.localeCompare(b.modified));
		// A run that goes on is read when it is chosen and once it ends, not at each of its steps.
		const key = JSON.stringify(chosen.map((run) => [run.id, run.dir, run.status === "running" ? "" : run.modified]));
		if (chosen.length === 0) {
			this.#takeCompared([]);
			if (this.#comparing.stop()) this.#tell({ comparison: NO_COMPARISON });
			return;
		}
		const due = this.#comparing.due(key);
		if (due === "no") return;
		const address = this.#address;
		// What a second try reads replaces the first one's when it is there.
		if (due === "new") {
			const reading = chosen.map(
				(run): Compared => ({ run, problem: "none", seconds: null, measures: null, picture: null }),
			);
			this.#tell({ comparison: { state: "reading", runs: reading, changes: null } });
		}
		this.#comparing.read(key, async (signal) => {
			const { comparison, whole } = await readComparison(
				address,
				chosen,
				(run) => this.#logOf(run),
				this.#pace.logMs,
				signal,
			);
			return {
				whole,
				tell: () => {
					this.#takeCompared(comparison.runs);
					this.#tell({ comparison });
				},
			};
		});
	}

	/** Finds and reads the run the shown one is held against. */
	#relate(): void {
		const shown = this.#watch?.run;
		if (shown === undefined) {
			this.#relating.stop();
			this.#tellAgainst(NO_AGAINST);
			return;
		}
		const known = this.#inputs.get(keyOf(shown));
		// Its folder alone is asked for again: what was read of the other run stays.
		if (known?.sure !== true) void this.#askInput(shown);
		const input = known?.input ?? "";
		const ticked = this.#choice.compared.findLast((run) => !sameRun(run, shown));
		const chosen = ticked && shownRun(this.#runs, { watched: ticked, compared: [] })!;
		const rule = chosen === undefined ? "sameInput" : "chosen";
		if (chosen === undefined && input === "") {
			this.#relating.stop();
			this.#tellAgainst({ ...NO_AGAINST, state: known === undefined ? "reading" : "none" });
			return;
		}
		const candidates = chosen === undefined ? earlier(this.#runs, shown) : [chosen];
		// A run that goes on changes all the time; what it is held against doesn't.
		const at = candidates.map(({ id, dir, status, modified }) => [id, dir, status === "running" ? "" : modified]);
		const key = JSON.stringify([shown.id, shown.dir, chosen === undefined ? input : null, at]);
		const due = this.#relating.due(key);
		if (due === "new") this.#tellAgainst({ state: "reading", rule, input, run: null });
		else if (this.#against.input !== input) this.#tellAgainst({ ...this.#against, input });
		if (due === "no") return;
		const address = this.#address;
		this.#relating.read(key, async (signal) => {
			let whole = true;
			let found = chosen;
			let run: Compared | null = null;
			try {
				found ??= await this.#sameInput(address, candidates, input, signal);
				if (found !== undefined) {
					run = await readCompared(address, found, this.#logOf(found), this.#pace.logMs, signal);
				}
			} catch (error) {
				if (isAway(error)) whole = false;
				if (found !== undefined)
					run = { run: found, problem: problemOf(error), seconds: null, measures: null, picture: null };
			}
			const state = run === null ? "none" : "ready";
			// The folder may have come meanwhile.
			return { whole, tell: () => this.#tellAgainst({ state, rule, input: this.#against.input, run }) };
		});
	}

	#tellAgainst(against: Against): void {
		if (JSON.stringify(against) === JSON.stringify(this.#against)) return;
		this.#against = against;
		this.#tell({ against });
	}

	/** Asks for the shown run's folder of lights, and looks for the other run anew once there is an answer. */
	async #askInput(shown: Run): Promise<void> {
		const key = keyOf(shown);
		const signal = this.#life?.signal;
		if (this.#asking === key || signal === undefined) return;
		this.#asking = key;
		const before = this.#inputs.get(key);
		// Away, it is asked again with the next list.
		const input = await this.#input(this.#address, shown, signal).catch(() => undefined);
		if (signal.aborted) return;
		if (this.#asking === key) this.#asking = "";
		if (input !== undefined && input !== before?.input) this.#relate();
	}

	/** The first of `candidates` over the lights in `input`; rejects when the backend went away before one was found. */
	async #sameInput(address: string, candidates: readonly Run[], input: string, signal: AbortSignal) {
		for (const run of candidates) {
			if ((await this.#input(address, run, signal)) === input) return run;
		}
		return undefined;
	}

	/** The folder of lights `run` was started with; rejects when the backend is away, which says nothing of the run. */
	async #input(address: string, run: Run, signal: AbortSignal): Promise<string> {
		const known = this.#inputs.get(keyOf(run));
		if (known?.sure === true) return known.input;
		const input = await readLogHead(address, run, signal).then(inputOf, (error) => {
			if (isAway(error)) throw error;
			return "";
		});
		// A run that just began may not have written its start yet.
		if (!signal.aborted) this.#inputs.set(keyOf(run), { input, sure: input !== "" || isOver(run.status) });
		return input;
	}
}

/** How many logs are kept: the shown run's, the two compared, the one it is held against, and some shown before. */
const KEPT_LOGS = 6;

/** How many runs are looked through for one over the same lights: each is a call. */
const LOOKED_THROUGH = 50;

/** The completed runs older than `shown`, the newest first. */
const earlier = (runs: readonly Run[], shown: Run): Run[] =>
	runs
		.filter((run) => run.status === "completed" && !sameRun(run, shown) && run.modified < shown.modified)
		.sort((a, b) => b.modified.localeCompare(a.modified))
		.slice(0, LOOKED_THROUGH);

type ReadDone = { readonly whole: boolean; readonly tell: () => void };

/** One read at a time, of what a key names: another key ends it. */
class Keyed {
	/** `whole` once nothing is missing because the backend was away. */
	#now: { readonly key: string; readonly over: AbortController; whole: boolean; reading: boolean } | undefined;

	/** Whether what `key` names has to be read, and whether for the first time. */
	due(key: string): "no" | "new" | "again" {
		if (this.#now?.key !== key) return "new";
		return this.#now.whole || this.#now.reading ? "no" : "again";
	}

	/** Reads, and tells what was read unless something else is asked for by then. `read` doesn't reject. */
	read(key: string, read: (signal: AbortSignal) => Promise<ReadDone>): void {
		this.stop();
		const now = { key, over: new AbortController(), whole: false, reading: true };
		this.#now = now;
		void read(now.over.signal).then(({ whole, tell }) => {
			if (now.over.signal.aborted) return;
			now.reading = false;
			now.whole = whole;
			tell();
		});
	}

	askAgain(): void {
		if (this.#now !== undefined) this.#now.whole = false;
	}

	/** Ends what is read or was read; answers whether there was anything. */
	stop(): boolean {
		const was = this.#now !== undefined;
		this.#now?.over.abort();
		this.#now = undefined;
		return was;
	}
}

/** What a watch tells its feed: its connection broke off, its run is over, and why. */
type WatchHeard = {
	readonly lost: () => void;
	readonly ended: (run: Run, status: string) => void;
	readonly ending: (run: Run, ending: Ending | null) => void;
};

/** How often a stopped run's exit code is asked for while its process still ends. */
const EXIT_TRIES = 20;

/** Why the log and the results could not be read, `none` when they were. */
type Went = { readonly log: Problem; readonly results: Problem };

/** The run the table shows, followed until `stop` or until it is over. */
class Watch {
	run: Run;
	readonly #address: string;
	readonly #tell: (part: Partial<Told>) => void;
	readonly #pace: Pace;
	readonly #feed: WatchHeard;
	readonly #life = new AbortController();
	#monitor: Monitor;
	/** Ends the connection there is, for a new one at once. */
	#cut: () => void = () => {};
	#wake: () => void = () => {};
	/** The run's modification when it was found over; undefined while it is followed. */
	#overAt: string | undefined;
	readonly #records: Records;
	readonly #log: EventLog;
	/** The protocol told last. */
	#protocol = "";
	#exitTries = 0;
	/** The backend's last status, and the resume it is of, if any. */
	#told: RunStatus | undefined;
	#resume: Resumed | null = null;
	/** Whether the run ended without a result, its last resume counting. */
	#broken = false;
	/** The number of the last thing asked of the run that its protocol knows; undefined before it was read. */
	#seq: number | undefined;
	readonly #files = new Map<
		"picture" | "report",
		{ readonly shown: Picture; readonly bytes: Map<number, Promise<Uint8Array>> }
	>();
	frames: FrameValues = NO_FRAMES;
	#went: Went = { log: "none", results: "none" };
	readonly #readLog: Latest;
	readonly #readResults: Latest;

	constructor(
		address: string,
		run: Run,
		log: EventLog,
		tell: (part: Partial<Told>) => void,
		pace: Pace,
		records: Records,
		feed: WatchHeard,
	) {
		this.#address = address;
		this.run = run;
		this.#tell = tell;
		this.#pace = pace;
		this.#feed = feed;
		this.#records = records;
		this.#log = log;
		const empty = {
			status: run.status,
			phase: "",
			reason: "",
			progress: 0,
			phases: [],
			unread: "none" as const,
			picture: null,
			report: null,
		};
		this.#monitor = { run, state: "reading", problem: "none", ...empty };
		tell({ monitor: this.#monitor, measures: null, protocol: null });
		this.#readLog = new Latest(
			() => this.#logs(),
			pace.logMs,
			this.#life.signal,
			(problem) => this.#unread({ log: problem }),
		);
		this.#readResults = new Latest(
			() => this.#results(),
			pace.logMs,
			this.#life.signal,
			(problem) => this.#unread({ results: problem }),
		);
		void this.#follow();
	}

	stop(): void {
		this.#life.abort();
	}

	/** As `retry`, over a new connection: the one there is may be dead without knowing it. */
	renew(): void {
		this.#cut();
		this.retry();
	}

	/** Reads and follows again now what failed or may be old. */
	retry(): void {
		this.#wake();
		if (this.#monitor.phases.length === 0) return; // its first status asks for both
		this.#readLog.askNow();
		this.#readResults.askNow();
	}

	/** The list's newest word on the run: one that was over and changed since is followed again (someone resumed it). */
	listed(run: Run): void {
		this.#readLog.askOwed();
		this.#readResults.askOwed();
		const changed = run.modified !== this.run.modified || run.status !== this.run.status;
		this.run = run;
		if (changed) this.#set({ run });
		if (this.#overAt !== undefined && this.#overAt !== run.modified) this.#followAgain();
	}

	#followAgain(): void {
		this.#overAt = undefined;
		this.#seq = undefined;
		void this.#follow();
	}

	/**
	 * Takes in what was asked of the backend: a resume that ends before it writes to the log, or a stop of a process
	 * the backend didn't know, leaves the list as it was.
	 */
	async asked(asked: AskedNow): Promise<void> {
		if (this.#overAt === undefined || this.#seq === undefined) return;
		const last = await this.#records.lastAsked(this.run, asked, this.#life.signal).catch(() => undefined);
		if (last === undefined || this.#overAt === undefined || this.#seq === undefined || last.seq <= this.#seq) return;
		this.#followAgain();
	}

	file(of: "picture" | "report", asked: string): Promise<Uint8Array> | undefined {
		const { key, edge } = unsized(asked);
		const file = this.#files.get(of);
		if (file === undefined || file.shown.key !== key) return undefined;
		// Read once in each size for everyone; a failed one is tried again at the next ask.
		const known = file.bytes.get(edge);
		if (known !== undefined) return known;
		const [at, { signal }] = [file.shown.file, this.#life];
		const read = (
			of === "picture"
				? readPicture(this.#address, this.run, at, signal, edge)
				: readReport(this.#address, this.run, at, signal)
		).catch((error) => {
			file.bytes.delete(edge);
			throw error;
		});
		file.bytes.set(edge, read);
		return read;
	}

	/** Takes in which file is shown now; one that stayed keeps what was read of it. */
	#shows(of: "picture" | "report", shown: Picture | null): Picture | null {
		if (shown === null) this.#files.delete(of);
		else if (shown.key !== this.#files.get(of)?.shown.key) this.#files.set(of, { shown, bytes: new Map() });
		return shown;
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
			let renewed = false;
			this.#cut = () => {
				if (ended) return;
				renewed = true;
				over.abort();
			};
			/** Whether this connection is still the one listened to. */
			let open = true;
			let later: ReturnType<typeof setTimeout> | undefined;
			/** The last status that calls the run over, and what is done with it. */
			let last: RunStatus | undefined;
			let state: "asked" | "goesOn" | undefined;
			/** Ends with `last`, unless the log grows though the backend finds no process: then it is looked at again. */
			const conclude = async () => {
				state = "asked";
				const goesOn = await this.#goesOn(last!);
				if (!open || last === undefined) return;
				if (!goesOn) {
					ended = true;
					this.#heard({ ...last, phases: brokenOff(last.phases) }, true);
					return over.abort();
				}
				state = "goesOn";
				this.#heard(revived(last), false);
				later = setTimeout(() => void conclude(), this.#pace.listMs);
			};
			try {
				await followRun(
					this.#address,
					this.run,
					{
						status: (status) => {
							failures = 0;
							const word = status.status;
							if (isOver(word) && word !== "completed" && state !== undefined) {
								last = status;
								if (state === "goesOn") this.#heard(revived(status), false);
								return;
							}
							clearTimeout(later);
							state = undefined;
							last = isOver(word) ? status : undefined;
							if (word === "completed") {
								ended = true;
								this.#heard(status, true);
								over.abort();
							} else if (word === "unknown") {
								// Between two phases the backend can't tell the state of a run it has no job of.
								this.#heard(status, false);
								later = setTimeout(() => void conclude(), this.#pace.unknownMs);
							} else if (isOver(word)) void conclude();
							else this.#heard(status, false);
						},
						event: () => this.#readLog.ask(),
					},
					this.#pace.pingMs,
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
			} finally {
				open = false;
				clearTimeout(later);
			}
			if (signal.aborted) return;
			if (renewed) continue;
			await sleep(delayOf(this.#pace, failures++), signal, (wake) => {
				this.#wake = wake;
			});
		}
	}

	/** Whether the run is written to though the backend calls it over. What can't be read says no. */
	async #goesOn(status: RunStatus): Promise<boolean> {
		const { signal } = this.#life;
		try {
			await this.#log.read(signal);
			return (await this.#records.of(this.run, this.#log, status, true, signal)).goesOn;
		} catch {
			return false;
		}
	}

	#heard(told: RunStatus, ended: boolean): void {
		this.#told = told;
		const { status, phase, reason, progress, phases } = this.#asLogged(told, ended);
		const before = finished(this.#monitor.phases);
		const again = this.#monitor.state !== "live" || this.#monitor.problem !== "none";
		this.#set({
			state: ended ? "ended" : "live",
			problem: "none",
			status,
			phase,
			reason,
			progress,
			phases: [...phases],
		});
		this.#readLog.ask();
		// Each phase writes its files as it ends.
		if (again || ended || before !== finished(phases)) this.#readResults.ask();
	}

	/** Whether the backend says that it is computed now. */
	get runs(): boolean {
		return this.#monitor.state === "live" && this.#told?.status === "running";
	}

	/** What the backend told, a resume's phases as the log has them. */
	#asLogged(told: RunStatus, ended: boolean): RunStatus {
		const goesOn = !ended && told.status === "running" && this.#resume !== null;
		const logged = afterResume(told.phases, this.#log.log.items, goesOn ? this.#resume! : undefined);
		// The backend calls a run completed that had a result before a resume of it came to nothing.
		const phases = ended && this.#broken ? brokenOff(logged) : logged;
		if (!goesOn) return { ...told, phases };
		const phase = phases.findLast(({ status }) => status === "running")?.name ?? "";
		return { ...told, phases, phase, progress: progressOf(phases) };
	}

	/** Takes in how the last reads of the log and the results went. */
	#unread(part: Partial<Went>): void {
		this.#went = { ...this.#went, ...part };
		const unread = this.#went.log === "none" ? this.#went.results : this.#went.log;
		if (unread !== this.#monitor.unread) this.#set({ unread });
	}

	/** Reads what the run's log and the backend have of its errors, its course and its end. */
	async #logs(): Promise<void> {
		const { signal } = this.#life;
		await this.#log.read(signal);
		const { state, status, reason } = this.#monitor;
		const over = state === "ended";
		const found = await this.#records.of(this.run, this.#log, { status, reason }, over, signal);
		if (signal.aborted) return;
		const { protocol, ending, goesOn, resume, seq, away, pending } = found;
		// It has written since it was found over.
		if (goesOn && this.#overAt !== undefined) return this.#followAgain();
		this.#seq = seq;
		this.#resume = resume;
		this.#broken = ending !== null;
		// The log says how far the phases are where the backend's own word doesn't.
		if (this.#told !== undefined) {
			const before = finished(this.#monitor.phases);
			const { phase, progress, phases } = this.#asLogged(this.#told, this.#monitor.state === "ended");
			if (JSON.stringify(phases) !== JSON.stringify(this.#monitor.phases))
				this.#set({ phase, progress, phases: [...phases] });
			if (before !== finished(phases)) this.#readResults.ask();
		}
		const text = JSON.stringify(protocol);
		if (text !== this.#protocol) this.#tell({ protocol });
		this.#protocol = text;
		this.#feed.ending(this.run, ending);
		if (!pending) this.#exitTries = 0;
		else if (this.#exitTries++ < EXIT_TRIES) this.#readLog.ask();
		if (away !== undefined) throw away;
	}

	raw(id: string): Promise<string> {
		return this.#records.raw(this.run, id, this.#log, this.#life.signal);
	}

	async #results(): Promise<void> {
		const { signal } = this.#life;
		const done = finished(this.#monitor.phases);
		const over = this.#monitor.state === "ended";
		const files = await readFiles(this.#address, this.run, signal);
		this.#set({
			picture: this.#shows("picture", pictureOf(this.run, files, done)),
			report: this.#shows("report", reportOf(this.run, files, done)),
		});
		// The log holds the colour calibration's figures: read it now rather than show an older one's.
		await this.#log.read(signal).catch((error) => {
			if (isAway(error)) throw error;
		});
		const read = await readMeasures(
			this.#address,
			this.run,
			files,
			eventsOf(this.#log.log),
			over,
			this.#pace.logMs,
			signal,
		);
		if (signal.aborted) return;
		this.frames = read.frames;
		this.#tell({ measures: read.measures });
	}
}

/** The events of a whole log: what the evaluation reads of a run's course. */
const eventsOf = ({ items }: Log): unknown[] => items.map(({ event }) => event);

/** The phases that ended, with what each took: another text when one more did, or did again. */
const finished = (phases: readonly Phase[]): string =>
	JSON.stringify(phases.filter(({ status }) => status !== "pending" && status !== "running"));

/**
 * Runs `read` when asked, one at a time and at most every `ms`: asks meanwhile become one more. A read that failed a few
 * times in a row because the backend was away is owed: `askOwed` tries it again.
 */
class Latest {
	readonly #read: () => Promise<void>;
	readonly #ms: number;
	readonly #signal: AbortSignal;
	readonly #went: (problem: Problem) => void;
	#running = false;
	#asked = false;
	#wake: () => void = () => {};
	#owed = false;

	constructor(read: () => Promise<void>, ms: number, signal: AbortSignal, went: (problem: Problem) => void) {
		this.#read = read;
		this.#ms = ms;
		this.#signal = signal;
		this.#went = went;
	}

	/** Asks without waiting out the time since the last read. */
	askNow(): void {
		this.ask();
		this.#wake();
	}

	askOwed(): void {
		if (this.#owed) this.ask();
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
				this.#owed = false;
				this.#went("none");
			} catch (error) {
				// Refused or not as expected, it will be so again: until the run changes or someone asks.
				this.#owed = isAway(error);
				if (++failures <= 3) this.#asked = true;
				else this.#went(problemOf(error));
			}
			await sleep(this.#ms * 2 ** Math.max(0, Math.min(failures, 3) - 1), this.#signal, (wake) => {
				this.#wake = wake;
			});
		}
		this.#running = false;
	}
}

/** Two runs side by side, or one that waits for a second; `whole` unless something is missing because the backend was away. */
async function readComparison(
	address: string,
	chosen: readonly Run[],
	logOf: (run: Run) => EventLog,
	retryMs: number,
	signal: AbortSignal,
) {
	let whole = true;
	const runs: Compared[] = [];
	for (const run of chosen) {
		try {
			runs.push(await readCompared(address, run, logOf(run), retryMs, signal));
		} catch (error) {
			if (isAway(error)) whole = false;
			runs.push({ run, problem: problemOf(error), seconds: null, measures: null, picture: null });
		}
	}
	const [before, after] = chosen;
	let changes: ConfigChange[] | null = null;
	if (before !== undefined && after !== undefined) {
		try {
			const configs = [await readConfig(address, before, signal), await readConfig(address, after, signal)] as const;
			changes = configChanges(...configs) ?? null;
		} catch (error) {
			if (isAway(error)) whole = false;
		}
	}
	const comparison: Comparison = { state: "ready", runs, changes };
	return { comparison, whole };
}

async function readCompared(
	address: string,
	run: Run,
	eventLog: EventLog,
	retryMs: number,
	signal: AbortSignal,
): Promise<Compared> {
	const { phases } = await readStatus(address, run, signal);
	const files = await readFiles(address, run, signal);
	const log = eventsOf(await eventLog.read(signal));
	const { measures } = await readMeasures(address, run, files, log, isOver(run.status), retryMs, signal);
	return {
		...{ run, problem: "none", seconds: secondsOf(phases), measures },
		picture: pictureOf(run, files, run.modified),
		report: reportOf(run, files, run.modified),
	};
}

const delayOf = ({ retryMs }: Pace, failures: number): number => retryMs[Math.min(failures, retryMs.length - 1)]!;
