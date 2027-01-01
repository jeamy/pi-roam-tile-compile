// The calibration: Bias, Dark and Flat, each a folder or a master, in the same draft the parameters edit. The dark is
// compared with the lights by what headers and names say; what neither says is named, never assumed.

import { Button } from "@earendil-works/elanor-react";
import { FLAT_PATTERN, isOwn } from "../config/flats.ts";
import { rowsOf } from "../config/lights.ts";
import {
	exposureTolerance,
	fitsWithin,
	GAIN_TOLERANCE,
	type Range,
	TOLERANCES,
	type Tolerances,
	uncheckedBy,
} from "../config/match.ts";
import { namedIn } from "../config/named.ts";
import type { ScanResult } from "../contract.ts";
import { type Desk, useDesk } from "../desk.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { useWords, type Words } from "../words.ts";
import styles from "./desk.module.css";
import { Labelled, Switch } from "./fields.tsx";
import { headersWords, rangeWords } from "./lights.tsx";
import { ParamField } from "./param.tsx";

type Kind = "bias" | "dark" | "flat";
const KINDS: readonly Kind[] = ["dark", "bias", "flat"];
/** The folder's key isn't made like the others. */
const FOLDERS: Readonly<Record<Kind, string>> = { bias: "bias_dir", dark: "darks_dir", flat: "flats_dir" };

const at = (key: string) => `calibration.${key}`;
const isOn = ({ valueAt }: Desk, key: string) => valueAt(at(key)) === "true";
const textAt = ({ valueAt }: Desk, key: string) => {
	const json = valueAt(at(key));
	return json === undefined ? "" : String(JSON.parse(json));
};

/** What a kind's frames are taken from, `""` for nothing yet. */
const sourceOf = (desk: Desk, kind: Kind) =>
	textAt(desk, isOn(desk, `${kind}_use_master`) ? `${kind}_master` : FOLDERS[kind]);

/** The filters of a queue, each divided by its own flats, and how many of them have some. */
function flatFilters(desk: Desk) {
	const mode = desk.valueAt("data.color_mode") ?? '""';
	const filters = rowsOf(desk.lights, String(JSON.parse(mode)));
	return { filters: filters.length, own: filters.filter(({ flat }) => isOwn(flat)).length };
}

/** Whether `kind` is on with nothing to take its frames from. */
function lacksSource(desk: Desk, kind: Kind): boolean {
	if (!isOn(desk, `use_${kind}`) || sourceOf(desk, kind) !== "") return false;
	const { filters, own } = flatFilters(desk);
	return kind !== "flat" || own === 0 || own < filters;
}

/** How many kinds are on, and how many of those have nothing to take frames from. */
export const calibrationCounts = (desk: Desk) => ({
	calibrations: KINDS.filter((kind) => isOn(desk, `use_${kind}`)).length,
	sourceless: KINDS.filter((kind) => lacksSource(desk, kind)).length,
});

export function CalibrationTile() {
	return KINDS.map((kind) => <Source key={kind} kind={kind} />);
}

