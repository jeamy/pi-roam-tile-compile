// The run's WebSocket: the backend's one source of a run's status and phases that takes the run's folder and writes
// nothing (`http.ts` says why `/status` isn't used).

import { WebSocket } from "@earendil-works/pi-roam/v1/server";
import type { Phase, RunRef } from "../contract.ts";
import { BackendFailure } from "./failure.ts";
import { idSegment } from "./http.ts";
import { fieldsAt, isFields, listOf, numberOf, positiveOf, textOf } from "./parse.ts";
import { orderPhases } from "./phases.ts";

/** A status holds the run's last 200 events. */
const MESSAGE_BYTES = 8 * 1024 * 1024;
const OPEN_MS = 10_000;
/** The backend tells the status as soon as it is asked: without one by then, something is wrong. */
const FIRST_MS = 30_000;

export type RunStatus = {
	readonly status: string;
	readonly phase: string;
	readonly progress: number;
	readonly phases: readonly Phase[];
};

const OVER = new Set(["completed", "failed", "cancelled", "aborted", "stopped", "error", "unknown"]);
/** Whether a run in `status` goes on no more, unless someone resumes it. */
export const isOver = (status: string): boolean => OVER.has(status);

export type Heard = {
	/** The run's status, at first and at each change. */
	readonly status: (status: RunStatus) => void;
	/** Something else happened: the log has a new line. */
	readonly event: () => void;
};

/**
 * Follows `run` until `signal` ends or the connection does. Resolves when `signal` ended it; rejects with a
 * `BackendFailure` otherwise. The connection is closed either way.
 */
export function followRun(address: string, run: RunRef, heard: Heard, signal: AbortSignal): Promise<void> {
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
	await followRun(address, run, heard, AbortSignal.any([signal, done.signal]));
	if (read === undefined) throw new BackendFailure("unreachable", "the read was given up");
	return read;
}

/** The payload's status. A phase the backend leaves running in a run that is over broke off with it. */
function statusOf(payload: Readonly<Record<string, unknown>>): RunStatus {
	const runStatus = textOf(payload.status, 40).toLowerCase() || "unknown";
	const over = isOver(runStatus) && runStatus !== "unknown";
	const phases = listOf(payload.phases).flatMap((item): Phase[] => {
		const phase = fieldsAt(item);
		const name = textOf(phase.phase, 80);
		if (name === "") return [];
		const said = textOf(phase.status, 40).toLowerCase() || "pending";
		const status = over && said === "running" ? "aborted" : said;
		const seconds = numberOf(phase.duration_s);
		return [{ name, status, progress: share(phase.pct), seconds: seconds !== null && seconds >= 0 ? seconds : null }];
	});
	return {
		status: runStatus,
		phase: textOf(payload.current_phase, 80),
		progress: share(payload.progress),
		phases: orderPhases(phases, listOf(payload.events)),
	};
}

const share = (value: unknown): number => Math.min(1, positiveOf(value) ?? 0);
