// What starts or ends a computation is sent once in the whole Pi, however many tables, people and presses ask for it:
// one after the other, never again when no answer came, and not by anyone else while an earlier one may still begin.
import {
	bool,
	type Context,
	type FacetHost,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	type Reference,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { BackendFailure } from "./backend/failure.ts";
import { listOf, textOf } from "./backend/parse.ts";
import { tileCompilePlugin } from "./plugin.ts";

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
const Held = map(Hold);

/** What is held, by a run's folder or `startOf`: one stored value of the whole Pi. */
const Kept = tileCompilePlugin.document("holds", {
	schema: Held,
	version: 1,
	persist: true,
	initial: () => ({}),
	checkpointWhen: () => true,
});

/** The Pi's one store of what is held. Server code only: it checks no caller. */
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

export function serveHolds(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Holds, (_params, self) => {
		const kept = self.document(Kept);
		const change = (ctx: Context, act: (held: Record<string, Hold>) => void) =>
			self.tx(async (tx) => {
				act(await tx.draft(kept));
				return null;
			}, ctx);
		return {
			all: (ctx) =>
				self.tx(async (tx) => JSON.parse(JSON.stringify(await tx.draft(kept))) as Record<string, Hold>, ctx),
			mark: ({ what, address, at, run, computes }, ctx) =>
				change(ctx, (held) => {
					held[what] = { address, at, lostAt: "", run, computes };
				}),
			lose: ({ what, when }, ctx) =>
				change(ctx, (held) => {
					const one = held[what];
					if (one === undefined || (one.lostAt !== "" && when === "")) return;
					held[what] = { ...one, lostAt: when || new Date().toISOString() };
				}),
			close: ({ what, at }, ctx) =>
				change(ctx, (held) => {
					if (at === "" || held[what]?.at === at) delete held[what];
				}),
		};
	});
}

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

/** Names of the machine the Pi runs on, as one. */
const HERE = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** `address` as one backend's, however it is written: for keys alone, not to connect to. */
export function backendOf(address: string): string {
	const url = URL.parse(address);
	if (url === null) return address;
	// The parser lowers the case and drops a standard port.
	const host = url.hostname.replace(/\.$/, "");
	url.hostname = HERE.has(host) ? "localhost" : host;
	return url.origin;
}
/** What a new run without an answer is open by: no table knows its folder yet. */
export const startOf = (address: string): string => `start ${backendOf(address)}`;

export type Sent<T> =
	| { readonly kind: "done"; readonly value: T }
	/** `words`: the backend's, `""` when nobody took the connection. `busy`: see `busyOf`. */
	| { readonly kind: "refused"; readonly words: string; readonly busy?: Busy }
	/** Nobody knows whether it was carried out: it is looked for, and not sent again. */
	| { readonly kind: "unclear" };

/**
 * The run's folder is worked in: `stopping` while a stopped run's process has not ended, `deleting` while it goes.
 * `recent`: its log grew a short while ago and has no end, so a container or another machine may compute it; `someRun`: a
 * runner computes one of the runs beside it, and nobody can tell which.
 * `twoFolders`: the run's id is that of two, and the backend doesn't take one of them for the one meant.
 */
export type Busy = "active" | "stopping" | "deleting" | "recent" | "someRun" | "twoFolders";
const REASONS: Readonly<Record<string, Busy>> = {
	being_deleted: "deleting",
	job_stopping: "stopping",
	log_recent: "recent",
	process_unknown_run: "someRun",
};
/** What a backend's word for what keeps a run's folder busy stands for. */
export const busyBy = (reason: string): Busy => (Object.hasOwn(REASONS, reason) ? REASONS[reason]! : "active");
/** A backend that guards its folders says so with 409 `RUN_ACTIVE`; nothing was carried out then. */
export function busyOf(error: unknown): Busy | undefined {
	const answer = error instanceof BackendFailure ? error.answer : undefined;
	if (answer?.code === "RUN_ID_AMBIGUOUS") return "twoFolders";
	if (answer?.code !== "RUN_ACTIVE") return undefined;
	return busyBy(answer.reason ?? "");
}

/** The folders a run's id stands for, as a backend names them that was asked by the id alone; `""` without any. */
export const foldersOf = (error: unknown): string =>
	busyOf(error) === "twoFolders" && error instanceof BackendFailure
		? listOf(error.answer?.details?.run_dirs)
				.map((one) => textOf(one, 1024))
				.filter(Boolean)
				.join(", ")
		: "";

/**
 * The codes a deletion is refused with before anything is removed (`runs_routes.cpp`). A deletion that breaks off
 * half-way is answered without one, so for a deletion these alone are a no: `sendOnce(…, NOTHING_DELETED)`.
 */
export const NOTHING_DELETED: readonly string[] = [
	"RUN_ACTIVE",
	"MOUNT_INSIDE_RUN",
	"RUN_DIR_IS_LINK",
	"RAW_SOURCE_INSIDE_RUN",
	"LEARNING_SNAPSHOT_INCOMPLETE",
	"LEARNING_SNAPSHOT_FAILED",
	"RUN_IDENTITY_CONFLICT",
	"RUN_ID_ALIAS_CONFLICT",
	"RUN_ID_AMBIGUOUS",
	"PATH_NOT_ALLOWED",
];

/**
 * Sends once. Only an answer that says no, or a connection nobody took, is a no. `onlyCodes`: for what may be half done
 * when it fails, the codes that say nothing was done; every other answer leaves it unclear.
 */
export async function sendOnce<T>(send: () => Promise<T>, onlyCodes?: readonly string[]): Promise<Sent<T>> {
	try {
		return { kind: "done", value: await send() };
	} catch (error) {
		if (!(error instanceof BackendFailure)) return { kind: "unclear" };
		const { answer, unsent } = error;
		if (unsent) return { kind: "refused", words: "" };
		// A failure of the backend's own with a code is one it handled: it starts nothing after it.
		const isNo =
			answer !== undefined &&
			(onlyCodes === undefined
				? // `INTERNAL_ERROR` is what the backend calls a failure it didn't name: it may have begun something.
					answer.status < 500 || !["", "INTERNAL_ERROR"].includes(answer.code)
				: onlyCodes.includes(answer.code));
		if (isNo) {
			const busy = busyOf(error);
			const words = foldersOf(error) || answer.words || answer.code || String(answer.status);
			return { kind: "refused", words, ...(busy === undefined ? {} : { busy }) };
		}
		return { kind: "unclear" };
	}
}
