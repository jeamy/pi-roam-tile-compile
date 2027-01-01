// A parameter's value: read from what a person typed, and checked against the schema's bounds. The server and the page
// use the same rules, so the page can say at once what the server would refuse.
import type { Param } from "./catalog.ts";

/** `json`: the value, to compare by; `source`: how it is written in the file, as typed where that is a number. */
export type Written = { readonly json: string; readonly source: string };
export type Refusal =
	| { readonly kind: "number" | "integer" | "boolean" | "list" | "control" }
	| { readonly kind: "ambiguous" | "choice" | "pattern" | "range" | "items"; readonly allowed: string };
export type Read = { readonly ok: true; readonly value: Written } | { readonly ok: false; readonly why: Refusal };

const no = (why: Refusal): Read => ({ ok: false, why });
const yes = (value: unknown, source = JSON.stringify(value)): Read => ({
	ok: true,
	value: { json: JSON.stringify(value), source },
});

/** A number as YAML and people write it: `5`, `5.0`, `1e-2`, `.5`. */
const NUMBER = /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/;
/** One group of thousands or three decimals: `1,000`, `12,500`, `1.000`. `2.125` is how the file writes decimals. */
const AMBIGUOUS = /^[-+]?[1-9]\d{0,2}(,\d{3}|\.000)$/;
/** A text's or a list's, in characters. */
export const LONGEST = 4000;

/** `typed` as a value of `param`, or why it is none. A list is JSON (`[-3, 3]`). */
export function readValue(param: Param, typed: string): Read {
	const text = typed.trim();
	switch (param.type) {
		case "boolean":
			return text === "true" || text === "false" ? yes(text === "true") : no({ kind: "boolean" });
		case "integer": {
			// No separators at all: `1.000` is a thousand to one person and one to another.
			const value = Number(text);
			if (!/^[-+]?\d+$/.test(text) || !Number.isSafeInteger(value)) return no({ kind: "integer" });
			return outside(param, value) ? no({ kind: "range", allowed: rangeOf(param) }) : yes(value, String(value));
		}
		case "number": {
			if (AMBIGUOUS.test(text)) {
				const readings = [Number(text.replace(",", ".")), Number(text.replace(/[.,]/, ""))];
				return no({ kind: "ambiguous", allowed: readings.join(" / ") });
			}
			// A decimal comma, where nothing else can be meant.
			const plain = /^[-+]?\d+,\d+$/.test(text) ? text.replace(",", ".") : text;
			const value = Number(plain);
			if (!NUMBER.test(plain) || !Number.isFinite(value)) return no({ kind: param.type });
			if (outside(param, value)) return no({ kind: "range", allowed: rangeOf(param) });
			return yes(value, plain.replace(/^\+/, ""));
		}
		case "string": {
			// biome-ignore lint/suspicious/noControlCharactersInRegex: those are what is looked for
			if (typed.length > LONGEST || /[\u0000-\u001f\u007f]/.test(typed)) return no({ kind: "control" });
			if (param.choices.length > 0 && !param.choices.includes(JSON.stringify(typed))) {
				return no({
					kind: "choice",
					allowed: param.choices.map((choice) => String(JSON.parse(choice))).join(", "),
				});
			}
			if (param.pattern !== "" && !matches(param.pattern, typed))
				return no({ kind: "pattern", allowed: param.pattern });
			return yes(typed);
		}
		default: {
			let value: unknown;
			try {
				value = JSON.parse(text);
			} catch {
				return no({ kind: "list" });
			}
			if (text.length > LONGEST || (param.type === "array" && !Array.isArray(value))) return no({ kind: "list" });
			if (Array.isArray(value)) {
				const { minItems, maxItems } = param;
				if ((minItems !== null && value.length < minItems) || (maxItems !== null && value.length > maxItems)) {
					return no({ kind: "items", allowed: [minItems ?? 0, maxItems ?? "∞"].join("–") });
				}
				if (param.itemsAreNumbers && !value.every((item) => typeof item === "number"))
					return no({ kind: "number" });
			}
			return yes(value);
		}
	}
}

/** The value a person sees and types for `json`: a text without quotes, everything else as it is. */
export function typedOf(json: string): string {
	const value: unknown = JSON.parse(json);
	return typeof value === "string" ? value : json;
}

const outside = ({ min, max, above, below }: Param, value: number) =>
	(min !== null && (above ? value <= min : value < min)) || (max !== null && (below ? value >= max : value > max));

/** What a number may be: `> 0`, `≥ 0, ≤ 1`, `""` without bounds. */
export function rangeOf({ min, max, above, below }: Param): string {
	return [min === null ? "" : `${above ? ">" : "≥"} ${min}`, max === null ? "" : `${below ? "<" : "≤"} ${max}`]
		.filter(Boolean)
		.join(", ");
}

/** The schema's own pattern. One no expression can be made of is left to the backend's check. */
function matches(pattern: string, text: string): boolean {
	try {
		return new RegExp(pattern).test(text);
	} catch {
		return true;
	}
}
