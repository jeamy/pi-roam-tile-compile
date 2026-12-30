// The calibration: Bias, Dark and Flat, each a folder or a master, in the same draft the parameters edit. The dark is
// compared with the lights by what headers and names say; what neither says is named, never assumed.
import { Button } from "@earendil-works/elanor-react";
import { namedIn } from "../config/named.ts";
import type { ScanResult } from "../contract.ts";
import { type Desk, useDesk } from "../desk.tsx";
import { useWords, type Words } from "../words.ts";
import styles from "./desk.module.css";
import { Switch } from "./fields.tsx";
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

export function CalibrationTile() {
	return KINDS.map((kind) => <Source key={kind} kind={kind} />);
}

function Source({ kind }: { readonly kind: Kind }) {
	const t = useWords();
	const desk = useDesk();
	const { byPath, doing } = desk;
	const use = at(`use_${kind}`);
	const useMaster = at(`${kind}_use_master`);
	if (!byPath.has(use)) return null; // a backend without it
	const on = isOn(desk, `use_${kind}`);
	const master = isOn(desk, `${kind}_use_master`);
	const source = byPath.get(at(master ? `${kind}_master` : FOLDERS[kind]));
	const missing = sourceOf(desk, kind) === "";
	const name = t(kind);
	return (
		<section aria-label={name} className={styles.source} data-source={kind}>
			<header>
				<Switch
					disabled={doing === undefined}
					field={use}
					label={name}
					on={on}
					onSwitch={(next) => void doing?.edit({ [use]: String(next) }, "hand")}
				/>
				<b>{name}</b>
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
			</header>
			{source !== undefined && <ParamField param={source} />}
			{on && missing && <p className={styles.warning}>{t("sourceMissing")}</p>}
			{kind === "dark" && on && !missing && <DarkMatch source={sourceOf(desk, "dark")} />}
			{kind === "dark" && <DarkScale />}
		</section>
	);
}

type Fact = {
	readonly what: string;
	readonly lights: string | null;
	readonly dark: string | null;
	readonly fits?: boolean;
};

/** What lights and dark say of themselves, side by side. */
function matchOf(t: Words, found: ScanResult, source: string): Fact[] {
	const dark = namedIn(source.split(/[\\/]/).filter(Boolean).at(-1) ?? "");
	const fact = (
		what: string,
		header: ScanResult["exposure"],
		name: number | null,
		of: number | null,
		unit: (n: string) => string,
	): Fact => {
		const range = header ?? (name === null ? null : { low: name, high: name });
		const from = header === null ? t("fromName") : headersWords(t, found);
		return {
			what,
			lights: range === null ? null : `${rangeWords(t, range, unit)} (${from})`,
			dark: of === null ? null : `${unit(t("number", of, 2))} (${t("fromName")})`,
			// A hundredth: names and headers round differently.
			...(range === null || of === null
				? {}
				: { fits: Math.abs(range.low - of) <= 0.01 * of && Math.abs(range.high - of) <= 0.01 * of }),
		};
	};
	return [
		fact(t("exposure"), found.exposure, found.namedExposure, dark.exposure, (n) => t("seconds", n)),
		fact(t("gain"), found.gain, found.namedGain, dark.gain, (n) => n),
		fact(t("temperature"), found.temperature, null, dark.temperature, (n) => t("celsius", n)),
	];
}

function DarkMatch({ source }: { readonly source: string }) {
	const t = useWords();
	const { found } = useDesk();
	if (found === null) return <p className={styles.quiet}>{t("scanForMatch")}</p>;
	return (
		<ul className={styles.plain} data-dark-match="">
			{matchOf(t, found, source).map(({ what, lights, dark, fits }) => (
				<li data-fits={fits} key={what}>
					{fits === undefined || lights === null || dark === null ? (
						<span className={styles.quiet}>
							{[lights === null && t("missingLights", what), dark === null && t("missingDark", what)]
								.filter(Boolean)
								.join("; ")}
						</span>
					) : (
						<>
							{what} <b className={fits ? styles.good : styles.warning}>{t(fits ? "matches" : "differs")}</b>:{" "}
							{t("compared", lights, dark)}
						</>
					)}
				</li>
			))}
		</ul>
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
		found === null || source === "" || !isOn(desk, "use_dark") ? undefined : matchOf(t, found, source)[2]!;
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
					<p>{t(temperature.fits === false ? "suggestScaleDiffers" : "suggestScaleUnknown")}</p>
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
