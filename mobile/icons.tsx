// The few signs of the phone's bar and the steps' heads, drawn here so that both shells have the same.
import type { Group } from "./steps.ts";

const SIGNS = {
	home: "M4 5h6v6H4zM14 5h6v4h-6zM14 13h6v6h-6zM4 15h6v4H4z",
	prepare: "M4 7h9M17 7h3M15 5v4M4 12h3M11 12h9M9 10v4M4 17h9M17 17h3M15 15v4",
	run: "M7 5l11 7-11 7z",
	result: "M4 5v14h16M7 15l4-5 3 3 5-6",
	ai: "M5 5h14v10h-8l-4 4v-4H5z",
	back: "M15 5l-7 7 7 7",
	forward: "M9 5l7 7-7 7",
	close: "M6 6l12 12M18 6L6 18",
	larger: "M6 14l6-6 6 6",
	smaller: "M6 10l6 6 6-6",
	undo: "M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3",
	redo: "M15 6l5 5-5 5M20 11H10a5 5 0 0 0 0 10h3",
} as const satisfies Readonly<
	Record<Group | "home" | "back" | "forward" | "close" | "larger" | "smaller" | "undo" | "redo", string>
>;

export const Sign = ({ of }: { readonly of: keyof typeof SIGNS }) => (
	<svg aria-hidden="true" data-sign={of} fill="none" height="22" stroke="currentColor" viewBox="0 0 24 24" width="22">
		<path d={SIGNS[of]} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
	</svg>
);
