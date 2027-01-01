// The table's stored values: each is a value of the backend's that every page shares. Where this page may not write,
// its own view, which is the arrangement and the runs it shows, is kept in this browser alone.
import type { Self } from "@earendil-works/chord";
import { backend, NotSaved } from "./backend.ts";

type Options<T> = {
	readonly version: number;
	readonly empty: T;
	readonly migrate?: (old: unknown, from: number) => T;
};
type Stored = { readonly v: number; readonly value: unknown };

/** What is a reader's own view: nothing of it reaches the backend's work. */
const VIEW = new Set(["layout", "touch-layouts", "choice"]);

const ownKey = (name: string) => `tile-compile.${name}`;
function ownOf(name: string): unknown {
	try {
		return JSON.parse(localStorage.getItem(ownKey(name)) ?? "null");
	} catch {
		return null;
	}
}
const isOwn = (short: string) => VIEW.has(short) && !backend.writes;
/** Called after a value of this browser's own changed. */
const changed = new Set<() => void>();

export function storedValue<T>(short: string, { version, empty, migrate }: Options<T>) {
	const name = `table.${short}`;
	const read = (raw: unknown): T => {
		const { v, value } = (raw ?? {}) as Partial<Stored>;
		if (v === undefined) return empty;
		if (v === version) return value as T;
		// One of a newer page is left alone: this one shows what it begins with, and can't write.
		if (v > version || migrate === undefined) return empty;
		return migrate(value, v);
	};
	const raw = () => (isOwn(short) ? ownOf(name) : backend.get(name).value);
	let turn: Promise<unknown> = Promise.resolve();

	async function update(act: (now: T) => T): Promise<null> {
		const next = (now: unknown): Stored => {
			if (((now ?? {}) as Partial<Stored>).v! > version) throw new NotSaved("busy");
			// A copy: `act` may change what it is given.
			return { v: version, value: act(structuredClone(read(now))) };
		};
		if (isOwn(short)) {
			try {
				localStorage.setItem(ownKey(name), JSON.stringify(next(ownOf(name))));
			} catch {
				// Full, or forbidden: then it is for this moment alone.
			}
			for (const tell of [...changed]) tell();
		} else await backend.change(name, next);
		return null;
	}

	return {
		name,
		at(self: Self) {
			let last = JSON.stringify(raw());
			const value = self.writable<T>(read(raw()));
			const look = () => {
				const now = raw();
				const text = JSON.stringify(now);
				if (text === last) return;
				last = text;
				value.set(read(now));
			};
			self.open(
				async () => {
					const stops = [backend.watch(look), () => changed.delete(look)];
					changed.add(look);
					// It may have changed between the declaration and now.
					look();
					return stops;
				},
				(stops) => {
					for (const stop of stops) stop();
				},
			);
			return {
				value,
				/** One after the other, each on what the one before left. */
				update(act: (now: T) => T): Promise<null> {
					const mine = turn.catch(() => {}).then(() => update(act));
					turn = mine;
					return mine;
				},
			};
		},
	};
}
