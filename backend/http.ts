// What the table reads from the backend over HTTP: one function per call, each with a time and a size limit, its answer
// checked here. There is no general proxy, and nothing here changes a run.
//
// `GET /api/runs/<id>/status` is left out on purpose: for a finished run the backend writes a file into the run's
// folder when it answers it. The run's WebSocket (`socket.ts`) tells the same status and phases, and writes nothing.

import { base64url, joined } from "../bytes.ts";
import type { Run, RunRef } from "../contract.ts";
import { pictureType } from "../picture-sizes.ts";
import { request } from "../shell/http.ts";
import { BackendFailure } from "./failure.ts";
import { type Fields, fieldsAt, isFields, listOf, numberOf, textOf } from "./parse.ts";

const KIB = 1024;
export const MIB = 1024 * KIB;

export type Limits = { readonly ms: number; readonly bytes: number };
const LIST: Limits = { ms: 20_000, bytes: 2 * MIB };
const LOG: Limits = { ms: 20_000, bytes: 16 * MIB };
const FILES: Limits = { ms: 20_000, bytes: 16 * MIB };
// The backend sends a JSON file twice, parsed and as text.
const FILE: Limits = { ms: 30_000, bytes: 48 * MIB };
const CONFIG: Limits = { ms: 20_000, bytes: 2 * MIB };
// The report is one HTML file with its curves in it.
const REPORT: Limits = { ms: 60_000, bytes: 32 * MIB };
// It renders the picture from a FITS file of up to some hundred MiB.
const PICTURE: Limits = { ms: 90_000, bytes: 32 * MIB };

export type RunFile = { readonly path: string; readonly size: number };

/** The backend's runs, the newest first. */
export async function readRuns(address: string, signal: AbortSignal): Promise<Run[]> {
	const answer = await json(address, "/api/runs", LIST, signal);
	if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the list of runs");
	return answer.items.flatMap((item): Run[] => {
		if (!isFields(item)) return [];
		const id = textOf(item.run_id, 1024);
		const dir = textOf(item.path, 4096);
		if (id === "" || dir === "") return [];
		const status = textOf(item.status, 40).toLowerCase();
		const result = item.has_result_image;
		const origin = originOf(item.ki_herkunft);
		return [
			{
				...{ id, dir, name: textOf(item.name, 300) || id, status, modified: textOf(item.modified, 40) },
				...(typeof result === "boolean" ? { result } : {}),
				...(origin === undefined ? {} : { origin }),
			},
		];
	});
}

function originOf(value: unknown): Run["origin"] {
	if (!isFields(value)) return undefined;
	const actions = (Array.isArray(value.aktionen) ? value.aktionen.slice(-50) : []).filter(isFields).map((one) => ({
		what: textOf(one.aktion, 100),
		source: textOf(one.source, 10),
		at: textOf(one.zeit, 40),
	}));
	const source = textOf(value.source, 10);
	return source === "" && actions.length === 0 ? undefined : { source, actions };
}

/** The last `most` lines of the run's event log as they are; the last one may be half written. */
export async function readLines(address: string, run: RunRef, most: number, signal: AbortSignal): Promise<string[]> {
	const answer = await json(address, runPath(run, "logs", { tail: String(most) }), LOG, signal);
	if (!isFields(answer) || !Array.isArray(answer.lines)) throw bad("the log");
	return answer.lines.map(String);
}

/** The first events of the run's log, with its start. */
export async function readLogHead(address: string, run: RunRef, signal: AbortSignal): Promise<unknown[]> {
	const answer = await json(address, runPath(run, "logs", { head: "20" }), LOG, signal);
	if (!isFields(answer) || !Array.isArray(answer.lines)) throw bad("the log");
	return answer.lines.map(String).flatMap((line) => {
		try {
			return [JSON.parse(line) as unknown];
		} catch {
			return []; // a line being written
		}
	});
}

