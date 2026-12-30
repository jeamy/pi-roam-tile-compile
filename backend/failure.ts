import type { Problem } from "../contract.ts";

/** Why the backend's answer can't be used, as the table shows it. */
export class BackendFailure extends Error {
	readonly problem: Exclude<Problem, "none">;
	constructor(problem: Exclude<Problem, "none">, message: string) {
		super(`tile-compile: ${message}`);
		this.problem = problem;
	}
}

export const problemOf = (error: unknown): Exclude<Problem, "none"> =>
	error instanceof BackendFailure ? error.problem : "unreachable";
