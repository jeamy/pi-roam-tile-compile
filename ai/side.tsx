// The AI's talk beside the view it is about: at a desk in a column of its own, on a phone or tablet as a page over it.
import { Button } from "@earendil-works/elanor-react";
import type { TableId } from "../contract.ts";
import { Full } from "../mobile/full.tsx";
import styles from "./side.module.css";
import { useAiWords } from "./state.tsx";
import { TalkPart } from "./tile.tsx";

export function SideChat({ table, isDesk, onClose }: { table: TableId; isDesk: boolean; onClose: () => void }) {
	const a = useAiWords();
	const talk = (
		<div className={styles.talk} data-ai-side="">
			<TalkPart isNarrow table={table} />
		</div>
	);
	if (!isDesk) {
		return (
			<Full onClose={onClose} title={a("chat")}>
				{talk}
			</Full>
		);
	}
	return (
		<aside aria-label={a("chat")} className={styles.side}>
			<header>
				<h2>{a("chat")}</h2>
				<Button data-ai-side-close="" density="compact" hierarchy="tertiary" onClick={onClose}>
					{a("chatClose")}
				</Button>
			</header>
			{talk}
		</aside>
	);
}
