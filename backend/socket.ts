// The run's WebSocket: the backend's one source of a run's status and phases that takes the run's folder and writes
// nothing (`http.ts` says why `/status` isn't used).

import { WebSocket } from "@earendil-works/pi-roam/v1/server";
import type { Phase, RunRef } from "../contract.ts";
import { BackendFailure } from "./failure.ts";
import { idSegment } from "./http.ts";
import { fieldsAt, isFields, listOf, numberOf, positiveOf, textOf } from "./parse.ts";
import { brokenOff, orderPhases } from "./phases.ts";

/** A status holds the run's last 200 events. */
const MESSAGE_BYTES = 8 * 1024 * 1024;
const OPEN_MS = 10_000;
/** The backend tells the status as soon as it is asked: without one by then, something is wrong. */
const FIRST_MS = 30_000;

export type RunStatus = {
	readonly status: string;
	readonly phase: string;
	/** Why it failed, `""` when the backend says nothing. */
	readonly reason: string;
	readonly progress: number;
	readonly phases: readonly Phase[];
	/** What makes the backend call it running, in its own word; `""` where it doesn't say. */
	readonly activity: string;
};

const OVER = new Set(["completed", "failed", "cancelled", "aborted", "stopped", "error", "unknown"]);
/** Whether a run in `status` goes on no more, unless someone resumes it. `unknown`: as far as a list can tell. */
export const isOver = (status: string): boolean => OVER.has(status);

export type Heard = {
	/** The run's status, at first and at each change. */
	readonly status: (status: RunStatus) => void;
	/** Something else happened: the log has a new line. */
	readonly event: () => void;
};

/**
 * Follows `run` until `signal` ends or the connection does. Resolves when `signal` ended it; rejects with a
 * `BackendFailure` otherwise. The connection is closed either way. It is pinged every `pingMs`: one that went dead tells nothing by
 * itself.
 */
export function followRun(
	address: string,
	run: RunRef,
	heard: Heard,
	pingMs: number,
	signal: AbortSignal,
): Promise<void> {
	return new Promise((resolve, reject) => {
		const url = new URL(`/api/ws/runs/${idSegment(run.id)}?${new URLSearchParams({ run_dir: run.dir })}`, address);
		url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
		const socket = new WebSocket(url, {
			maxPayload: MESSAGE_BYTES,
			handshakeTimeout: OPEN_MS,
			followRedirects: false,
			perMessageDeflate: false,
		});
		let over = false;
		const end = (failure?: BackendFailure) => {
			if (over) return;
			over = true;
			clearTimeout(first);
			clearInterval(beat);
			signal.removeEventListener("abort", stop);
			// Closing says goodbye; a backend that doesn't answer it is cut off.
			if (socket.readyState === WebSocket.OPEN) {
				socket.close();
				const cut = setTimeout(() => socket.terminate(), 2000);
				socket.once("close", () => clearTimeout(cut));
			} else socket.terminate();
			if (failure === undefined) resolve();
			else reject(failure);
		};
		const stop = () => end();
		const first = setTimeout(() => end(new BackendFailure("timeout", "the run's status did not come")), FIRST_MS);
		let answered = true;
		const beat = setInterval(() => {
			if (socket.readyState !== WebSocket.OPEN) return;
			if (!answered) return end(new BackendFailure("timeout", "the run's connection went dead"));
			answered = false;
			socket.ping();
		}, pingMs);
		socket.on("pong", () => {
			answered = true;
		});
		// Kept for the socket's whole life: an error after the end must not go unheard.
		socket.on("error", (error) =>
			end(
				(error as { code?: string }).code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
					? new BackendFailure("tooLarge", "a status is too large")
					: new BackendFailure("unreachable", "the run's connection failed"),
			),
		);
		socket.on("close", () => end(new BackendFailure("unreachable", "the run's connection closed")));
		socket.on("message", (data) => {
			if (over) return;
			let message: unknown;
			try {
				message = JSON.parse(String(data));
			} catch {
				return end(new BackendFailure("badAnswer", "a message of the run is no JSON"));
			}
			if (!isFields(message)) return end(new BackendFailure("badAnswer", "a message of the run is no object"));
			if (message.type === "run_stream_error")
				return end(new BackendFailure("refused", "the backend can't read the run"));
			if (message.type !== "run_status") return heard.event();
			const payload = message.payload;
			if (!isFields(payload) || !Array.isArray(payload.phases) || typeof payload.status !== "string") {
				return end(new BackendFailure("badAnswer", "a run's status is not as expected"));
			}
			// The backend falls back to a run of the same id elsewhere. Showing that one would be a lie.
			const dir = textOf(payload.run_dir, 4096);
			if (dir !== "" && dir !== run.dir) {
				return end(new BackendFailure("otherFolder", "the backend answered for a run in another folder"));
			}
			clearTimeout(first);
			heard.status(statusOf(payload));
		});
		if (signal.aborted) return stop();
		signal.addEventListener("abort", stop, { once: true });
	});
}

/** The run's status now, with a connection of its own that ends with the first answer. */
export async function readStatus(address: string, run: RunRef, signal: AbortSignal): Promise<RunStatus> {
	const done = new AbortController();
	let read: RunStatus | undefined;
	const heard: Heard = {
		status: (status) => {
			read ??= status;
			done.abort();
		},
		event: () => {},
	};
	await followRun(address, run, heard, FIRST_MS, AbortSignal.any([signal, done.signal]));
	if (read === undefined) throw new BackendFailure("unreachable", "the read was given up");
	return read;
}

/** The payload's status. A phase the backend leaves running in a run that is over broke off with it. */
function statusOf(payload: Readonly<Record<string, unknown>>): RunStatus {
	const runStatus = textOf(payload.status, 40).toLowerCase() || "unknown";
	const phases = listOf(payload.phases).flatMap((item): Phase[] => {
		const phase = fieldsAt(item);
		const name = textOf(phase.phase, 80);
		if (name === "") return [];
		const status = textOf(phase.status, 40).toLowerCase() || "pending";
		const seconds = numberOf(phase.duration_s);
		return [{ name, status, progress: share(phase.pct), seconds: seconds !== null && seconds >= 0 ? seconds : null }];
	});
	const ordered = orderPhases(phases, listOf(payload.events));
	return {
		status: runStatus,
		phase: textOf(payload.current_phase, 80),
		reason: textOf(payload.error, 600).trim(),
		progress: share(payload.progress),
		activity: textOf(payload.activity, 40),
		// The backend calls a run completed as PCC ends: what runs after it goes on.
		phases: isOver(runStatus) && !["unknown", "completed"].includes(runStatus) ? brokenOff(ordered) : ordered,
	};
}

/** The status of a run that is written to though the backend found no process of it. */
export function revived(status: RunStatus): RunStatus {
	if (status.status === "unknown") return status;
	const phases = status.phases.map((phase) => (phase.status === "aborted" ? { ...phase, status: "running" } : phase));
	const phase = phases.findLast(({ status }) => status === "running")?.name ?? "";
	return { ...status, status: "running", reason: "", phase, phases };
}

const share = (value: unknown): number => Math.min(1, positiveOf(value) ?? 0);
