// The backend's config as the desk works on it: its parameters, read once per connection, and the file, asked for again
// and again, so that a save by someone else shows early. It keeps nothing and changes nothing.

import { hashOf, type Preset, readCurrent, readParams, readPresets } from "./backend/config.ts";
import { problemOf } from "./backend/failure.ts";
import type { Param } from "./config/catalog.ts";
import type { Basis, Ground } from "./config/draft.ts";
import type { Problem } from "./contract.ts";
import { sleep } from "./sleep.ts";

export type Known = {
	readonly state: "reading" | "ready" | "failed";
	readonly problem: Problem;
	/** Undefined until all of it was read once; it stays while the backend is away. */
	readonly ground: (Ground & { readonly list: readonly Param[]; readonly stamp: string }) | undefined;
	readonly presets: readonly Preset[];
};
export const NOTHING_KNOWN: Known = { state: "reading", problem: "none", ground: undefined, presets: [] };

export type ConfigPace = { readonly readMs: number; readonly retryMs: number };
// Each read starts a short process at the backend.
const PACE: ConfigPace = { readMs: 20_000, retryMs: 5000 };

export class ConfigWatch {
	known: Known = NOTHING_KNOWN;
	readonly #tell: (known: Known) => void;
	readonly #pace: ConfigPace;
	#address: string | undefined;
	#life: AbortController | undefined;
	#wake: () => void = () => {};

	constructor(tell: (known: Known) => void, pace: ConfigPace = PACE) {
		this.#tell = tell;
		this.#pace = pace;
	}

	setAddress(address: string | undefined): void {
		if (address === this.#address && this.#life !== undefined) return;
		this.stop();
		this.#address = address;
		this.#set(NOTHING_KNOWN);
		if (address === undefined) {
			this.#set({ ...NOTHING_KNOWN, state: "failed", problem: "badDefault" });
			return;
		}
		this.#life = new AbortController();
		void this.#watch(address, this.#life.signal);
	}

	retry(): void {
		this.#wake();
	}

	stop(): void {
		this.#life?.abort();
		this.#life = undefined;
	}

	/** Reads the file now, and answers what the draft is worked on with; rejects when the backend is away. */
	async refresh(signal: AbortSignal): Promise<NonNullable<Known["ground"]>> {
		const address = this.#address;
		const life = this.#life?.signal;
		const { ground } = this.known;
		if (address === undefined || life === undefined || ground === undefined) {
			throw new Error("tile-compile: the config has not been read yet");
		}
		return this.#took(ground, await readCurrent(address, AbortSignal.any([signal, life])));
	}

	async #watch(address: string, signal: AbortSignal): Promise<void> {
		let fresh = false;
		while (!signal.aborted) {
			try {
				let { ground } = this.known;
				if (ground === undefined || !fresh) {
					// Its parameters change with the backend's version: read again after it was away.
					const list = await readParams(address, signal);
					const current = await readCurrent(address, signal);
					const params = new Map(list.map((param) => [param.path, param]));
					ground = { list, params, current, stamp: hashOf(JSON.stringify(list)).slice(7, 23) };
					const presets = await readPresets(address, signal).catch(() => []);
					if (signal.aborted) return;
					this.#set({ state: "ready", problem: "none", ground, presets });
					fresh = true;
				} else this.#took(ground, await readCurrent(address, signal));
			} catch (error) {
				if (signal.aborted) return;
				fresh = false;
				this.#set({ ...this.known, state: "failed", problem: problemOf(error) });
			}
			await sleep(fresh ? this.#pace.readMs : this.#pace.retryMs, signal, (wake) => {
				this.#wake = wake;
			});
		}
	}

	#took(ground: NonNullable<Known["ground"]>, current: Basis): NonNullable<Known["ground"]> {
		const same = current.sha === ground.current.sha;
		const next = same ? ground : { ...ground, current };
		if (!same || this.known.state !== "ready")
			this.#set({ ...this.known, state: "ready", problem: "none", ground: next });
		return next;
	}

	#set(known: Known): void {
		this.known = known;
		this.#tell(known);
	}
}