function Source({ kind }: { readonly kind: Kind }) {
	const t = useWords();
	const desk = useDesk();
	const { byPath, doing } = desk;
	const isTouched = useIsTouched();
	const use = at(`use_${kind}`);
	const useMaster = at(`${kind}_use_master`);
	if (!byPath.has(use)) return null; // a backend without it
	const on = isOn(desk, `use_${kind}`);
	const master = isOn(desk, `${kind}_use_master`);
	const source = byPath.get(at(master ? `${kind}_master` : FOLDERS[kind]));
	const missing = sourceOf(desk, kind) === "";
	const name = t(kind);
	const flatPattern = kind === "flat" && !master ? byPath.get(FLAT_PATTERN) : undefined;
	const { filters, own } = kind === "flat" ? flatFilters(desk) : { filters: 0, own: 0 };
	const isMissing = lacksSource(desk, kind);
	const toggle = (
		<Switch
			disabled={doing === undefined}
			field={use}
			label={name}
			on={on}
			onSwitch={(next) => void doing?.edit({ [use]: String(next) }, "hand")}
		/>
	);
	const from = (
		<select
			aria-label={`${name}: ${t("filterFolder")} / ${t("sourceMaster")}`}
			className={styles.input}
			data-field={useMaster}
			disabled={doing === undefined || !byPath.has(useMaster)}
			onChange={(event) => void doing?.edit({ [useMaster]: event.currentTarget.value }, "hand")}
			value={String(master)}
		>
			<option value="false">{t("sourceFolder")}</option>
			<option value="true">{t("sourceMaster")}</option>
		</select>
	);
	const settings = (
		<>
			{source !== undefined && <ParamField param={source} />}
			{flatPattern !== undefined && (
				<Labelled label={t("filterFlatPattern")}>{(id) => <ParamField id={id} param={flatPattern} />}</Labelled>
			)}
			{isMissing && <p className={styles.warning}>{t("sourceMissing")}</p>}
			{on && filters > 1 && (
				<p className={own < filters ? styles.warning : styles.quiet} data-flats-own={own}>
					{t("flatsPerFilter", own, filters)}
				</p>
			)}
			{kind === "dark" && on && !missing && <DarkMatch source={sourceOf(desk, "dark")} />}
			{kind === "dark" && <DarkScale />}
		</>
	);
	// A card of its own under a finger, and only its switch while it is off.
	return isTouched ? (
		<section aria-label={name} className={styles.sourceCard} data-source={kind}>
			<header>
				<b>{name}</b>
				{toggle}
			</header>
			{on ? (
				<>
					{from}
					{settings}
				</>
			) : (
				<p className={styles.quiet}>{t("unused")}</p>
			)}
		</section>
	) : (
		<section aria-label={name} className={styles.source} data-source={kind}>
			<header>
				{toggle}
				<b>{name}</b>
				{from}
			</header>
			{settings}
		</section>
	);
}

type Fact = {
	readonly what: string;
	readonly lights: string | null;
	readonly dark: string | null;
	readonly fits?: boolean;
	/** As people read it, with its unit. */
	readonly tolerance: string;
};

/** The tolerances the draft sets. */
function tolerancesOf({ valueAt }: Desk): Tolerances {
	const number = (key: string, otherwise: number) => {
		const value: unknown = JSON.parse(valueAt(at(key)) ?? "null");
		return typeof value === "number" ? value : otherwise;
	};
	return {
		exposurePercent: number("dark_match_exposure_tolerance_percent", TOLERANCES.exposurePercent),
		temperature: number("dark_match_temp_tolerance_c", TOLERANCES.temperature),
	};
}

/** What lights and dark say of themselves, side by side. */
function matchOf(t: Words, desk: Desk, found: ScanResult, source: string): readonly [Fact, Fact, Fact] {
	const { exposurePercent, temperature } = tolerancesOf(desk);
	const dark = namedIn(source.split(/[\\/]/).filter(Boolean).at(-1) ?? "");
	const fact = (
		what: string,
		header: ScanResult["exposure"],
		name: number | null,
		of: number | null,
		unit: (n: string) => string,
		tolerance: (lights: Range) => number,
		shown: string,
	): Fact => {
		const range = header ?? (name === null ? null : { low: name, high: name });
		const from = header === null ? t("fromName") : headersWords(t, found);
		return {
			what,
			tolerance: shown,
			lights: range === null ? null : `${rangeWords(t, range, unit)} (${from})`,
			dark: of === null ? null : `${unit(t("number", of, 2))} (${t("fromName")})`,
			...(range === null || of === null ? {} : { fits: fitsWithin(range, of, tolerance(range)) }),
		};
	};
	return [
		fact(
			t("exposure"),
			found.exposure,
			found.namedExposure,
			dark.exposure,
			(n) => t("seconds", n),
			(lights) => exposureTolerance(lights, exposurePercent),
			`${t("number", exposurePercent, 2)} %`,
		),
		fact(
			t("gain"),
			found.gain,
			found.namedGain,
			dark.gain,
			(n) => n,
			() => GAIN_TOLERANCE,
			t("number", GAIN_TOLERANCE, 2),
		),
		fact(
			t("temperature"),
			found.temperature,
			null,
			dark.temperature,
			(n) => t("celsius", n),
			() => temperature,
			t("celsius", t("number", temperature, 2)),
		),
	];
}

