// The desk's fields. What is typed is kept until it is taken: a refused value stays to be put right, and one that someone
// else set meanwhile shows only once nothing typed is waiting.
import { Button } from "@earendil-works/elanor-react";
import { type ReactNode, useId, useState } from "react";
import { type Outcome, useDesk } from "../desk.tsx";
import { useFull } from "../mobile/full.tsx";
import { useIsPhone } from "../mobile/shape.ts";
import { useWords } from "../words.ts";
import styles from "./desk.module.css";
import { FolderPicker } from "./folder-picker.tsx";

/** A line of text that is taken when it is left or Enter is pressed. */
export function TextField(props: {
	readonly value: string;
	readonly onTake: (typed: string) => Promise<Outcome<unknown>> | string;
	readonly label?: string;
	readonly id?: string;
	readonly mono?: true;
	readonly numeric?: true;
	readonly disabled?: boolean;
	readonly describedBy?: string;
	readonly field?: string;
}) {
	const { value, onTake, label, id, mono, numeric, disabled, describedBy, field } = props;
	const [typed, setTyped] = useState<string>();
	const [error, setError] = useState("");
	const errorId = useId();
	const take = async () => {
		if (typed === undefined) return;
		if (typed === value) {
			setTyped(undefined);
			setError("");
			return;
		}
		const sent = typed;
		const answer = onTake(sent);
		if (typeof answer === "string") return setError(answer);
		const outcome = await answer;
		setError(outcome.ok ? "" : outcome.error);
		if (outcome.ok) setTyped((now) => (now === sent ? undefined : now));
	};
	return (
		<>
			<input
				aria-describedby={[describedBy, error === "" ? undefined : errorId].filter(Boolean).join(" ") || undefined}
				aria-invalid={error === "" ? undefined : true}
				aria-label={label}
				className={styles.input}
				data-field={field}
				data-mono={mono && ""}
				disabled={disabled}
				id={id}
				inputMode={numeric ? "decimal" : undefined}
				onBlur={() => void take()}
				onChange={(event) => setTyped(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter") void take();
					if (event.key === "Escape" && typed !== undefined) {
						event.stopPropagation();
						setTyped(undefined);
						setError("");
					}
				}}
				spellCheck={false}
				type="text"
				value={typed ?? value}
			/>
			{error !== "" && (
				<span className={styles.error} id={errorId} role="alert">
					{error}
				</span>
			)}
		</>
	);
}

/** A path: typed, or chosen from the backend's folders by who may look there. */
export function PathField(props: {
	readonly value: string;
	readonly files: boolean;
	readonly accept?: RegExp;
	readonly onTake: (typed: string) => Promise<Outcome<unknown>> | string;
	readonly label?: string;
	readonly id?: string;
	readonly disabled?: boolean;
	readonly field?: string;
}) {
	const { value, files, accept, onTake, disabled } = props;
	const t = useWords();
	const { machine, doing } = useDesk();
	const [beside, setBeside] = useState(false);
	// On a phone the folders fill the page, and Back leads here again.
	const isPhone = useIsPhone();
	const full = useFull();
	const open = isPhone ? full.isOpen : beside;
	const setOpen = (to: boolean) => (!isPhone ? setBeside(to) : to ? full.show() : full.close());
	return (
		<>
			<span className={styles.path}>
				<TextField {...props} mono />
				{machine && doing !== undefined && disabled !== true && (
					<Button aria-expanded={open} data-choose="" hierarchy="secondary" onClick={() => setOpen(!open)}>
						{t("choose")}
					</Button>
				)}
			</span>
			{open && (
				<FolderPicker
					{...(accept === undefined ? {} : { accept })}
					files={files}
					from={value}
					onClose={() => setOpen(false)}
					onTake={(path) => {
						setOpen(false);
						void onTake(path);
					}}
				/>
			)}
		</>
	);
}

/** A field under its name. */
export function Labelled(props: {
	readonly label: string;
	readonly hint?: string;
	readonly children: (id: string, hintId: string | undefined) => ReactNode;
}) {
	const { label, hint, children } = props;
	const id = useId();
	const hintId = hint === undefined ? undefined : `${id}-hint`;
	return (
		<div className={styles.labelled}>
			<label htmlFor={id}>{label}</label>
			{children(id, hintId)}
			{hint !== undefined && (
				<small className={styles.quiet} id={hintId}>
					{hint}
				</small>
			)}
		</div>
	);
}

export function Switch(props: {
	readonly on: boolean;
	readonly label: string;
	readonly disabled?: boolean;
	readonly onSwitch: (on: boolean) => void;
	readonly field?: string;
}) {
	const { on, label, disabled, onSwitch, field } = props;
	return (
		<input
			aria-label={label}
			checked={on}
			className={styles.switch}
			data-field={field}
			disabled={disabled}
			onChange={(event) => onSwitch(event.currentTarget.checked)}
			// biome-ignore lint/a11y/useAriaPropsForRole: a checkbox says itself whether it is checked
			role="switch"
			type="checkbox"
		/>
	);
}
