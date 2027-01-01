// The seam, for the page: the same hooks and parts as in a Pi, made here.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type * as Pi from "../../shell/page.ts";
import { backend } from "../backend.ts";
import { addLayer } from "../history.ts";
import { ownView, useErrorText, useReference, useStates } from "../holding.ts";
import { webMessages } from "../messages.ts";
import { BACKGROUND_CONTEXT } from "./objects.ts";
import styles from "./page.module.css";

export { useMessages } from "@earendil-works/chord/react";
export { AddIcon } from "@earendil-works/elanor-icons-react/add";
export { CloseIcon } from "@earendil-works/elanor-icons-react/close";
export { ExpandLessIcon } from "@earendil-works/elanor-icons-react/expand-less";
export { ExpandMoreIcon } from "@earendil-works/elanor-icons-react/expand-more";
export { OpenInFullIcon } from "@earendil-works/elanor-icons-react/open-in-full";
export type { Hold, RouteShape, ThingViewProps } from "../../shell/page.ts";
export { PageMenu } from "../page-menu.tsx";

import { useMessages } from "@earendil-works/chord/react";
import { CloseIcon } from "@earendil-works/elanor-icons-react/close";

/** A component's calls to the table: whether one is under way, what the last one was refused with, and how to make one. */
export const useAction: typeof Pi.useAction = () => {
	const wordsOf = useErrorText();
	const words = useRef(wordsOf);
	useLayoutEffect(() => {
		words.current = wordsOf;
	}, [wordsOf]);
	const [running, setRunning] = useState(0);
	const [error, setError] = useState<string>();
	// Counted beside the state: two presses in one moment see the same render.
	const out = useRef(0);
	const overlap = useCallback<ReturnType<typeof Pi.useAction>["overlap"]>(async (call) => {
		out.current += 1;
		setRunning(out.current);
		setError(undefined);
		try {
			return { kind: "done", value: await call(BACKGROUND_CONTEXT) };
		} catch (failure) {
			const error = words.current(failure);
			setError(error);
			return { kind: "failed", error };
		} finally {
			out.current -= 1;
			setRunning(out.current);
		}
	}, []);
	const run = useCallback<ReturnType<typeof Pi.useAction>["run"]>(
		async (call) => (out.current > 0 ? { kind: "busy" } : overlap(call)),
		[overlap],
	);
	return useMemo(() => ({ pending: running > 0, error, run, overlap }), [running, error, run, overlap]);
};

export const ErrorLine = (({ text }: { readonly text?: string | undefined }) =>
	text === undefined || text === "" ? null : (
		<p className={styles.error} data-error-line="" role="alert">
			{text}
		</p>
	)) as unknown as typeof Pi.ErrorLine;

type Question = Parameters<typeof Pi.ConfirmSheet>[0];
/**
 * A question before something is done. Escape, Back, a press beside it and Cancel close it, but not while what was
 * confirmed is under way: then only its end does. A second press of the button does nothing.
 */
function Confirm({ title, text, act, danger = true, children, data, onClose, onConfirm }: Question) {
	const { t } = useMessages(webMessages);
	const dialog = useRef<HTMLDialogElement>(null);
	const action = useAction();
	const id = useId();
	const close = useRef(onClose);
	const pending = useRef(false);
	useLayoutEffect(() => {
		close.current = onClose;
		pending.current = action.pending;
	});
	useLayoutEffect(() => {
		const shown = dialog.current!;
		shown.showModal();
		// Closed by hand, so that the browser gives the focus back to what opened it.
		return () => shown.close();
	}, []);
	useEffect(() => {
		let remove = () => {};
		const put = () => {
			remove = addLayer(() => {
				// The browser has gone back already: while it is under way the question takes its place again.
				if (pending.current) put();
				else close.current();
			});
		};
		put();
		return () => remove();
	}, []);
	const confirm = async () => {
		pending.current = true;
		const result = await action.run(onConfirm);
		if (result.kind === "done") onClose();
	};
	return (
		<dialog
			{...data}
			aria-busy={action.pending}
			aria-describedby={`${id}-text`}
			aria-labelledby={`${id}-title`}
			className={styles.sheet}
			onCancel={(event) => {
				// The dialog is React's to take away.
				event.preventDefault();
				if (!pending.current) onClose();
			}}
			onClick={(event) => {
				if (event.target === event.currentTarget && !pending.current) onClose();
			}}
			onKeyDown={(event) => {
				// A browser may close it at a second Escape without asking.
				if (event.key !== "Escape") return;
				event.preventDefault();
				event.stopPropagation();
				if (!pending.current) onClose();
			}}
			ref={dialog}
		>
			<div className={styles.question}>
				<h2 id={`${id}-title`}>{title}</h2>
				<div className={styles.told}>
					<div id={`${id}-text`}>{text}</div>
					{children}
				</div>
				<ErrorLine text={action.error} />
				<div className={styles.buttons}>
					<Button data-cancel="" disabled={action.pending} hierarchy="secondary" onClick={onClose}>
						{t("cancel")}
					</Button>
					<Button
						data-confirm=""
						onClick={() => void confirm()}
						pending={action.pending}
						semantic={danger ? "negative" : "neutral"}
					>
						{act}
					</Button>
				</div>
			</div>
		</dialog>
	);
}
export const ConfirmSheet = Confirm as unknown as typeof Pi.ConfirmSheet;

