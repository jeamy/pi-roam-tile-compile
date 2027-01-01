// The run's place in every menu: in the colour of the run's wires, with a dot for how it stands, and how far it is while
// it is computed.
import type { ReactNode } from "react";
import { useWords } from "../words.ts";
import type { Dot } from "./next.ts";
import styles from "./run-mark.module.css";

/** `part`: how much of it is computed, undefined while it isn't. */
export type RunStand = { readonly dot: Dot; readonly part: number | undefined };

/** Its class for the button it is in. */
export const runMark = styles.mark;

export function RunMark({ run: { dot, part }, children }: { readonly run: RunStand; readonly children: ReactNode }) {
	const t = useWords();
	return (
		<>
			<i aria-hidden="true" className={styles.dot} data-run-dot={dot} />
			{children}
			{part !== undefined && (
				<>
					{" "}
					<span className={styles.part} data-run-part="">
						{t("percent", part)}
					</span>
					<i aria-hidden="true" className={styles.strip} style={{ inlineSize: `${part * 100}%` }} />
				</>
			)}
		</>
	);
}
