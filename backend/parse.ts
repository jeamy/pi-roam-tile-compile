// Reading JSON nobody checked: each helper answers what it was asked for, or that it isn't there.

export type Fields = Readonly<Record<string, unknown>>;

const NONE: Fields = {};

export const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The object at `path` below `value`, empty when there is none. */
export function fieldsAt(value: unknown, ...path: readonly string[]): Fields {
	let at = value;
	for (const key of path) at = isFields(at) && Object.hasOwn(at, key) ? at[key] : undefined;
	return isFields(at) ? at : NONE;
}

export const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

export const numberOf = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null;

/** A measure that can't be 0 or less: such a value says that nothing was measured. */
export const positiveOf = (value: unknown): number | null => {
	const number = numberOf(value);
	return number !== null && number > 0 ? number : null;
};

/** A text of at most `max` characters, `""` for anything else. */
export const textOf = (value: unknown, max = 500): string => (typeof value === "string" ? value.slice(0, max) : "");

/** The phase an event of the runner names: `phase_name`, or `phase` where that isn't the phase's number. */
export const phaseOf = (event: Fields): string => textOf(event.phase_name, 80) || textOf(event.phase, 80);
