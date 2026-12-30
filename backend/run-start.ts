// What only the start and the end in a run's event log tell: the lights it was started with, and how long it took.
import { fieldsAt, textOf } from "./parse.ts";

/**
 * How many seconds a run took from its start to its end. Null while it goes on, when `events` begin after its start, and
 * for a run someone resumed: a resume logs no start, so the time between its parts can't be told from the parts.
 */
export function tookOf(events: readonly unknown[]): number | null {
	const all = events.map((item) => fieldsAt(item));
	const [start, ...starts] = all.filter(({ type }) => type === "run_start" || type === "resume_start");
	const [end, ...ends] = all.filter(({ type }) => type === "run_end");
	if (start === undefined || end === undefined || starts.length > 0 || ends.length > 0) return null;
	if (textOf(end.resume_from) !== "") return null;
	const took = (Date.parse(textOf(end.ts)) - Date.parse(textOf(start.ts))) / 1000;
	return took >= 0 ? took : null;
}

/** The lights' folder a run was started with, `""` when `events` don't tell. */
export function inputOf(events: readonly unknown[]): string {
	const start = events.map((item) => fieldsAt(item)).find((event) => event.type === "run_start");
	return textOf(start?.input_dir, 4096).replace(/(?<=.)\/+$/, "");
}
