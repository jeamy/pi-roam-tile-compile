// The table on a tablet: the canvas stays, and the open step stands beside it, or as a sheet over its lower part that is
// pulled up by its head.
import { type PointerEvent, type ReactNode, useRef, useState } from "react";
import type { Shown } from "../table-route.ts";
import { Sign } from "./icons.tsx";
import styles from "./mobile.module.css";
import { type Step, StepBody, StepHead } from "./phone.tsx";
import { useMobileWords } from "./words.ts";

/** The sheet's heights as shares of the table, and below which share it goes when it is let go. */
const HALF = 0.55;
const WHOLE = 1;
const GONE = 0.3;
/** From here on letting go opens it whole. */
const MOST = 0.75;
const STEP = 0.1;

export function Tablet(props: {
	readonly as: "side" | "sheet";
	readonly shown: Shown;
	readonly step: Step | undefined;
	readonly stage: ReactNode;
	readonly onClose: () => void;
}) {
	const { as, shown, step, stage, onClose } = props;
	// Kept from step to step: whoever pulled it up wants it so.
	const [share, setShare] = useState(HALF);
	return (
		<div className={styles.tablet} data-as={as}>
			<div className={styles.board}>{stage}</div>
			{step !== undefined &&
				(as === "side" ? (
					<main className={styles.side} data-large={shown} data-step-as="side" key={shown}>
						<StepHead after={<Close onClose={onClose} />} state={step.state} title={step.title} />
						<StepBody step={step} />
					</main>
				) : (
					<Sheet key={shown} onClose={onClose} onShare={setShare} share={share} shown={shown} step={step} />
				))}
		</div>
	);
}

function Close({ onClose }: { readonly onClose: () => void }) {
	const m = useMobileWords();
	return (
		<button aria-label={m("close")} className={styles.sign} data-step-close="" onClick={onClose} type="button">
			<Sign of="close" />
		</button>
	);
}

function Sheet(props: {
	readonly shown: Shown;
	readonly step: Step;
	readonly share: number;
	readonly onShare: (share: number) => void;
	readonly onClose: () => void;
}) {
	const { shown, step, share, onShare, onClose } = props;
	const m = useMobileWords();
	const sheet = useRef<HTMLElement>(null);
	const [pulled, setPulled] = useState<number>();
	const held = useRef<{ readonly pointer: number; readonly y: number; readonly share: number } | undefined>(undefined);
	const now = pulled ?? share;
	const isWhole = now >= MOST;
	const settle = (to: number) => {
		setPulled(undefined);
		if (to < GONE) onClose();
		else onShare(to < MOST ? HALF : WHOLE);
	};
	const onPointerDown = (event: PointerEvent<HTMLElement>) => {
		const isOnButton = (event.target as Element).closest("button") !== null;
		if (event.button !== 0 || held.current !== undefined || isOnButton) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		held.current = { pointer: event.pointerId, y: event.clientY, share };
	};
	const onPointerMove = (event: PointerEvent<HTMLElement>) => {
		const from = held.current;
		const room = sheet.current?.parentElement?.clientHeight ?? 0;
		if (from?.pointer !== event.pointerId || room === 0) return;
		setPulled(Math.max(0.1, Math.min(WHOLE, from.share + (from.y - event.clientY) / room)));
	};
	const letGo = (event: PointerEvent<HTMLElement>) => {
		if (held.current?.pointer !== event.pointerId) return;
		held.current = undefined;
		if (pulled !== undefined) settle(pulled);
	};
	return (
		<main
			className={styles.sheet}
			data-large={shown}
			data-pulled={pulled === undefined ? undefined : ""}
			data-step-as="sheet"
			ref={sheet}
			style={{ blockSize: `${now * 100}%` }}
		>
			<div
				className={styles.pull}
				data-pull=""
				onLostPointerCapture={letGo}
				onPointerCancel={letGo}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={letGo}
			>
				<div
					aria-label={m("pull")}
					aria-orientation="vertical"
					aria-valuemax={100}
					aria-valuemin={0}
					aria-valuenow={Math.round(now * 100)}
					className={styles.grip}
					onKeyDown={(event) => {
						const by = { ArrowUp: STEP, ArrowDown: -STEP }[event.key];
						if (by === undefined) return;
						event.preventDefault();
						settle(by > 0 ? WHOLE : isWhole ? HALF : 0);
					}}
					role="slider"
					tabIndex={0}
				/>
				<StepHead
					after={
						<>
							<button
								aria-label={m(isWhole ? "smaller" : "larger")}
								className={styles.sign}
								data-step-size=""
								onClick={() => onShare(isWhole ? HALF : WHOLE)}
								type="button"
							>
								<Sign of={isWhole ? "smaller" : "larger"} />
							</button>
							<Close onClose={onClose} />
						</>
					}
					state={step.state}
					title={step.title}
				/>
			</div>
			<StepBody step={step} />
		</main>
	);
}
