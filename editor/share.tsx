// How much of a step the picture takes where a finger works it: below it, or beside it on a page that lies, the rest is
// scrolled. The edge between the two is pulled, or pressed to go from one size to the other.
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from "react";
import { useKept } from "../mobile/shape.ts";
import styles from "./editor.module.css";
import { useEditorWords } from "./words.ts";

type Share = { readonly tall: number; readonly wide: number };
const USUAL: Share = { tall: 0.46, wide: 0.54 };
const LARGE: Share = { tall: 0.74, wide: 0.74 };
const [LEAST, MOST] = [0.2, 0.8];
/** So far, in pixels, a finger may slip and still press. */
const SLIPS = 8;

const within = (share: unknown, usual: number): number =>
	typeof share === "number" && share >= LEAST && share <= MOST ? share : usual;
function shareOf(stored: unknown): Share {
	const { tall, wide } = (typeof stored === "object" && stored !== null ? stored : {}) as Partial<Share>;
	return { tall: within(tall, USUAL.tall), wide: within(wide, USUAL.wide) };
}

/** The step's two sizes as it is laid out with them, and the edge to put between its parts. */
export function useShare(): { readonly style: CSSProperties; readonly edge: ReactNode } {
	const e = useEditorWords();
	const [share, keep] = useKept("picture-share", shareOf);
	const pull = useRef<{ readonly from: number; readonly x: number; readonly y: number; moved: boolean }>(undefined);
	/** Which way the step lies, and the room it shares out. */
	const roomOf = (edge: HTMLElement) => {
		const { width, height } = edge.parentElement!.getBoundingClientRect();
		const lies = getComputedStyle(edge.parentElement!).flexDirection === "row";
		return { side: lies ? ("wide" as const) : ("tall" as const), room: Math.max(1, lies ? width : height) };
	};
	const put = (side: keyof Share, to: number) =>
		keep({ ...share, [side]: Math.round(Math.max(LEAST, Math.min(MOST, to)) * 1000) / 1000 });
	const turn = (side: keyof Share) => put(side, share[side] > USUAL[side] + 0.05 ? USUAL[side] : LARGE[side]);
	const onPointerDown = (event: PointerEvent<HTMLElement>) => {
		if (event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		const { side } = roomOf(event.currentTarget);
		pull.current = { from: share[side], x: event.clientX, y: event.clientY, moved: false };
	};
	const onPointerMove = (event: PointerEvent<HTMLElement>) => {
		if (pull.current === undefined) return;
		const { side, room } = roomOf(event.currentTarget);
		const by = side === "wide" ? event.clientX - pull.current.x : event.clientY - pull.current.y;
		if (!pull.current.moved && Math.abs(by) < SLIPS) return;
		pull.current.moved = true;
		put(side, pull.current.from + by / room);
	};
	const onPointerUp = (event: PointerEvent<HTMLElement>) => {
		if (pull.current?.moved === false) turn(roomOf(event.currentTarget).side);
		pull.current = undefined;
	};
	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		const { side } = roomOf(event.currentTarget);
		const by = { ArrowUp: -0.04, ArrowLeft: -0.04, ArrowDown: 0.04, ArrowRight: 0.04 }[event.key];
		if (by !== undefined) put(side, share[side] + by);
		else if (event.key === "Enter" || event.key === " ") turn(side);
		else return;
		event.preventDefault();
	};
	return {
		// Cast: React's styles know no variables.
		style: { "--tall": share.tall, "--wide": share.wide } as CSSProperties,
		edge: (
			<div
				aria-label={e("pictureShare")}
				aria-valuemax={MOST * 100}
				aria-valuemin={LEAST * 100}
				aria-valuenow={Math.round(share.tall * 100)}
				className={styles.edge}
				data-picture-edge=""
				onKeyDown={onKeyDown}
				onPointerCancel={() => {
					pull.current = undefined;
				}}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={onPointerUp}
				role="slider"
				tabIndex={0}
			/>
		),
	};
}
