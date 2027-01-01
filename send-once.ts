// What starts or ends a computation is sent once in the whole Pi, however many tables, people and presses ask for it:
// one after the other, never again when no answer came, and not by anyone else while an earlier one may still begin.
import { BackendFailure } from "./backend/failure.ts";
import { listOf, textOf } from "./backend/parse.ts";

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
	// Said of an order before it is carried out, or of who sent it.
	...["PLAN_CHANGED", "ORDER_CLAIMED", "ORDER_NOT_RECORDED", "ORDER_HISTORY_DAMAGED", "READ_ONLY"],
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
