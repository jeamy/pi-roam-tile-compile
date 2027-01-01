// One parameter: its field by its type, its help, and the values suggested for it with where they come from.

import { Button } from "@earendil-works/elanor-react";
import { Fragment, type ReactNode } from "react";
import { useAiWords } from "../ai/state.tsx";
import { AskAi } from "../ai/tile.tsx";
import { visible } from "../backend/plain.ts";
import type { Param } from "../config/catalog.ts";
import { SITUATION_IDS, situationValues } from "../config/draft.ts";
import { rangeOf, readValue, typedOf } from "../config/values.ts";
import type { Origin } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { previewOf } from "../preview/params.ts";
import { usePreviewWords } from "../preview/words.ts";
import { useWords, type Words } from "../words.ts";
import styles from "./desk.module.css";
import { PathField, Switch, TextField } from "./fields.tsx";
import { Path } from "./path.tsx";
import { useControl } from "./run-control.tsx";

/** What a path is of, by how the parameter is called: tile_compile's schema doesn't say it. */
const pathKind = ({ type, path }: Param): "folder" | "file" | undefined => {
	if (type !== "string" || path.startsWith("output.")) return undefined;
	return path.endsWith("_dir") ? "folder" : /_(master|bin)$/.test(path) ? "file" : undefined;
};

export function useLabel() {
	const { help } = useDesk();
	return (path: string) => help[path]?.label || path;
}

const LONG_LIST = 80;
/** A value as it can be typed again: exact, a decimal point, no separators for thousands. A long list is cut. */
export function shownValue(t: Words, json: string | null | undefined): string {
	if (json === null || json === undefined) return "–";
	const value: unknown = JSON.parse(json);
	if (typeof value === "boolean") return t(value ? "on" : "off");
	// What was drawn on a picture would fill the page: its beginning tells it, and how much there is.
	if (Array.isArray(value) && json.length > LONG_LIST) {
		return t("longList", value.length, visible(json.slice(0, LONG_LIST)));
	}
	return value === "" ? t("emptyText") : visible(typedOf(json));
}

export function ParamField({ param, id }: { readonly param: Param; readonly id?: string }) {
	const { valueAt, doing } = useDesk();
	const t = useWords();
	const label = useLabel()(param.path);
	const json = valueAt(param.path) ?? "null";
	const disabled = doing === undefined;
	const take = (typed: string) => {
		const read = readValue(param, typed);
		if (!read.ok) return t("refusal", read.why.kind, "allowed" in read.why ? read.why.allowed : "");
		return doing?.edit({ [param.path]: typed }, "hand") ?? "";
	};
	const shared = { disabled, field: param.path, label, ...(id === undefined ? {} : { id }) };
	if (param.type === "boolean") {
		return <Switch {...shared} on={json === "true"} onSwitch={(on) => void take(String(on))} />;
	}
	if (param.choices.length > 0) {
		const known = param.choices.includes(json);
		return (
			<select
				aria-label={label}
				className={styles.input}
				data-field={param.path}
				disabled={disabled}
				id={id}
				onChange={(event) => void take(typedOf(event.currentTarget.value))}
				value={json}
			>
				{!known && <option value={json}>{typedOf(json)}</option>}
				{param.choices.map((choice) => (
					<option key={choice} value={choice}>
						{typedOf(choice)}
					</option>
				))}
			</select>
		);
	}
	const kind = pathKind(param);
	if (kind !== undefined) return <PathField {...shared} files={kind === "file"} onTake={take} value={typedOf(json)} />;
	const numeric = param.type === "number" || param.type === "integer";
	return (
		<TextField {...shared} onTake={take} value={typedOf(json)} {...(numeric ? { numeric: true } : { mono: true })} />
	);
}

/** A parameter's row in a list: a press on its name shows its help. */
export function ParamRow(props: { readonly param: Param; readonly selected: boolean; readonly onSelect: () => void }) {
	const { param, selected, onSelect } = props;
	const { path } = param;
	const { draft, doing } = useDesk();
	const t = useWords();
	const label = useLabel()(path);
	const changed = path in draft.edits;
	return (
		<div
			className={styles.param}
			data-changed={changed ? "" : undefined}
			data-param={path}
			data-selected={selected ? "" : undefined}
		>
			<button aria-expanded={selected} className={styles.paramName} onClick={onSelect} type="button">
				<b>{label}</b>
				{label !== path && (
					<code>
						<Path of={path} />
					</code>
				)}
			</button>
			<span className={styles.paramField}>
				<ParamField param={param} />
			</span>
			{changed && (
				<span className={styles.paramNote}>
					{t("changed")}, {t("savedValue")}: <Saved path={path} />{" "}
					{doing !== undefined && (
						<button
							className={styles.link}
							data-undo=""
							onClick={() => void doing.edit({ [path]: null }, "hand")}
							type="button"
						>
							{t("undo")}
						</button>
					)}
				</span>
			)}
		</div>
	);
}

function Saved({ path }: { readonly path: string }) {
	return shownValue(useWords(), useDesk().savedOf(path));
}

