// The card a look was opened from, over a reload of the page: without it what is sent then would leave the card open. Only
// this tab keeps it, and the server reads the card anew before anything is sent.
import { useCallback, useState } from "react";
import type { TableId } from "../contract.ts";
import type { Carried } from "./acting.ts";

const nameOf = (table: TableId) => `tile-compile.card.${table}`;

function kept(table: TableId): Carried | undefined {
	try {
		// Cast: written below alone, by this page.
		const one = JSON.parse(sessionStorage.getItem(nameOf(table)) ?? "null") as Carried | null;
		return one?.want?.kind === "resume" || one?.want?.kind === "start" ? one : undefined;
	} catch {
		return undefined;
	}
}

export function useCarried(table: TableId) {
	const [carried, setCarried] = useState(() => kept(table));
	const carry = useCallback(
		(next: Carried | undefined) => {
			setCarried(next);
			try {
				if (next === undefined) sessionStorage.removeItem(nameOf(table));
				else sessionStorage.setItem(nameOf(table), JSON.stringify(next));
			} catch {
				// Without a place to keep it, a reload forgets it.
			}
		},
		[table],
	);
	return [carried, carry] as const;
}