/** The files in the run's folder. */
export async function readFiles(address: string, run: RunRef, signal: AbortSignal): Promise<RunFile[]> {
	const answer = await json(address, runPath(run, "artifacts"), FILES, signal);
	if (!isFields(answer) || !Array.isArray(answer.items)) throw bad("the list of files");
	return listOf(answer.items).flatMap((item): RunFile[] => {
		if (!isFields(item)) return [];
		const path = textOf(item.path, 4096);
		return path === "" ? [] : [{ path, size: numberOf(item.size) ?? 0 }];
	});
}

/** A JSON file of the run. `path` is one of the plugin's own, never a page's. */
export async function readJsonFile(address: string, run: RunRef, path: string, signal: AbortSignal): Promise<unknown> {
	const answer = await json(address, runPath(run, "artifacts/view", { path }), FILE, signal);
	if (!isFields(answer) || answer.is_json !== true) throw bad(path);
	return answer.json;
}

/** The run's config, as YAML. */
export async function readConfig(address: string, run: RunRef, signal: AbortSignal): Promise<string> {
	const answer = await json(address, runPath(run, "config"), CONFIG, signal);
	if (!isFields(answer) || typeof answer.config !== "string") throw bad("the config");
	return answer.config;
}

/** A FITS file of the run as a picture the backend renders, its longest edge at most `edge`; 0 for all of it. */
export async function readPicture(
	address: string,
	run: RunRef,
	path: string,
	signal: AbortSignal,
	edge = 0,
): Promise<Uint8Array> {
	const query = { path, ...(edge > 0 ? { edge: String(edge) } : {}) };
	const bytes = await body(address, runPath(run, "image-preview", query), PICTURE, signal);
	if (pictureType(bytes) === undefined) throw bad("the picture");
	return bytes;
}

/** How large the picture of a FITS file of the run is; undefined from a backend that doesn't tell. */
export async function readPictureSize(address: string, run: RunRef, path: string, signal: AbortSignal) {
	const asked = runPath(run, "image-preview", { path, edge: "480" });
	const { bytes, headers } = await answerOf(address, asked, PICTURE, signal);
	let told: unknown;
	try {
		told = JSON.parse(headers.get("X-Preview") ?? "null");
	} catch {
		told = undefined;
	}
	const [width, height] = [numberOf(fieldsAt(told).full_width), numberOf(fieldsAt(told).full_height)];
	if (width !== null && height !== null) return { width, height };
	// One from before the sizes sends the whole picture, as a PNG that begins with its size.
	if (pictureType(bytes) !== "image/png" || bytes.length < 24) return undefined;
	const head = new DataView(bytes.buffer, bytes.byteOffset);
	return { width: head.getUint32(16), height: head.getUint32(20) };
}

/** A file of the run as it is. `path` is one the backend listed, never a page's. */
export const readReport = (address: string, run: RunRef, path: string, signal: AbortSignal): Promise<Uint8Array> =>
	body(address, runPath(run, `artifacts/raw/${path.split("/").map(encodeURIComponent).join("/")}`), REPORT, signal);

/**
 * A file of the run, read piece by piece as the backend sends it, so that one of any size passes through. Each call
 * answers the next `length` bytes, fewer only at the end. `path` is one the backend listed.
 */
export async function streamFile(address: string, run: RunRef, path: string, signal: AbortSignal) {
	const url = new URL(runPath(run, `artifacts/raw/${path.split("/").map(encodeURIComponent).join("/")}`), address);
	const answer = await fetch(url, { redirect: "error", signal });
	if (!answer.ok || answer.body === null) {
		await answer.body?.cancel();
		throw new BackendFailure("refused", `the backend answered ${answer.status}`);
	}
	const reader = answer.body.getReader();
	let rest: Uint8Array = new Uint8Array();
	return async (length: number): Promise<Uint8Array> => {
		const pieces = [rest];
		let size = rest.byteLength;
		while (size < length) {
			const { value } = await reader.read();
			if (value === undefined) break;
			pieces.push(value);
			size += value.byteLength;
		}
		const all = joined(pieces);
		rest = all.subarray(length);
		return all.subarray(0, length);
	};
}

/** A run's id in an address, in the backend's own encoding: an id may hold slashes. */
export const idSegment = (id: string): string => `b64_${base64url(id)}`;

