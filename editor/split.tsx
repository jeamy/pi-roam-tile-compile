// The line that parts two pictures lying over each other, and what stands on its two sides. It is drawn over the visible
// part of the picture, in the screen's pixels: however far the picture is zoomed or moved, it stays in reach.
import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import styles from "./editor.module.css";
import type { Place, Size } from "./place.ts";
import { useEditorWords } from "./words.ts";

/** The other picture, left of the line, and what the two sides are called. */
export type Split = {
	readonly url: string;
	readonly left: string;
	readonly right: string;
	/** Where it lies under the picture, in the picture's pixels, and its own size in them; else it is as large. */
	readonly lies?: { readonly place: Place; readonly size: Size } | undefined;
	/** It is shown over all of the picture, without a line. */
	readonly isWhole?: boolean;
};
/** The visible part of the picture within the stage, in the screen's pixels. */
export type Extent = {
	readonly left: number;
	readonly right: number;
	readonly top: number;
	readonly bottom: number;
};

const STEP = 0.02;
const LEAP = 0.1;

/** Whether a side of `width` pixels has room for its name. */
const hasRoom = (width: number, name: string) => width > name.length * 9 + 48;

export function SplitLine(props: {
	readonly split: Split;
	readonly extent: Extent;
	/** Where the line is, as a share of the visible width. */
	readonly at: number;
	readonly onAt: (at: number) => void;
}) {
	const { split, extent, at, onAt } = props;
	const e = useEditorWords();
	const { left, right, top, bottom } = extent;
	const wide = right - left;
	const x = left + at * wide;
	/** How far beside the line it was taken: it doesn't jump to the pointer. */
	const held = useRef<{ readonly pointer: number; readonly beside: number } | undefined>(undefined);
	const put = (to: number) => onAt(Math.max(0, Math.min(1, to)));

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		// The picture below would take it for its own.
		event.stopPropagation();
		if (event.button !== 0 || held.current !== undefined) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		held.current = { pointer: event.pointerId, beside: event.clientX - x };
	};
	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		if (held.current?.pointer !== event.pointerId) return;
		event.stopPropagation();
		if (wide > 0) put((event.clientX - held.current.beside - left) / wide);
	};
	const letGo = (event: PointerEvent<HTMLDivElement>) => {
		if (held.current?.pointer === event.pointerId) held.current = undefined;
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const by = event.shiftKey ? LEAP : STEP;
		const to = {
			...{ ArrowLeft: at - by, ArrowDown: at - by, ArrowRight: at + by, ArrowUp: at + by },
			...{ PageDown: at - LEAP, PageUp: at + LEAP, Home: 0, End: 1 },
		}[event.key];
		if (to === undefined) return;
		event.preventDefault();
		event.stopPropagation();
		put(to);
	};
	const share = Math.round(at * 100);
	return (
		<>
			{hasRoom(x - left, split.left) && (
				<span
					className={styles.sideName}
					data-side="left"
					style={{ left: left + 8, insetBlockStart: bottom - 8, transform: "translateY(-100%)" }}
				>
					{split.left}
				</span>
			)}
			{hasRoom(right - x, split.right) && (
				<span
					className={styles.sideName}
					data-side="right"
					style={{ left: right - 8, insetBlockStart: bottom - 8, transform: "translate(-100%, -100%)" }}
				>
					{split.right}
				</span>
			)}
			<div
				aria-label={e("splitLine")}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={share}
				aria-valuetext={e("splitAt", split.left, split.right, share)}
				className={styles.splitLine}
				data-split-line=""
				onKeyDown={onKeyDown}
				onLostPointerCapture={letGo}
				onPointerCancel={letGo}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={letGo}
				role="slider"
				style={{ left: x, insetBlockStart: top, blockSize: bottom - top }}
				tabIndex={0}
			>
				<span className={styles.splitGrip}>
					<svg aria-hidden="true" viewBox="0 0 20 20">
						<path d="M7 5 2.5 10 7 15M13 5l4.5 5L13 15" />
					</svg>
				</span>
			</div>
		</>
	);
}
