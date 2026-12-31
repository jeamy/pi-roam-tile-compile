// Where the flats of one filter are: the calibration's own folder, one of its own, or a master file, with a pattern for a
// folder that holds those of several filters.
import { FLAT_PATTERN, type Flat, isOwn, USE_FLAT } from "../config/flats.ts";
import type { Filter } from "../contract.ts";
import { type Outcome, useDesk } from "../desk.tsx";
import { useWords } from "../words.ts";
import styles from "./desk.module.css";
import { Labelled, PathField, TextField } from "./fields.tsx";

const WAYS = ["config", "folder", "master"] as const;

export function FilterFlat(props: {
	readonly filter: Filter;
	readonly disabled: boolean;
	readonly onTake: (flat: Flat) => Promise<Outcome<unknown>> | string;
}) {
	const { filter, disabled, onTake } = props;
	const { flat } = filter;
	const { valueAt, byPath } = useDesk();
	const t = useWords();
	// Without flats there is nothing to say, but what was said before stays in sight.
	if (valueAt(USE_FLAT) !== "true" && !isOwn(flat)) return null;
	const { from, path, pattern } = flat;
	return (
		<div className={styles.filterFlat} data-filter-flat={from}>
			<Labelled label={t("filterFlat")}>
				{(id) => (
					<select
						className={styles.input}
						disabled={disabled}
						id={id}
						onChange={(event) => {
							const next = WAYS.find((one) => one === event.currentTarget.value);
							// A folder is no file: what was given for the other goes.
							if (next !== undefined && next !== from) void onTake({ ...flat, from: next, path: "" });
						}}
						value={from}
					>
						{WAYS.map((one) => (
							<option key={one} value={one}>
								{t("filterFlatFrom", one)}
							</option>
						))}
					</select>
				)}
			</Labelled>
			{from !== "config" && (
				<Labelled label={t("filterFlatFrom", from)}>
					{(field) => (
						<PathField
							disabled={disabled}
							files={from === "master"}
							id={field}
							onTake={(path) => onTake({ ...flat, path })}
							value={path}
						/>
					)}
				</Labelled>
			)}
			{from !== "master" && (byPath.has(FLAT_PATTERN) || pattern !== "") && (
				<Labelled label={t("filterFlatPattern")}>
					{(field) => (
						<TextField
							disabled={disabled}
							id={field}
							mono
							onTake={(pattern) => onTake({ ...flat, pattern })}
							value={pattern}
						/>
					)}
				</Labelled>
			)}
		</div>
	);
}