export function runPath(run: RunRef, call: string, query: Readonly<Record<string, string>> = {}): string {
	return `/api/runs/${idSegment(run.id)}/${call}?${new URLSearchParams({ ...query, run_dir: run.dir })}`;
}

const bad = (what: string) => new BackendFailure("badAnswer", `the backend's answer for ${what} is not as expected`);

export async function json(
	address: string,
	path: string,
	limits: Limits,
	signal: AbortSignal,
	post?: Fields,
): Promise<unknown> {
	const bytes = await body(address, path, limits, signal, post);
	try {
		return JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		throw bad(path.split("?")[0]!);
	}
}

/**
 * The body of `GET address/path`, or of a `POST` of `post`, read up to `limits`; the read stops at the first byte too
 * many. Nothing is ever sent twice: a `POST` that broke off may have been carried out.
 */
async function body(...args: Parameters<typeof answerOf>): Promise<Uint8Array> {
	return (await answerOf(...args)).bytes;
}

/** The body of `GET address/path` as it is. */
export const getBytes = (address: string, path: string, limits: Limits, signal: AbortSignal): Promise<Uint8Array> =>
	body(address, path, limits, signal);

/** What a `POST` of `post` answers, with its headers. It is sent once. */
export const postBytes = (address: string, path: string, limits: Limits, signal: AbortSignal, post: Fields) =>
	answerOf(address, path, limits, signal, post);

async function answerOf(
	address: string,
	path: string,
	limits: Limits,
	signal: AbortSignal,
	post?: Fields,
): Promise<{ readonly bytes: Uint8Array; readonly headers: Headers }> {
	const late = AbortSignal.timeout(limits.ms);
	try {
		// Never followed elsewhere: only the address an owner set is asked.
		const init = { redirect: "error", signal: AbortSignal.any([signal, late]) } as const;
		const answer = await request(new URL(path, address), init, post);
		if (!answer.ok) {
			const said = await bounded(answer, 64 * KIB).catch(() => undefined);
			throw new BackendFailure("refused", `the backend answered ${answer.status}`, refusalOf(answer.status, said));
		}
		return { bytes: await bounded(answer, limits.bytes), headers: answer.headers };
	} catch (error) {
		if (error instanceof BackendFailure || signal.aborted) throw error;
		if (late.aborted) throw new BackendFailure("timeout", `no answer within ${limits.ms} ms`);
		const { cause } = error as { cause?: { code?: string } };
		const unsent = cause?.code === "ECONNREFUSED";
		throw new BackendFailure("unreachable", `${address} can't be reached`, undefined, { unsent });
	}
}

/** The whole body of `answer`, or a `tooLarge` past `most` bytes. */
export async function bounded(answer: Response, most: number): Promise<Uint8Array> {
	const chunks: Uint8Array[] = [];
	// Read by hand: not every browser walks a stream.
	const reader = answer.body?.getReader();
	if (reader === undefined) return joined(chunks);
	let size = 0;
	for (let read = await reader.read(); !read.done; read = await reader.read()) {
		size += read.value.byteLength;
		if (size > most) {
			void reader.cancel().catch(() => {});
			throw new BackendFailure("tooLarge", `an answer is larger than ${most} bytes`);
		}
		chunks.push(read.value);
	}
	return joined(chunks);
}

/**
 * What an error answer says. The routes below `/api/runs` nest it, `{ error: { code, message, details } }`
 * (`runs_routes.cpp`); the others have it flat, `{ code, message, details }`, or `{ error }` with the words alone.
 */
function refusalOf(status: number, body: Uint8Array | undefined) {
	let said: unknown;
	try {
		said = JSON.parse(new TextDecoder().decode(body));
	} catch {
		said = undefined;
	}
	const outer = isFields(said) ? said : {};
	const fields = isFields(outer.error) ? outer.error : outer;
	return {
		status,
		code: textOf(fields.code, 80),
		words: textOf(fields.message, 1200) || textOf(fields.error, 1200),
		reason: textOf(fieldsAt(fields.details).reason, 80),
		details: fieldsAt(fields.details),
	};
}
