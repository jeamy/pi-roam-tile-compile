// A tool under a finger: what it needs, one part at a time, then all of it in short before it is started. Nothing is sent
// on the way, and the start still shows the order itself and asks.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Foot } from "../mobile/foot.tsx";
import styles from "./tools.module.css";
import { useToolWords } from "./words.ts";

export type Part = {
	readonly id: string;
	readonly title: string;
	/** In the list of the parts: whether it has what it needs. */
	readonly isSet: boolean;
	readonly body: ReactNode;
};

export function Steps({ parts, first = 0 }: { readonly parts: readonly Part[]; readonly first?: number }) {
	const w = useToolWords();
	const [id, setId] = useState(parts[first]?.id);
	const top = useRef<HTMLOListElement>(null);
	const at = Math.max(
		0,
		parts.findIndex((part) => part.id === id),
	);
	const now = parts[at]!;
	const isMoved = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs as another part is opened
	useEffect(() => {
		if (!isMoved.current) return;
		const list = top.current;
		list?.scrollIntoView({ block: "nearest" });
		list?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
	}, [id]);
	const go = (to: number) => {
		isMoved.current = true;
		setId(parts[to]?.id);
	};
	return (
		<>
			<div className={styles.wizard} data-tool-step={now.id}>
				<ol aria-label={w("toolSteps")} className={styles.parts} ref={top}>
					{parts.map((part, n) => (
						<li key={part.id}>
							<button
								aria-current={n === at ? "step" : undefined}
								data-set={part.isSet ? "" : undefined}
								data-tool-part={part.id}
								onClick={() => go(n)}
								type="button"
							>
								<b>{n + 1}</b> {part.title}
							</button>
						</li>
					))}
				</ol>
				{now.body}
			</div>
			<Foot>
				<button data-tool-back="" disabled={at === 0} onClick={() => go(at - 1)} type="button">
					{w("stepBack")}
				</button>
				{at < parts.length - 1 && (
					<button className={styles.on} data-tool-next="" onClick={() => go(at + 1)} type="button">
						{w("stepOn", parts[at + 1]!.title)}
					</button>
				)}
			</Foot>
		</>
	);
}
