// The lights: where they are, what a run will be called, and what a scan of them found.
import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { isOwn, USE_FLAT } from "../config/flats.ts";
import type { ScanResult } from "../contract.ts";
import { type Doing, useDesk } from "../desk.tsx";
import { dayTime, useWords, type Words } from "../words.ts";
import styles from "./desk.module.css";
import { Labelled, PathField, TextField } from "./fields.tsx";
import { FilterFlat } from "./filter-flat.tsx";
import { ParamField } from "./param.tsx";
import { Facts, Panel } from "./parts.tsx";

const MODE = "data.color_mode";

export function LightsTile({ onOpen }: { readonly onOpen: () => void }) {
	const t = useWords();
	return (
		<>
			<Input />
			<FilterList onOpen={onOpen} />
			{/* biome-ignore lint/a11y/useSemanticElements: a scrolling region, reached and scrolled by keys */}
			{/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls by keys */}
			<div aria-label={t("scan")} className={styles.found} role="region" tabIndex={0}>
				<Found />
			</div>
			<ScanButton />
		</>
	);
}

export function LightsLarge() {
	const t = useWords();
	const { lights, doing } = useDesk();
	const { runsDir, runName } = lights;
	return (
		<div className={styles.columns}>
			<Panel title={t("lights")}>
				<Input />
				<Labelled hint={t("runsDirHint")} label={t("runsDir")}>
					{(id) => (
						<PathField
							disabled={doing === undefined}
							field="runsDir"
							files={false}
							id={id}
							onTake={(runsDir) => take(doing, { runsDir })}
							value={runsDir}
						/>
					)}
				</Labelled>
				<Labelled hint={t("runNameHint")} label={t("runName")}>
					{(id, hint) => (
						<TextField
							disabled={doing === undefined}
							field="runName"
							id={id}
							{...(hint === undefined ? {} : { describedBy: hint })}
							onTake={(runName) => take(doing, { runName })}
							value={runName}
						/>
					)}
				</Labelled>
				<Filters />
				<p className={styles.quiet}>{t("scanLeavesOut")}</p>
			</Panel>
			<Panel title={t("scan")}>
				<Found />
				<ScanButton />
				<p className={styles.quiet}>{t("scanReads")}</p>
			</Panel>
		</div>
	);
}

const take = (doing: Doing | undefined, fields: Parameters<Doing["lights"]>[0]) => doing?.lights(fields) ?? "";

function Input() {
	const t = useWords();
	const { lights, doing, machine, byPath } = useDesk();
	const mode = byPath.get(MODE);
	const disabled = doing === undefined;
	return (
		<>
			<Labelled label={t("input")}>
				{(id) => (
					<PathField
						disabled={disabled}
						field="input"
						files={false}
						id={id}
						onTake={(input) => take(doing, { input })}
						value={lights.input}
					/>
				)}
			</Labelled>
			{doing !== undefined && !machine && <p className={styles.quiet}>{t("machineWho")}</p>}
			<div className={styles.pair}>
				<Labelled label={t("object")}>
					{(id) => (
						<TextField
							disabled={disabled}
							field="object"
							id={id}
							onTake={(object) => take(doing, { object })}
							value={lights.object}
						/>
					)}
				</Labelled>
				{mode !== undefined && (
					<Labelled label={t("colorMode")}>{(id) => <ParamField id={id} param={mode} />}</Labelled>
				)}
				<Labelled hint={t("framesMinHint")} label={t("framesMin")}>
					{(id) => (
						<TextField
							disabled={disabled}
							field="framesMin"
							id={id}
							numeric
							onTake={(typed) => {
								const framesMin = Number(typed);
								if (!/^\d+$/.test(typed.trim()) || framesMin < 1) return t("refusal", "range", "≥ 1");
								return take(doing, { framesMin });
							}}
							value={String(lights.framesMin)}
						/>
					)}
				</Labelled>
			</div>
		</>
	);
}

