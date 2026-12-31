// A single call of the backend's AI, as `backend/http.ts` makes the others: with a time and a size limit, never
// followed elsewhere, and never sent twice. It knows the errors of these routes and answers without a body.
import { BackendFailure } from "../backend/failure.ts";
import { type Fields, fieldsAt, isFields, textOf } from "../backend/parse.ts";
import { plain } from "../backend/plain.ts";

const MIB = 1024 * 1024;
const ERROR_BYTES = 64 * 1024;

export type Call = {
	readonly method?: "GET" | "POST" | "PUT" | "DELETE";
	readonly body?: Fields;
	readonly ms?: number;
	readonly bytes?: number;
	/** Something in the body that no error may say back, not even a part of it. */
	readonly secret?: string;
};

/** What `address/path` answers, undefined for an answer without a body. */
export async function ask(address: string, path: string, signal: AbortSignal, call: Call = {}): Promise<unknown> {
	const { method = "GET", body, ms = 20_000, bytes = 2 * MIB, secret = "" } = call;
	const late = AbortSignal.timeout(ms);
	let answer: Response;
	let text: string;
	try {
		answer = await fetch(new URL(path, address), {
			method,
			redirect: "error",
			...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
			signal: AbortSignal.any([signal, late]),
		});
		text = await bounded(answer, answer.ok ? bytes : ERROR_BYTES);
	} catch (error) {
		if (error instanceof BackendFailure || signal.aborted) throw error;
		if (late.aborted) throw new BackendFailure("timeout", `no answer within ${ms} ms`);
		const { cause } = error as { cause?: { code?: string } };
		const unsent = cause?.code === "ECONNREFUSED";
		throw new BackendFailure("unreachable", "the backend can't be reached", undefined, { unsent });
	}
	const said = jsonOf(text);
	if (!answer.ok) {
		// The AI's routes say `{ error: { code, message } }`, the learning archive's `{ code, message }`.
		const named = fieldsAt(said, "error");
		const fields = Object.keys(named).length > 0 ? named : fieldsAt(said);
		// Taken out of the whole text, before it is made plain or shortened: a part of it would no longer be found.
		const safe = (value: unknown) => {
			const all = textOf(value, ERROR_BYTES);
			return secret === "" ? all : all.replaceAll(secret, "…");
		};
		throw new BackendFailure("refused", `the backend answered ${answer.status}`, {
			status: answer.status,
			code: safe(fields.code).slice(0, 80),
			words: plain(safe(fields.message)).slice(0, 600),
		});
	}
	if (text === "") return undefined;
	if (said === undefined) throw bad(path);
	return said;
}

/** As `ask`, for an answer that has to be an object. */
export async function askFields(address: string, path: string, signal: AbortSignal, call?: Call): Promise<Fields> {
	const answer = await ask(address, path, signal, call);
	if (!isFields(answer)) throw bad(path);
	return answer;
}

const bad = (path: string) =>
	new BackendFailure("badAnswer", `the backend's answer for ${path.split("?")[0]} is not as expected`);

function jsonOf(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

async function bounded(answer: Response, most: number): Promise<string> {
	const chunks: Uint8Array[] = [];
	let size = 0;
	// Leaving the loop by a throw cancels the stream.
	for await (const chunk of answer.body ?? []) {
		size += chunk.byteLength;
		if (size > most) throw new BackendFailure("tooLarge", `an answer is larger than ${most} bytes`);
		chunks.push(chunk);
	}
	return new TextDecoder().decode(Buffer.concat(chunks));
}
