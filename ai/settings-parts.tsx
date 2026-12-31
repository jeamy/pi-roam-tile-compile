// What the parts of the AI's settings share.
import type { ReactNode } from "react";
import desk from "../tiles/desk.module.css";
import type { Change, Settings } from "./model.ts";

export type Save = (change: Change) => Promise<boolean>;
export type PartProps = { readonly settings: Settings; readonly save: Save };

export function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className={desk.pane}>
			<h3>{title}</h3>
			{children}
		</section>
	);
}

/** A number typed with a point or a comma, null for nothing, undefined for no number. */
export function numberFrom(typed: string): number | null | undefined {
	const text = typed.trim().replace(",", ".");
	if (text === "") return null;
	return /^\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
}
