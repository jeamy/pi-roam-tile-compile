// The config the AI's card brings along for the look it opened: read once as the look opens, and again when that failed.
import { useEffect, useEffectEvent, useState } from "react";
import type { RunRef } from "../contract.ts";
import { useAction } from "../shell/page.ts";
import type { Arranger } from "../table-view.tsx";
import type { Carried } from "./acting.ts";

/** `text`: undefined while it isn't there. `isMissing`: it has to be, before anything is planned. */
export function useCardConfig(
	carried: Carried | undefined,
	run: RunRef | null,
	arrange: Arranger,
	tried: number,
	onText: (text: string) => void,
): { readonly text: string | undefined; readonly isMissing: boolean; readonly error: string | undefined } {
	const reading = useAction(arrange);
	const [text, setText] = useState<string>();
	const isMissing = carried?.want.own !== undefined && text === undefined;
	const read = useEffectEvent(async (isOld: () => boolean) => {
		if (carried === undefined) return;
		const result = await reading.overlap((ctx) => arrange.cardConfig({ card: carried.card, run }, ctx));
		if (isOld() || result.kind !== "done") return;
		setText(result.value);
		onText(result.value);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a try is another ask
	useEffect(() => {
		if (!isMissing) return;
		let old = false;
		void read(() => old);
		return () => {
			old = true;
		};
	}, [isMissing, tried]);
	return { text, isMissing, error: isMissing ? reading.error : undefined };
}
