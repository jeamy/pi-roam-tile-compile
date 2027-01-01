// What this page shares with every other one: the backend's values with their versions, kept here as they are there,
// and what the backend can do. One socket tells of every change and that the backend lives.
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "../backend/parse.ts";
import { backendUrl, placed, socketAt } from "./place.ts";

/** The sign of life comes every 5 s; without one for this long the connection is dead, whatever it says. */
const SILENT_MS = 15_000;
const ASK_MS = 15_000;
/** Without a sign of life for this long the connection is made anew as somebody comes back to the page. */
const MISSED_MS = 6000;

/** What a page needs of the backend to change anything: without all of it it only reads. */
const NEEDED = ["state_v4", "orders", "ws_ui_events"];

export type Cell = { readonly version: number; readonly value: unknown };
const NOTHING: Cell = { version: 0, value: null };

/** Why a value isn't saved. */
export class NotSaved extends Error {
	readonly why: "readOnly" | "tooLarge" | "away" | "busy";
	constructor(why: NotSaved["why"]) {
		super(`the value is not saved: ${why}`);
		this.why = why;
	}
}

export class Backend {
	readonly #cells = new Map<string, Cell>();
	readonly #listeners = new Set<() => void>();
	readonly #orders = new Set<() => void>();
	#features: ReadonlySet<string> = new Set();
	#ownMachine = false;
	#started = "";
	/** Whether what is held may miss something: all is read anew before it is followed on. */
	#isStale = false;
	#seq = 0;
	/** By the clock: what a browser counts by itself may stand still while the device sleeps. */
	#beat = 0;
	/** Counts the connections begun: only the last one's goes on. */
	#turn = 0;
	#socket: WebSocket | undefined;
	#tries = 0;