/** The values suggested for a parameter: none is taken before it is pressed. */
export function Suggestions({ param }: { readonly param: Param }) {
	const { path } = param;
	const { config, byPath, valueAt, doing } = useDesk();
	const t = useWords();
	const now = valueAt(path);
	const offers: { json: string; typed: string; from: Origin; by: string[] }[] = [];
	const offer = (json: string, typed: string, from: Origin, by: string) => {
		const same = offers.find((one) => one.json === json);
		if (same === undefined) offers.push({ json, typed, from, by: [by] });
		else same.by.push(by);
	};
	if (config.run !== null) {
		const json = config.run.values[path] ?? param.fallback;
		offer(json, typedOf(json), "run", t("fromRun"));
	}
	offer(param.fallback, typedOf(param.fallback), "default", t("fromDefault"));
	for (const { json, typed, by } of situationValues(SITUATION_IDS, byPath).get(path) ?? []) {
		for (const id of by) offer(json, typed, "situation", t("situation", id));
	}
	return (
		<fieldset className={styles.chips}>
			<legend className={styles.hidden}>{t("suggestions")}</legend>
			{offers.map(({ json, typed, from, by }) => (
				<button
					aria-pressed={json === now}
					className={styles.chip}
					data-suggestion={typed}
					disabled={doing === undefined}
					key={json}
					onClick={() => void doing?.edit({ [path]: typed }, from === "situation" ? "hand" : from)}
					type="button"
				>
					{shownValue(t, json)}
					<small>{by.join(", ")}</small>
				</button>
			))}
		</fieldset>
	);
}

/** The parameter's help: the backend's own text, or its schema's words where it has none. */
export function ParamHelp({ param, detailed }: { readonly param: Param; readonly detailed: boolean }) {
	const { help, savedOf, open } = useDesk();
	const t = useWords();
	const { path } = param;
	const text = help[path];
	const short = text?.short || text?.detail || "";
	const label = useLabel()(path);
	return (
		<div className={styles.help} data-help={path}>
			{detailed && (
				<>
					<h3>{label}</h3>
					<code>
						<Path of={path} />
					</code>
					<h4>{t("helpShort")}</h4>
				</>
			)}
			{short === "" ? (
				<>
					<p className={styles.quiet}>{t("helpMissing")}</p>
					<Prose lang="en" text={param.description} />
				</>
			) : (
				<Prose text={short} />
			)}
			{detailed && <h4>{t("suggestions")}</h4>}
			<Suggestions param={param} />
			<PreviewLink path={path} />
			{detailed ? (
				<>
					{text !== undefined && text.detail !== "" && text.detail !== short && (
						<>
							<h4>{t("helpDetail")}</h4>
							<Prose text={text.detail} />
						</>
					)}
					<dl className={styles.facts}>
						<dt>{t("allowed")}</dt>
						<dd>{allowedWords(t, param)}</dd>
						<dt>{t("fromDefault")}</dt>
						<dd>{shownValue(t, param.fallback)}</dd>
						<dt>{t("savedValue")}</dt>
						<dd>{shownValue(t, savedOf(path))}</dd>
					</dl>
				</>
			) : (
				<Button density="compact" hierarchy="tertiary" onClick={() => open(path)}>
					{t("helpMore")}
				</Button>
			)}
			<AskParam param={param} />
		</div>
	);
}

/** From a parameter to the preview that shows what it does. */
function PreviewLink({ path }: { readonly path: string }) {
	const v = usePreviewWords();
	const { openPreview } = useControl();
	const kind = previewOf(path);
	if (kind === undefined || openPreview === undefined) return null;
	return (
		<Button data-open-preview={kind} density="compact" hierarchy="secondary" onClick={() => openPreview(kind)}>
			{v("open")}
		</Button>
	);
}

/** What is open in the table's draft goes along as a draft, said in the question as well. */
function AskParam({ param: { path } }: { readonly param: Param }) {
	const { draft, savedOf } = useDesk();
	const a = useAiWords();
	const t = useWords();
	const label = useLabel()(path);
	const edit = draft.edits[path];
	const text =
		edit === undefined
			? ""
			: a("textDraft", `${path}: ${shownValue(t, savedOf(path))} → ${shownValue(t, edit.json)}`);
	return <AskAi subject={{ kind: "param", path }} text={text} title={label} />;
}

export function allowedWords(t: Words, param: Param): string {
	if (param.choices.length > 0) return param.choices.map(typedOf).join(", ");
	if (param.type === "boolean") return `${t("on")}, ${t("off")}`;
	return rangeOf(param) || param.pattern || t("anyValue");
}

/** A help text with its paragraphs, `code` and **bold**: the text itself is never read as HTML. */
export function Prose({ text, lang }: { readonly text: string; readonly lang?: string }) {
	return text
		.split(/\n{2,}/)
		.filter((part) => part.trim() !== "")
		.map((part, at) => (
			// biome-ignore lint/suspicious/noArrayIndexKey: a text's paragraphs have no other name
			<p key={at} lang={lang}>
				{marked(part)}
			</p>
		));
}

const marked = (text: string): ReactNode =>
	text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((part, at) => {
		if (/^`[^`]+`$/.test(part)) {
			// biome-ignore lint/suspicious/noArrayIndexKey: as above
			return <code key={at}>{part.slice(1, -1)}</code>;
		}
		// biome-ignore lint/suspicious/noArrayIndexKey: as above
		if (/^\*\*[^*]+\*\*$/.test(part)) return <b key={at}>{part.slice(2, -2)}</b>;
		// biome-ignore lint/suspicious/noArrayIndexKey: as above
		return <Fragment key={at}>{part}</Fragment>;
	});
