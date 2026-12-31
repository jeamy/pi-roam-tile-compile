// A tool's values: the fields and the help of the config's parameters, over values of the tool's own. The table's draft and
// the config stay as they are.
import { useState } from "react";
import type { Param } from "../config/catalog.ts";
import type { Edit } from "../contract.ts";
import { type Desk, DeskProvider, type Outcome, useDesk } from "../desk.tsx";
import { allowedWords, ParamRow, Prose, shownValue } from "../tiles/param.tsx";
import { Facts } from "../tiles/parts.tsx";
import { useWords } from "../words.ts";
import styles from "./tools.module.css";
import { ATTENUATION } from "./values.ts";
import { useToolWords } from "./words.ts";

export type SetValues = (changes: { path: string; typed: string | null }[]) => Promise<Outcome<null>>;

export function ValueList(props: {
	readonly params: readonly Param[];
	/** The values set, as JSON by path. */
	readonly set: Readonly<Record<string, string>>;
	/** What counts where none is set. */
	readonly baseOf: (path: string) => string | undefined;
	/** Undefined for a reader. */
	readonly onSet: SetValues | undefined;
}) {
	const { params, set, baseOf, onSet } = props;
	const outer = useDesk();
	const [open, setOpen] = useState("");
	const edits = Object.fromEntries(
		Object.entries(set).map(([path, json]): [string, Edit] => [path, { json, source: json, from: "hand" }]),
	);
	const desk: Desk = {
		...outer,
		draft: { ...outer.draft, edits },
		valueAt: (path) => set[path] ?? baseOf(path),
		savedOf: baseOf,
		doing:
			onSet === undefined || outer.doing === undefined
				? undefined
				: {
						...outer.doing,
						edit: (changes) => onSet(Object.entries(changes).map(([path, typed]) => ({ path, typed }))),
					},
	};
	return (
		<DeskProvider desk={desk}>
			{params.map((param) => (
				<div key={param.path}>
					<ParamRow
						onSelect={() => setOpen(open === param.path ? "" : param.path)}
						param={param}
						selected={open === param.path}
					/>
					{open === param.path && <Help param={param} />}
				</div>
			))}
		</DeskProvider>
	);
}

/** The backend's help for the parameter of this name, or its schema's words. */
function Help({ param }: { readonly param: Param }) {
	const w = useToolWords();
	const t = useWords();
	const { help, savedOf } = useDesk();
	const { path, description } = param;
	const text = help[path];
	const words = path === ATTENUATION.path ? w("attenuationHelp") : text?.short || text?.detail || w("stackHelp", path);
	return (
		<div className={styles.help} data-value-help={path}>
			{words !== "" ? (
				<Prose text={words} />
			) : description !== "" ? (
				<Prose lang="en" text={description} />
			) : (
				t("helpMissing")
			)}
			<Facts
				rows={[
					[t("allowed"), allowedWords(t, param)],
					[t("fromDefault"), shownValue(t, savedOf(path) ?? param.fallback)],
				]}
			/>
		</div>
	);
}