	/** Whether this page may change anything there. */
	get writes(): boolean {
		return NEEDED.every((one) => this.#features.has(one));
	}
	/** What this device is called where others see what it did. */
	get device(): string {
		const named = ["iPhone", "iPad", "Android", "Windows", "Macintosh", "Linux"];
		return named.find((one) => navigator.userAgent.includes(one)) ?? "Web";
	}
	/** Whether the page is on the backend's own machine. */
	get ownMachine(): boolean {
		return this.#ownMachine;
	}
	/** Whether the backend gave a sign of life lately; one that gives none is taken to live. */
	get isAlive(): boolean {
		return !this.#features.has("ws_ui_events") || Date.now() - this.#beat < SILENT_MS;
	}

	/** Reads what there is, and follows it from then on. Throws while the backend is away. */
	async open(): Promise<void> {
		await this.#read();
		this.#follow();
	}
	/**
	 * Somebody came back to the page, or the network did: unless the connection told that it lives, all is read anew over
	 * another one, at once. Resolves once the backend answered; false when a later call took over.
	 */
	async wake(isLost: boolean): Promise<boolean> {
		if (!isLost && this.#socket !== undefined && Date.now() - this.#beat < MISSED_MS) return true;
		const before = this.#socket;
		this.#socket = undefined;
		before?.close();
		this.#isStale = true;
		this.#tries = 0;
		return this.#connect();
	}

	get(name: string): Cell {
		return this.#cells.get(name) ?? NOTHING;
	}
	/** The names there are that begin with `start`. */
	names(start: string): string[] {
		return [...this.#cells.keys()].filter((name) => name.startsWith(start));
	}
	/** Calls `changed` after any value did. */
	watch(changed: () => void): () => void {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	}
	/** Calls `changed` after any order did. */
	watchOrders(changed: () => void): () => void {
		this.#orders.add(changed);
		return () => this.#orders.delete(changed);
	}

	/**
	 * Writes `value` in the place of version `base`, null removing it. Answers the value there is then: another one when
	 * somebody was first.
	 */
	async put(name: string, base: number, value: unknown): Promise<{ readonly saved: boolean; readonly now: Cell }> {
		if (!this.writes) throw new NotSaved("readOnly");
		const body = JSON.stringify({ base_version: base, value, by: this.device });
		for (let tries = 0; ; tries++) {
			let status: number;
			let said: Fields;
			try {
				const answer = await this.#ask(`/api/app/state/v4/${name}`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body,
				});
				status = answer.status;
				said = fieldsAt(await answer.json());
			} catch {
				// The same content again does no harm: the backend answers what it has.
				if (tries >= 2) throw new NotSaved("away");
				await new Promise((resolve) => setTimeout(resolve, 500 * (tries + 1)));
				continue;
			}
			if (status === 200) return { saved: true, now: this.#note(name, said) };
			const error = fieldsAt(said, "error");
			if (error.code === "STATE_CONFLICT") {
				return { saved: false, now: this.#note(name, fieldsAt(error.details, "current")) };
			}
			throw new NotSaved(error.code === "STATE_TOO_LARGE" ? "tooLarge" : "away");
		}
	}

	/** Replaces the value with what `act` makes of it, again when somebody was first. Undefined leaves it as it is. */
	async change(name: string, act: (now: unknown) => unknown): Promise<void> {
		for (let tries = 0; tries < 20; tries++) {
			const { version, value } = this.get(name);
			const next = act(value);
			if (next === undefined) return;
			if ((await this.put(name, version, next)).saved) return;
		}
		throw new NotSaved("busy");
	}

	/** Reads `names` anew: news of a change may still be on its way. Throws while the backend doesn't answer. */
	async renew(...names: readonly string[]): Promise<void> {
		if (!this.#features.has("state_v4")) return;
		await Promise.all(names.map(async (name) => this.#note(name, await this.#json(`/api/app/state/v4/${name}`))));
	}

	#note(name: string, said: Fields): Cell {
		const cell = { version: numberOf(said.version) ?? 0, value: said.value ?? null };
		const before = this.get(name);
		// An answer may come after the news of a later version: versions only grow.
		if (cell.version !== 0 && cell.version < before.version) return before;
		if (cell.version === 0) this.#cells.delete(name);
		else this.#cells.set(name, cell);
		if (cell.version !== before.version) this.#tell();
		return cell;
	}
	#tell(): void {
		for (const changed of [...this.#listeners]) changed();
	}
	#ask(path: string, init: RequestInit = {}): Promise<Response> {
		const late = AbortSignal.timeout(ASK_MS);
		return fetch(placed(backendUrl(path)), { redirect: "error", cache: "no-store", ...init, signal: late });
	}
	async #json(path: string): Promise<Fields> {
		const answer = await this.#ask(path);
		if (!answer.ok) throw new Error(`the backend answered ${answer.status}`);
		return fieldsAt(await answer.json());
	}

	/** `isOld`: whether a later read took this one's place, which then leaves all as it is. */
	async #read(isOld: () => boolean = () => false): Promise<void> {
		const constants = await this.#json("/api/app/constants");
		if (isOld()) return;
		this.#features = new Set(listOf(constants.api_features).map((one) => textOf(one, 80)));
		this.#ownMachine =
			typeof constants.own_machine === "boolean"
				? constants.own_machine
				: ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
		if (!this.#features.has("state_v4")) {
			this.#isStale = false;
			return;
		}
		const all = await this.#json("/api/app/state/v4");
		if (isOld()) return;
		this.#isStale = false;
		const values = fieldsAt(all.values);
		this.#started = textOf(all.backend_id, 200);
		this.#seq = numberOf(all.latest_seq) ?? 0;
		this.#cells.clear();
		for (const [name, one] of Object.entries(values)) {
			const { version, value } = fieldsAt(one);
			this.#cells.set(name, { version: numberOf(version) ?? 0, value: value ?? null });
		}
		this.#tell();
		for (const changed of [...this.#orders]) changed();
	}

	#follow(): void {
		if (!this.#features.has("ws_ui_events")) return;
		const socket = new WebSocket(socketAt(backendUrl(`/api/ws/system?events=1&after_seq=${this.#seq}`)));
		this.#socket = socket;
		let watchdog = setTimeout(() => this.#again(socket), SILENT_MS);
		socket.onmessage = ({ data }) => {
			if (this.#socket !== socket) return;
			let told: unknown;
			try {
				told = JSON.parse(String(data));
			} catch {
				return;
			}
			if (!isFields(told)) return;
			if (told.type === "system_heartbeat") {
				this.#beat = Date.now();
				this.#tries = 0;
				clearTimeout(watchdog);
				watchdog = setTimeout(() => this.#again(socket), SILENT_MS);
				const id = textOf(told.backend_id, 200);
				if (id !== "" && id !== this.#started) this.#reload(socket);
			} else if (told.type === "ui_events_gap") this.#reload(socket);
			else if (told.type === "ui_event") this.#hear(told);
		};
		socket.onclose = () => {
			clearTimeout(watchdog);
			this.#again(socket);
		};
	}

	#hear(told: Fields): void {
		this.#seq = Math.max(this.#seq, numberOf(told.seq) ?? 0);
		const { name, version } = fieldsAt(told.payload);
		if (told.event === "order.changed") for (const changed of [...this.#orders]) changed();
		if (told.event !== "app.state_v4.changed" || typeof name !== "string") return;
		const now = numberOf(version) ?? 0;
		// One that went is asked for as well: it may have come back by now.
		if (now === 0 ? this.get(name).version !== 0 : now > this.get(name).version) {
			void this.#json(`/api/app/state/v4/${name}`)
				.then((said) => this.#note(name, said))
				// The connection is gone then, and all is read again with the next one.
				.catch(() => this.#reload(this.#socket));
		}
	}

	/** Reads all anew, over a new connection. */
	#reload(socket: WebSocket | undefined): void {
		this.#isStale = true;
		if (socket !== undefined) this.#again(socket);
	}
	#again(socket: WebSocket): void {
		if (this.#socket !== socket) return;
		this.#socket = undefined;
		socket.close();
		const turn = this.#turn;
		void this.#rest().then(() => {
			if (turn === this.#turn) void this.#connect();
		});
	}
	/** Waits before the next try, longer each time. */
	#rest(): Promise<void> {
		const wait = Math.min(15_000, 500 * 2 ** this.#tries++);
		return new Promise((done) => setTimeout(done, wait));
	}
	/** Reads what has to be, as often as it takes, and follows from then on. */
	async #connect(): Promise<boolean> {
		const turn = ++this.#turn;
		const isOld = () => turn !== this.#turn;
		while (this.#isStale) {
			try {
				await this.#read(isOld);
			} catch {
				if (!isOld()) await this.#rest();
			}
			if (isOld()) return false;
		}
		this.#follow();
		return true;
	}
}

/** The one backend of this page. */
export const backend = new Backend();