function DarkMatch({ source }: { readonly source: string }) {
	const t = useWords();
	const desk = useDesk();
	const { found } = desk;
	if (found === null) return <p className={styles.quiet}>{t("scanForMatch")}</p>;
	return (
		<ul className={styles.plain} data-dark-match="">
			{matchOf(t, desk, found, source).map(({ what, lights, dark, fits, tolerance }, at) => (
				<li data-fits={fits} data-match={MATCHED[at]} key={what}>
					{fits === undefined || lights === null || dark === null ? (
						<span className={styles.quiet}>
							{[lights === null && t("missingLights", what), dark === null && t("missingDark", what)]
								.filter(Boolean)
								.join("; ")}
						</span>
					) : (
						<>
							{what}: <b className={fits ? styles.good : styles.warning}>{t(fits ? "matches" : "differs")}</b>.{" "}
							{t("compared", lights, dark, tolerance)}
							<Unchecked what={MATCHED[at]!} />
						</>
					)}
				</li>
			))}
		</ul>
	);
}

/** What `matchOf` compares, in its order. */
const MATCHED = ["exposure", "gain", "temperature"] as const;

/** Says so where the run itself doesn't make this comparison. */
function Unchecked({ what }: { readonly what: (typeof MATCHED)[number] }) {
	const t = useWords();
	const by = uncheckedBy(what, useDesk().valueAt);
	if (by === undefined) return null;
	return (
		<span className={styles.quiet} data-unchecked="">
			{" "}
			{t("unchecked", by.path, t(by.on ? "on" : "off"))}
		</span>
	);
}

/** The switch for scaling the dark, and why it may be worth it. */
function DarkScale() {
	const t = useWords();
	const desk = useDesk();
	const { byPath, doing, found, open } = desk;
	const path = at("dark_scale");
	if (!byPath.has(path)) return null;
	const on = isOn(desk, "dark_scale");
	const source = sourceOf(desk, "dark");
	const temperature =
		found === null || source === "" || !isOn(desk, "use_dark") ? undefined : matchOf(t, desk, found, source)[2];
	const suggest = !on && temperature !== undefined && temperature.fits !== true;
	return (
		<>
			<div className={styles.switchLine}>
				<Switch
					disabled={doing === undefined}
					field={path}
					label={t("darkScale")}
					on={on}
					onSwitch={(next) => void doing?.edit({ [path]: String(next) }, "hand")}
				/>
				<span aria-hidden="true">{t("darkScale")}</span>
			</div>
			{suggest && (
				<div className={styles.note} data-suggest="dark_scale">
					<p>
						{temperature.fits === false
							? t("suggestScaleDiffers", t("number", tolerancesOf(desk).temperature, 2))
							: t("suggestScaleUnknown")}
					</p>
					<div className={styles.actions}>
						{doing !== undefined && (
							<Button
								density="compact"
								hierarchy="secondary"
								onClick={() => void doing.edit({ [path]: "true" }, "match")}
							>
								{t("apply")}
							</Button>
						)}
						<Button density="compact" hierarchy="tertiary" onClick={() => open(path)}>
							{t("why")}
						</Button>
					</div>
				</div>
			)}
		</>
	);
}

/** What is switched on, for the tile's head and the wire. */
export const calibrationState = (t: Words, desk: Desk): string =>
	KINDS.filter((kind) => isOn(desk, `use_${kind}`))
		.map((kind) => t(kind))
		.join(", ") || t("off");

export function calibrationWords(t: Words, desk: Desk): string {
	return KINDS.some((kind) => isOn(desk, `use_${kind}`)) ? calibrationState(t, desk) : t("calibrationOff");
}
