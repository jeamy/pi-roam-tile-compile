// What fills a phone's whole page for a moment: a look for a folder, a check before something is saved. Back closes it, and
// what it was opened from stands as it was.

import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useSheet } from "../shell/page.ts";
import { Sign } from "./icons.tsx";
import styles from "./mobile.module.css";
import { useWindow } from "./shape.ts";
import { useMobileWords } from "./words.ts";

/** One such page of a component: `show` and `close` are steps of the history. */
export function useFull() {
	const sheet = useSheet();
	return { isOpen: sheet.isOpen("full"), show: () => sheet.open("full"), close: () => sheet.close() };
}

export function Full(props: {
	readonly title: string;
	readonly onClose: () => void;
	readonly children: ReactNode;
	/** What decides, always in sight at the lower edge. */
	readonly foot?: ReactNode;
	/** It shares out the height among its parts, and isn't scrolled as one. */
	readonly isWhole?: boolean;
}) {
	const { title, onClose, children, foot, isWhole = false } = props;
	const m = useMobileWords();
	const { covered } = useWindow();
	const page = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const before = document.activeElement;
		// What lies below takes neither a key nor a screen reader meanwhile.
		const table = document.querySelector<HTMLElement>("[data-tile-compile]");
		if (table !== null) table.inert = true;
		page.current?.focus({ preventScroll: true });
		return () => {
			if (table !== null) table.inert = false;
			if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
		};
	}, []);
	return createPortal(
		<div
			aria-label={title}
			aria-modal="true"
			className={styles.full}
			data-full=""
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.defaultPrevented) return;
				event.stopPropagation();
				onClose();
			}}
			ref={page}
			role="dialog"
			style={covered > 0 ? { insetBlockEnd: covered } : undefined}
			tabIndex={-1}
		>
			<header className={styles.stepHead}>
				<div>
					<h2>{title}</h2>
				</div>
				<button aria-label={m("close")} className={styles.sign} data-full-close="" onClick={onClose} type="button">
					<Sign of="close" />
				</button>
			</header>
			<div className={styles.body} data-step-body="" data-whole={isWhole ? "" : undefined}>
				{children}
			</div>
			{foot !== undefined && <footer className={styles.fullFoot}>{foot}</footer>}
		</div>,
		document.body,
	);
}