type Search = Parameters<typeof Pi.SearchField>[0];
function Field({ value, onChange, placeholder, clearLabel, autoFocus = false, data }: Search) {
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (autoFocus) input.current?.focus();
	}, [autoFocus]);
	const clear = () => {
		onChange("");
		input.current?.focus();
	};
	return (
		<div className={styles.search}>
			<input
				{...data}
				aria-label={placeholder}
				onChange={(event) => onChange(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (event.key !== "Escape" || value === "") return;
					event.preventDefault();
					clear();
				}}
				placeholder={placeholder}
				ref={input}
				type="search"
				value={value}
			/>
			{value !== "" && (
				<IconButton aria-label={clearLabel} onClick={clear}>
					<CloseIcon />
				</IconButton>
			)}
		</div>
	);
}
export const SearchField = Field as unknown as typeof Pi.SearchField;

const LOADING = { kind: "loading" } as const;
/** Holds an object of this page's host for as long as it is asked for. */
export const useHeld = ((type: never, params: never, read: readonly string[]) => {
	const { ref, state } = useReference(type, params);
	const data = useStates(state?.kind === "live" ? ref : undefined, read);
	const wordsOf = useErrorText();
	return useMemo(() => {
		if (state?.kind === "failed") {
			const { kind, error } = state.cause;
			return kind === "denied"
				? { kind: "unavailable", why: wordsOf(error) }
				: { kind: "failed", error: wordsOf(error) };
		}
		if (state?.kind !== "live" || data === undefined) return LOADING;
		return { kind: "ready", held: { data, plain: ref, can: {} } };
	}, [ref, state, data, wordsOf]);
}) as unknown as typeof Pi.useHeld;

const useWrites = () =>
	useSyncExternalStore(
		(changed) => backend.watch(changed),
		() => backend.writes,
	);

/** Who reads this page: nobody signs in, and all write in one name. */
export const useMe = (() => {
	const owner = useWrites() && backend.ownMachine;
	return useMemo(() => ({ kind: "person", person: "", name: "", owner }), [owner]);
}) as unknown as typeof Pi.useMe;

/** The place the table is in. `share` stands for the right to reach the machine. */
export const useWorkspace = (() => {
	const writes = useWrites();
	return useMemo(
		() => ({
			kind: "ready",
			held: { can: writes ? { share: {} } : {}, data: { info: { workspace: "" } }, plain: {} },
		}),
		[writes],
	);
}) as unknown as typeof Pi.useWorkspace;

const NARROW = "(width < 48rem)";
export const useNarrowViewport: typeof Pi.useNarrowViewport = () =>
	useSyncExternalStore(
		(changed) => {
			const list = matchMedia(NARROW);
			list.addEventListener("change", changed);
			return () => list.removeEventListener("change", changed);
		},
		() => matchMedia(NARROW).matches,
	);

/** A page that only reads moves tiles and chooses runs for itself. */
export const useOwnView: typeof Pi.useOwnView = (arrange) => arrange ?? (ownView.table as typeof arrange);
export const useMayDelete: typeof Pi.useMayDelete = () => useWrites();

/** The backend says it, by whatever address the page was opened. */
export const useIsThere: typeof Pi.useIsThere = () =>
	useSyncExternalStore(
		(changed) => backend.watch(changed),
		() => backend.ownMachine,
	);

/** What lies over the page for a moment, a step of the history: Back closes it. One at a time for each component. */
export const useSheet: typeof Pi.useSheet = () => {
	const [shown, setShown] = useState("");
	const now = useRef({ id: "", ended: undefined as (() => void) | undefined, remove: () => {} });
	const end = useCallback((byBack: boolean) => {
		const { id, ended, remove } = now.current;
		if (id === "") return;
		now.current = { id: "", ended: undefined, remove: () => {} };
		if (!byBack) remove();
		setShown("");
		ended?.();
	}, []);
	useEffect(() => () => end(false), [end]);
	return useMemo(
		() => ({
			isOpen: (id) => shown === id,
			open: (id, options) => {
				if (now.current.id !== "") return;
				now.current = { id, ended: options?.ended, remove: addLayer(() => end(true)) };
				setShown(id);
			},
			close: () => end(false),
		}),
		[shown, end],
	);
};
