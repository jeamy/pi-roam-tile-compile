// The wires: what flows from tile to tile, in the colour of what it is. A press on one tells what went over it last.
import { IconButton } from "@earendil-works/elanor-react";
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TileName } from "../contract.ts";
import { CloseIcon } from "../shell/page.ts";
import { useWords } from "../words.ts";
import { type Box, wire } from "./geometry.ts";
import styles from "./stage.module.css";

export type Link = {
	readonly id: string;
	readonly from: TileName;
	readonly to: TileName;
	/** What it carries: its colour. */
	readonly carries: "frames" | "config" | "run" | "image";
	/** The names of its two tiles, `A → B`. */
	readonly title: string;
	readonly label: string;
	/** What went over it last. */
	readonly last: string;
	readonly why: string;
	/** Changes when something goes over it. */
	readonly stamp: string;
	/** Nothing new is to be had from it now: the backend is away, or nothing went over it yet. */
	readonly idle: boolean;
};

type Spot = { readonly id: string; readonly x: number; readonly y: number };

export function Wires(props: {
	readonly links: readonly Link[];
	readonly boxes: Readonly<Record<TileName, Box>>;
	readonly stage: RefObject<HTMLDivElement | null>;
	/** Whether a wire goes around the tiles that stand between its two. */
	readonly around: boolean;
}) {
	const { links, boxes, stage, around } = props;
	const others = around ? Object.values(boxes) : [];
	const [open, setOpen] = useState<Spot>();
	const opened = useRef<SVGGElement>(null);
	const shown = links.find(({ id }) => id === open?.id);
	const show = (id: string, element: SVGGElement, at?: { readonly x: number; readonly y: number }) => {
		opened.current = element;
		const frame = stage.current!.getBoundingClientRect();
		const label = element.querySelector("text")!.getBoundingClientRect();
		const { x, y } = at ?? { x: label.right, y: label.bottom };
		setOpen({
			id,
			x: Math.max(8, Math.min(x - frame.left + 12, frame.width - 300)),
			y: Math.max(8, Math.min(y - frame.top + 12, frame.height - 170)),
		});
	};
	const close = () => {
		setOpen(undefined);
		opened.current?.focus({ preventScroll: true });
	};
	return (
		<>
			<svg className={styles.wires}>
				<title>{links.map(({ title }) => title).join(", ")}</title>
				{links.map((link) => {
					const { path, label, ends } = wire(boxes[link.from], boxes[link.to], others);
					return (
						// biome-ignore lint/a11y/useSemanticElements: an SVG holds no button element
						<g
							aria-expanded={open?.id === link.id}
							aria-label={`${link.label}: ${link.title}`}
							data-carries={link.carries}
							data-idle={link.idle ? "" : undefined}
							data-open={open?.id === link.id ? "" : undefined}
							data-still=""
							data-wire={link.id}
							key={link.id}
							onClick={(event) => show(link.id, event.currentTarget, { x: event.clientX, y: event.clientY })}
							onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
								if (event.key !== "Enter" && event.key !== " ") return;
								event.preventDefault();
								show(link.id, event.currentTarget);
							}}
							role="button"
							tabIndex={0}
						>
							<path className={styles.line} d={path} />
							<Flow path={path} stamp={link.stamp} />
							{ends.map(({ x, y }) => (
								<circle cx={x} cy={y} key={`${x} ${y}`} r={5} />
							))}
							<path className={styles.hit} d={path} />
							<text x={label.x} y={label.y}>
								{link.label}
							</text>
						</g>
					);
				})}
			</svg>
			{open !== undefined &&
				shown !== undefined &&
				stage.current !== null &&
				createPortal(<Told link={shown} onClose={close} x={open.x} y={open.y} />, stage.current)}
		</>
	);
}

/** A light that runs along the wire when something went over it: not for what was there when the page came. */
function Flow({ path, stamp }: { readonly path: string; readonly stamp: string }) {
	const [first] = useState(stamp);
	return stamp === first || stamp === "" ? null : <path className={styles.flow} d={path} key={stamp} pathLength={1} />;
}

function Told(props: { readonly link: Link; readonly x: number; readonly y: number; readonly onClose: () => void }) {
	const { link, x, y, onClose } = props;
	const t = useWords();
	const card = useRef<HTMLElement>(null);
	const close = useRef(onClose);
	useEffect(() => {
		close.current = onClose;
	});
	useEffect(() => {
		card.current?.querySelector("button")?.focus({ preventScroll: true });
		const outside = (event: globalThis.PointerEvent) => {
			if (!card.current?.contains(event.target as Node)) close.current();
		};
		document.addEventListener("pointerdown", outside);
		return () => document.removeEventListener("pointerdown", outside);
	}, []);
	return (
		<section
			aria-label={link.title}
			className={styles.told}
			data-still=""
			data-told=""
			onKeyDown={(event) => {
				if (event.key !== "Escape") return;
				event.stopPropagation();
				onClose();
			}}
			ref={card}
			style={{ left: x, top: y }}
		>
			<header>
				<h3>{link.title}</h3>
				<IconButton aria-label={t("close")} onClick={onClose}>
					<CloseIcon />
				</IconButton>
			</header>
			<p>{link.last}</p>
			<p className={styles.quiet}>{link.why}</p>
		</section>
	);
}
