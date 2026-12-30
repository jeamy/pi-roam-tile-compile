import type { Problem } from "../contract.ts";

/** Why the backend's answer can't be used, as the table shows it. */
export class BackendFailure extends Error {
	readonly problem: Exclude<Problem, "none">;
	/** What a backend that refused said: its HTTP status, its code (`CONFIG_SOURCE_CHANGED`) and its words. */
	readonly answer: { readonly status: number; readonly code: string; readonly words: string } | undefined;
	constructor(problem: Exclude<Problem, "none">, message: string, answer?: BackendFailure["answer"]) {
		super(`tile-compile: ${message}`);
		this.problem = problem;
		this.answer = answer;
	}
}

/** Whether `error` says that the backend is away or slow: nothing about what was asked, and worth another try. */
export const isAway = (error: unknown): boolean => ["unreachable", "timeout"].includes(problemOf(error));

export const problemOf = (error: unknown): Exclude<Problem, "none"> =>
	error instanceof BackendFailure ? error.problem : "unreachable";
