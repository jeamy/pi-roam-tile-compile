// One computation at a time at each backend, whoever asks: a preview takes its processor and its memory, and once begun it
// can't be ended. While one is computed, of each asker only the last question waits.
import { BackendFailure } from "../backend/failure.ts";

type Waiting = { readonly begin: () => void; readonly giveUp: () => void };
type Gate = { busy: boolean; readonly waiting: Map<string, Waiting> };
const gates = new Map<string, Gate>();

/** How long nothing else is asked after an answer didn't come: the backend may still be computing it. */
export const HOLD_MS = 60_000;

/**
 * Runs `compute` once the backend at `address` is free; undefined when a later one of the same `asker` took its place
 * before it began.
 */
export async function atGate<T>(
	address: string,
	asker: string,
	compute: () => Promise<T>,
	holdMs = HOLD_MS,
): Promise<T | undefined> {
	const gate = gates.get(address) ?? { busy: false, waiting: new Map() };
	gates.set(address, gate);
	if (gate.busy) {
		const begins = await new Promise<boolean>((resolve) => {
			gate.waiting.get(asker)?.giveUp();
			// Behind the others that wait: it is as new as its last question.
			gate.waiting.delete(asker);
			gate.waiting.set(asker, { begin: () => resolve(true), giveUp: () => resolve(false) });
		});
		if (!begins) return undefined;
	}
	gate.busy = true;
	const free = () => {
		const next = gate.waiting.entries().next().value;
		if (next === undefined) {
			gate.busy = false;
			return;
		}
		gate.waiting.delete(next[0]);
		// Stays busy: nobody may come between.
		next[1].begin();
	};
	try {
		const answer = await compute();
		free();
		return answer;
	} catch (error) {
		if (error instanceof BackendFailure && error.problem === "timeout") setTimeout(free, holdMs).unref();
		else free();
		throw error;
	}
}