/** The filters in short: with all their fields a few of them would run over the tile below. */
function FilterList({ onOpen }: { readonly onOpen: () => void }) {
	const t = useWords();
	const { lights, doing, valueAt } = useDesk();
	if (valueAt(MODE) !== '"MONO"') return null;
	const { filters } = lights;
	const asksFlats = valueAt(USE_FLAT) === "true" && filters.length > 1;
	return (
		<section aria-label={t("filters")} className={styles.filters}>
			<header className={styles.filtersHead}>
				<span>{t("filters")}</span>
				<Button data-edit-filters="" density="compact" hierarchy="secondary" onClick={onOpen}>
					{t(doing === undefined ? "filtersShow" : "filtersEdit")}
				</Button>
			</header>
			{filters.length === 0 ? (
				<p className={styles.quiet}>{t("filtersNone")}</p>
			) : (
				// biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls by keys
				<ul aria-label={t("filters")} className={styles.filterList} tabIndex={0}>
					{filters.map(({ id, name, folder, pattern, flat }) => (
						<li data-filter-line={name} key={id}>
							<b>{name || "–"}</b>
							<code>{[folder, pattern].filter(Boolean).join(": ") || t("filterInput")}</code>
							{asksFlats && (
								<span className={isOwn(flat) ? styles.quiet : styles.warning}>
									{t(isOwn(flat) ? "filterFlatOwn" : "filterFlatNone")}
								</span>
							)}
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function Filters() {
	const t = useWords();
	const { lights, doing, valueAt } = useDesk();
	if (valueAt(MODE) !== '"MONO"') return null;
	const disabled = doing === undefined;
	return (
		<fieldset className={styles.filters}>
			<legend>{t("filters")}</legend>
			{lights.filters.map((filter) => {
				const { id, name, folder, pattern } = filter;
				const set = (fields: Parameters<Doing["filter"]>[1]) => doing?.filter(id, fields) ?? "";
				return (
					<div className={styles.filter} data-filter={name} key={id}>
						<Labelled label={t("filterName")}>
							{(field) => (
								<TextField
									disabled={disabled}
									field="filter-name"
									id={field}
									onTake={(name) => set({ name })}
									value={name}
								/>
							)}
						</Labelled>
						<Labelled label={t("filterPattern")}>
							{(field) => (
								<TextField
									disabled={disabled}
									field="filter-pattern"
									id={field}
									mono
									onTake={(pattern) => set({ pattern })}
									value={pattern}
								/>
							)}
						</Labelled>
						<Labelled label={t("filterFolder")}>
							{(field) => (
								<PathField
									disabled={disabled}
									files={false}
									id={field}
									onTake={(folder) => set({ folder })}
									value={folder}
								/>
							)}
						</Labelled>
						<FilterFlat disabled={disabled} filter={filter} onTake={(flat) => set({ flat })} />
						{doing !== undefined && (
							<Button density="compact" hierarchy="tertiary" onClick={() => void set(null)}>
								{t("removeFilter", name)}
							</Button>
						)}
					</div>
				);
			})}
			{doing !== undefined && (
				<Button data-add-filter="" density="compact" hierarchy="secondary" onClick={() => void doing.addFilter()}>
					{t("addFilter")}
				</Button>
			)}
			<small className={styles.quiet}>{t("filtersHint")}</small>
		</fieldset>
	);
}

function ScanButton() {
	const t = useWords();
	const { scan, doing, machine, runs, folders } = useDesk();
	const [asking, setAsking] = useState(false);
	const [error, setError] = useState("");
	const [sending, setSending] = useState(false);
	if (doing === undefined || !machine) return null;
	const begin = async (besideRun: boolean) => {
		setAsking(false);
		setSending(true);
		const outcome = await doing.scan(folders, besideRun);
		setSending(false);
		setError(outcome.ok ? "" : outcome.error);
	};
	const busy = sending || scan.state === "running";
	return (
		<>
			{asking ? (
				<div className={styles.ask} role="alert">
					<p>{t(runs === "unknown" ? "runsUnknown" : "runGoesOn")}</p>
					<div className={styles.actions}>
						<Button data-scan-beside="" hierarchy="secondary" onClick={() => void begin(true)}>
							{t("scanBesideRun")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => setAsking(false)}>
							{t("cancel")}
						</Button>
					</div>
				</div>
			) : (
				<div className={styles.actions}>
					<Button
						data-scan=""
						disabled={folders.length === 0}
						hierarchy="primary"
						onClick={() => (runs !== "none" ? setAsking(true) : void begin(false))}
						pending={busy}
					>
						{t(scan.state === "none" ? "scan" : "scanAgain")}
					</Button>
				</div>
			)}
			{error !== "" && (
				<p className={styles.error} role="alert">
					{error}
				</p>
			)}
		</>
	);
}

/** What the table's last scan found, or how it ended. */
function Found() {
	const t = useWords();
	const { scan, found } = useDesk();
	const { state, message, result } = scan;
	if (state === "none") return <p className={styles.quiet}>{t("noScan")}</p>;
	if (state === "running") return <output className={styles.block}>{t("scanRunning")}</output>;
	if (state === "unclear") return <p className={styles.warning}>{t("scanUnclear")}</p>;
	if (state === "lost") return <p className={styles.warning}>{t("scanLost")}</p>;
	if (result === null) return <p className={styles.warning}>{t("scanFailed", message)}</p>;
	return (
		<div data-scan-result="">
			{found === null && <p className={styles.warning}>{t("scanOther")}</p>}
			{result.errors.map((error) => (
				<p className={styles.error} key={error} lang="en">
					{error}
				</p>
			))}
			{result.warnings.map((warning) => (
				<p className={styles.warning} key={warning} lang="en">
					{warning}
				</p>
			))}
			<Facts rows={factsOf(t, result)} />
			{result.folders.length > 1 && (
				<ul className={styles.plain}>
					{result.folders.map(({ folder, frames }) => (
						<li key={folder}>
							<code>{folder}</code>: {t("framesCount", t("number", frames, 0))}
						</li>
					))}
				</ul>
			)}
			<p className={styles.quiet}>
				{dayTime(result.at)}, {headersWords(t, result)}
			</p>
		</div>
	);
}

export const headersWords = (t: Words, { looked, frames }: ScanResult) =>
	looked < frames ? t("fromHeadersOf", t("number", looked, 0)) : t("fromHeaders");

export function rangeWords(t: Words, range: ScanResult["exposure"], unit: (number: string) => string): string | null {
	if (range === null) return null;
	const [low, high] = [t("number", range.low, 2), t("number", range.high, 2)];
	return unit(low === high ? low : t("range", low, high));
}

function factsOf(t: Words, result: ScanResult) {
	const { width, height, namedExposure, namedGain } = result;
	const told = (header: string | null, name: string | null) => {
		if (header !== null) return header;
		if (name !== null) return `${name} (${t("fromName")})`;
		return <span className={styles.quiet}>{t("notTold")}</span>;
	};
	const seconds = (n: string) => t("seconds", n);
	const plain = (n: string) => n;
	return [
		[t("frames"), t("number", result.frames, 0)],
		[
			t("exposure"),
			told(
				rangeWords(t, result.exposure, seconds),
				namedExposure === null ? null : seconds(t("number", namedExposure, 2)),
			),
		],
		[t("gain"), told(rangeWords(t, result.gain, plain), namedGain === null ? null : t("number", namedGain, 2))],
		[
			t("temperature"),
			told(
				rangeWords(t, result.temperature, (n) => t("celsius", n)),
				null,
			),
		],
		[
			t("imageSize"),
			told(width === null || height === null ? null : `${t("number", width, 0)} × ${t("number", height, 0)}`, null),
		],
		[t("foundMode"), told(result.colorMode, null)],
		[t("bayer"), told(result.bayer, null)],
		[t("camera"), told(result.camera, null)],
	] as const;
}
