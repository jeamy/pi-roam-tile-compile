// The parameters of a config, read from the backend's schema as it is now: nothing here knows how many there are or
// what they are called. Shared by the server, which checks with it, and the page, which draws with it.
import { arr, bool, nul, num, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

const MaybeNumber = union([num(), nul()]);

/** A parameter: a leaf of the schema. `fallback` (its default) and `choices` hold values as JSON. */
export const Param = obj({
	path: str(),
	type: oneOf("boolean", "integer", "number", "string", "array", "other"),
	fallback: str(),
	choices: arr(str()),
	min: MaybeNumber,
	max: MaybeNumber,
	/** Whether the bound itself is not allowed. */
	above: bool(),
	below: bool(),
	pattern: str(),
	/** A list's own bounds. */
	minItems: MaybeNumber,
	maxItems: MaybeNumber,
	itemsAreNumbers: bool(),
	/** The schema's own words: what is shown where the backend has no help text. */
	description: str(),
});
export type Param = Static<typeof Param>;

type Fields = Readonly<Record<string, unknown>>;
const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const numberOf = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const textOf = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

const TYPES = ["boolean", "integer", "number", "string", "array"] as const;
/** More than any config has: a schema that says otherwise is none. */
const MOST = 5000;

/** The parameters of `schema` in its order, or none when it is no schema. */
export function paramsOf(schema: unknown): Param[] {
	const params: Param[] = [];
	const walk = (node: Fields, path: readonly string[]) => {
		if (!isFields(node.properties) || path.length > 12) return;
		for (const [key, child] of Object.entries(node.properties)) {
			// A key with a dot in it could not be told from a path.
			if (!isFields(child) || key.includes(".") || params.length >= MOST) continue;
			const at = [...path, key];
			if (isFields(child.properties) && Object.keys(child.properties).length > 0) walk(child, at);
			else params.push(paramOf(at.join("."), child));
		}
	};
	if (isFields(schema)) walk(schema, []);
	return params;
}

function paramOf(path: string, node: Fields): Param {
	const above = numberOf(node.exclusiveMinimum);
	const below = numberOf(node.exclusiveMaximum);
	return {
		path,
		type: TYPES.find((type) => type === node.type) ?? "other",
		fallback: JSON.stringify(node.default ?? null),
		choices: Array.isArray(node.enum) ? node.enum.map((choice) => JSON.stringify(choice)) : [],
		min: above ?? numberOf(node.minimum),
		max: below ?? numberOf(node.maximum),
		above: above !== null,
		below: below !== null,
		pattern: textOf(node.pattern, 300),
		minItems: numberOf(node.minItems),
		maxItems: numberOf(node.maxItems),
		itemsAreNumbers: isFields(node.items) && (node.items.type === "number" || node.items.type === "integer"),
		description: textOf(node.description, 4000),
	};
}
