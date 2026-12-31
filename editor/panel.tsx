// The settings of one command with its preview: what is set here reaches the picture only with Apply.
import { Button } from "@earendil-works/elanor-react";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import type { Arranger } from "../table-view.tsx";
import { useWords } from "../words.ts";
import styles from "./editor.module.css";
import type { Step } from "./model.ts";
import { type Command, type Field, type NumberField, type Values, valuesOf } from "./operations.ts";
import type { Look } from "./state.tsx";
import { useEditorWords } from "./words.ts";

export function Fields(props: {
	readonly fields: readonly Field[];
	readonly values: Values;
	readonly onValue: (key: string, value: unknown) => void;
}) {
	const { fields, values, onValue } = props;
	const e = useEditorWords();
	return fields.map((field) => {
		const value = values[field.key];
		if (field.kind === "number") {
			return (
				<Slider field={field} key={field.key} onValue={(next) => onValue(field.key, next)} value={Number(value)} />
			);
		}
		if (field.kind === "boolean") {
			return (
				<label className={styles.option} key={field.key}>
					<input
						checked={value === true}
						data-set={field.key}
						onChange={(event) => onValue(field.key, event.currentTarget.checked)}
						type="checkbox"
					/>
					<span>{e("field", field.key)}</span>
				</label>
			);
		}
		return (
			<div className={styles.option} key={field.key}>
				<span>{e("field", field.key)}</span>
				<select
					aria-label={e("field", field.key)}
					data-set={field.key}
					onChange={(event) => onValue(field.key, event.currentTarget.value)}
					value={String(value)}
				>
					{field.choices.map((choice) => (
						<option key={choice} value={choice}>
							{e("field", choice)}
						</option>
					))}
				</select>
			</div>
		);
	});
}

/** A value by slider and by number, both the same. */
function Slider(props: {
	readonly field: NumberField;
	readonly value: number;
	readonly onValue: (value: number) => void;
}) {
	const { field, value, onValue } = props;
	const { key, min, max, step } = field;
	const [e, t] = [useEditorWords(), useWords()];
	const id = useId();
	const [typed, setTyped] = useState<string>();
	const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
	const take = () => {
		const number = Number(typed?.replace(",", "."));
		if (typed !== undefined && typed.trim() !== "" && Number.isFinite(number)) {
			const whole = step >= 1 ? Math.round(number) : number;
			onValue(Math.max(min, Math.min(max, whole)));
		}
		setTyped(undefined);
	};
	return (
		<div className={styles.slider}>
			<label htmlFor={id}>{e("field", key)}</label>
			<input
				data-set={key}
				id={id}
				max={max}
				min={min}
				onChange={(event) => onValue(Number(event.currentTarget.value))}
				step={step}
				type="range"
				value={value}
			/>
			<input
				aria-label={`${e("field", key)}, ${t("number", min, 2)}–${t("number", max, 2)}`}
				className={styles.number}
				data-number={key}
				inputMode="decimal"
				onBlur={take}
				onChange={(event) => setTyped(event.currentTarget.value)}
				onKeyDown={(event) => event.key === "Enter" && take()}
				value={typed ?? t("number", value, digits)}
			/>
		</div>
	);
}

export function CommandPanel(props: {
	readonly command: Command;
	readonly children: React.ReactNode;
	/** What Apply sends; undefined when it would change nothing. */
	readonly step: Step | undefined;
	readonly seen: string;
	readonly arrange: Arranger | undefined;
	readonly look: Look | undefined;
	readonly previewing: boolean;
	readonly onPreview: (on: boolean) => void;
	readonly onValues: (values: Values) => void;
	readonly busy: boolean;
	readonly onApply: () => void;
	readonly onCancel: () => void;
}) {
	const { command, children, step, seen, arrange, look, previewing, onPreview, onValues, busy, onApply, onCancel } =
		props;
	const e = useEditorWords();
	const asking = useAction(arrange);
	const suggest = async () => {
		if (arrange === undefined) return;
		const result = await asking.run((ctx) => arrange.editorSuggest({ seen, command: command.id }, ctx));
		if (result.kind === "done" && result.value.step !== null) onValues(valuesOf(result.value.step));
	};
	return (
		<section
			aria-label={e("command", command.id)}
			className={styles.command}
			data-command-panel={command.id}
			onKeyDown={(event) => {
				if (event.key !== "Escape") return;
				event.stopPropagation();
				onCancel();
			}}
		>
			<h3>{e("command", command.id)}</h3>
			<p className={styles.quiet}>{e("about", command.id)}</p>
			{children}
			{command.suggest !== undefined && (
				<Button
					data-suggest-values=""
					density="compact"
					disabled={busy || asking.pending}
					hierarchy="tertiary"
					onClick={() => void suggest()}
				>
					{e("suggest")}
				</Button>
			)}
			{look !== undefined && (
				<label className={styles.option}>
					<input
						checked={previewing}
						data-preview=""
						onChange={(event) => onPreview(event.currentTarget.checked)}
						type="checkbox"
					/>
					<span>{e("preview")}</span>
					<output className={styles.quiet} data-looking="">
						{look.pending ? e("previewing") : ""}
					</output>
				</label>
			)}
			{look !== undefined && look.words !== "" && (
				<p className={styles.warning} role="alert">
					{e("trouble", "refused", look.words)}
				</p>
			)}
			{asking.error !== undefined && <p className={styles.warning}>{asking.error}</p>}
			{step === undefined && <p className={styles.quiet}>{e("nothingToDo")}</p>}
			<div className={styles.row}>
				<Button data-apply="" disabled={busy || step === undefined} hierarchy="primary" onClick={onApply}>
					{e("apply")}
				</Button>
				<Button hierarchy="secondary" onClick={onCancel}>
					{e("cancel")}
				</Button>
			</div>
		</section>
	);
}
