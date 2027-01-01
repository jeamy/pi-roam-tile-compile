// What was sent and may still begin: held past a restart, and one begin after the other. Who keeps the holds is the
// shell's (`shell/orders.ts`).
import { tileCompilePlugin } from "./plugin.ts";
import { backendOf, startOf } from "./send-once.ts";
import { bool, type Context, map, method, obj, type Reference, type Static, str } from "./shell/objects.ts";

const turns = new Map<string, Promise<unknown>>();
/**
 * Runs `act` once all that was asked for before under the same name is done. `start` is every computation's begin, and
 * whatever must not run beside one, such as a deletion.
 */
export function inTurn<T>(name: "start" | "stop", act: () => Promise<T>): Promise<T> {
	const turn = (turns.get(name) ?? Promise.resolve()).then(act);
	turns.set(
		name,
		turn.catch(() => {}),
	);
	return turn;
}

/** For how long after the answer stayed out it is looked for, before a person may free what is held. */
export const LOST_MS = 600_000;

/** Something that was sent and may still begin. */
const Hold = obj({
	address: str(),
	/** When it was sent; who sent it knows its own by this. */
	at: str(),
	/** Since when its answer is missing, `""` while it may still come. */
	lostAt: str(),
	/** The run it is about, `""` when that wasn't noted. */
	run: str(),
	/** Whether it computes: a deletion doesn't. */
	computes: bool(),
});
export type Hold = Static<typeof Hold>;
export const Held = map(Hold);

/** The one store of what is held, by a run's folder or `startOf`. Server code only: it checks no caller. */
export const Holds = tileCompilePlugin.local("holds-store", {
	version: 1,
	params: {},
	members: {
		all: method(undefined, Held),
		mark: method(obj({ what: str(), address: str(), at: str(), run: str(), computes: bool() })),
		/** `when` replaces the time already noted; without it the first one stays. */
		lose: method(obj({ what: str(), when: str() })),
		/** `at`: only the hold of that time, not one that came since; `""` for whichever is there. */
		close: method(obj({ what: str(), at: str() })),
	},
});

/** What this very process is sending: its answer may still come. */
const flying = new Set<string>();

/**
 * What may still begin. It holds past a restart and without an open table, until the backend tells what became of it or
 * a person who saw what is known frees it: time alone frees nothing.
 */
export function keeperOf(holds: Reference<typeof Holds>) {
	const openOf = async (what: string, ctx: Context): Promise<Hold | undefined> => (await holds.all(ctx))[what];
	const lost = async (what: string, ctx: Context, when = ""): Promise<void> => {
		flying.delete(what);
		await holds.lose({ what, when }, ctx);
	};
	return {
		openOf,
		/** Notes that no answer came; `when` counts once given, else the first time. */
		lost,
		/** The runs' folders and starts that are held at `address`, the oldest first. Other holds have names of their own. */
		openAt: async (address: string, ctx: Context) =>
			Object.entries(await holds.all(ctx))
				.map(([what, hold]) => ({ what, ...hold }))
				.filter(({ what }) => what === startOf(address) || /^(\/|[A-Za-z]:|\\\\)/.test(what))
				.filter((hold) => hold.address !== "" && backendOf(hold.address) === backendOf(address))
				.sort((a, b) => (a.at < b.at ? -1 : 1)),
		isOpen: async (what: string, ctx: Context) => (await openOf(what, ctx)) !== undefined,
		/** Holds `what`, a run's folder or `startOf`, before it is sent. */
		mark: async (
			what: string,
			ctx: Context,
			{ address = "", at = new Date().toISOString(), run = "", computes = true } = {},
		) => {
			await holds.mark({ what, address, at, run, computes }, ctx);
			flying.add(what);
		},
		/** Frees it; with `at` only the one of that time. */
		close: async (what: string, ctx: Context, at = "") => {
			if (at === "" || (await openOf(what, ctx))?.at === at) flying.delete(what);
			await holds.close({ what, at }, ctx);
		},
		/** Whether it was sent from here and its answer is still waited for. */
		isFlying: (what: string): boolean => flying.has(what),
		/** Whether what is held was looked for long enough to be left to a person. Starts the time where none runs. */
		isLate: async (what: string, ctx: Context): Promise<boolean> => {
			if (flying.has(what)) return false;
			await lost(what, ctx);
			const open = await openOf(what, ctx);
			return open !== undefined && Date.now() - Date.parse(open.lostAt) > LOST_MS;
		},
	};
}
