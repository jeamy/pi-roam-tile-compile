// The parameters: a few at a glance in the small tile; large, all of them by group with their help, presets, and the way
// back to the backend. Both edit the table's one draft.
import { Button } from "@earendil-works/elanor-react";
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Param } from "../config/catalog.ts";
import { SITUATION_IDS, situationValues } from "../config/draft.ts";
import { groupOf, isUsed, KEY_PARAMS, search } from "../config/groups.ts";
import { FEW_FRAMES } from "../config/situations.ts";
import { useDesk } from "../desk.tsx";
import { Foot } from "../mobile/foot.tsx";
import { Full, useFull } from "../mobile/full.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { useWords } from "../words.ts";
import styles from "./desk.module.css";
import { ParamHelp, ParamRow, shownValue, useLabel } from "./param.tsx";
import { ApplyToRun } from "./run-control.tsx";
import { ForeignChanges, SavePanel } from "./save-panel.tsx";
import { Template } from "./template.tsx";
import { Versions } from "./versions.tsx";

export function ParametersTile({ onSearch }: { readonly onSearch: () => void }) {
	const t = useWords();
	const desk = useDesk();
	const { params, byPath, config, open } = desk;
	const [selected, setSelected] = useState<string>();
	if (params.length === 0) return <Unread />;
	return (
		<>
			{config.foreign !== null && <ForeignChanges />}
			<Button data-search-open="" hierarchy="secondary" onClick={onSearch}>
				{t("searchParameters", params.length)}
			</Button>
			<div className={styles.list}>
				{KEY_PARAMS.flatMap((path) => byPath.get(path) ?? []).map((param) => (
					<div key={param.path}>
						<ParamRow
							onSelect={() => setSelected(selected === param.path ? undefined : param.path)}
							param={param}
							selected={selected === param.path}
						/>
						{selected === param.path && <ParamHelp detailed={false} param={param} />}
					</div>
				))}
			</div>
			<FromLights />
			<Situations />
			<OpenChanges />
			<div className={styles.actions}>
				<Button data-to-save="" hierarchy="secondary" onClick={() => open("")}>
					{t("review")}
				</Button>
				{Object.keys(desk.draft.edits).length > 0 && <ApplyToRun />}
			</div>
		</>
	);
}

/** In the place of the parameters until the backend told them. */
function Unread() {
	const t = useWords();
	const { state } = useDesk().config;
	return <p className={styles.quiet}>{t(state === "failed" ? "configFailed" : "configReading")}</p>;
}

const SPECIAL = ["groupKey", "groupOther", "groupChanged"] as const;

export function ParametersLarge({ start }: { readonly start: string | undefined }) {
	const t = useWords();
	const desk = useDesk();
	const { params, byPath, help, draft, valueAt, config } = desk;
	const isTouched = useIsTouched();
	const begin = start === undefined || !byPath.has(start) ? undefined : start;
	const [group, setGroup] = useState<string>(
		start === "" ? "groupChanged" : begin === undefined ? "groupKey" : groupOf(begin),
	);
	const [picked, setPicked] = useState(begin);
	const [query, setQuery] = useState("");
	const [all, setAll] = useState(false);
	const looked = useDeferredValue(query.trim());
	const groups = useMemo(() => {
		const counts = new Map<string, number>();
		for (const { path } of params) counts.set(groupOf(path), (counts.get(groupOf(path)) ?? 0) + 1);
		return [...counts];
	}, [params]);
	const found = useMemo(() => (looked === "" ? undefined : search(params, help, looked)), [params, help, looked]);
	const other = params.filter(({ path, fallback }) => valueAt(path) !== fallback);
	const changed = params.filter(({ path }) => path in draft.edits);
	const method = String(JSON.parse(valueAt("bge.method") ?? '""'));
	const listed: readonly Param[] =
		found ??
		(group === "groupKey"
			? KEY_PARAMS.flatMap((path) => byPath.get(path) ?? [])
			: group === "groupOther"
				? other
				: group === "groupChanged"
					? changed
					: params.filter(({ path }) => groupOf(path) === group));
	const isGroup = found === undefined && !SPECIAL.some((name) => name === group);
	const shown = isGroup && !all ? listed.filter(({ path }) => isUsed(path, method) || path in draft.edits) : listed;
	const hidden = listed.length - shown.length;
	const selected = byPath.get(picked ?? "") ?? shown[0];

	const list = useRef<HTMLDivElement>(null);
	const helped = useRef<HTMLDivElement>(null);
	useEffect(() => {
		// Come from the small tile for one parameter: there it is.
		if (begin !== undefined)
			list.current?.querySelector(`[data-param="${CSS.escape(begin)}"]`)?.scrollIntoView({ block: "nearest" });
	}, [begin]);

	const searched = useRef("");
	useEffect(() => {
		// Another search, another list: it is shown from its first one on, below the field that stays.
		if (!isTouched || looked === searched.current) return;
		searched.current = looked;
		const under = list.current?.previousElementSibling?.getBoundingClientRect().bottom;
		const scrolled = list.current?.closest("[data-step-body]");
		if (under === undefined || !scrolled) return;
		const by = list.current!.getBoundingClientRect().top - under;
		if (by < 0) scrolled.scrollTop += by;
	}, [isTouched, looked]);

	if (params.length === 0) return <Unread />;
	const count = {
		groupKey: KEY_PARAMS.filter((path) => byPath.has(path)).length,
		groupOther: other.length,
		groupChanged: changed.length,
	};
	const pressed = (name: string) => found === undefined && group === name;
	const choose = (name: string) => {
		setGroup(name);
		setQuery("");
		setAll(false);
		setPicked(undefined);
	};
	const groupList = (
		<nav aria-label={t("groups")} className={isTouched ? styles.groupLine : styles.groups}>
			{SPECIAL.map((name) => (
				<button
					aria-pressed={pressed(name)}
					data-group={name}
					key={name}
					onClick={() => choose(name)}
					type="button"
				>
					{t(name)} <span>{count[name]}</span>
				</button>
			))}
			<hr />
			{groups.map(([name, size]) => (
				<button
					aria-pressed={pressed(name)}
					data-group={name}
					key={name}
					onClick={() => choose(name)}
					type="button"
				>
					{name} <span>{size}</span>
				</button>
			))}
		</nav>
	);
	const searchField = (
		<input
			aria-label={t("searchLabel")}
			className={styles.input}
			data-search=""
			// biome-ignore lint/a11y/noAutofocus: who comes for the search types at once; under a finger a keyboard would come over the list
			autoFocus={start === undefined && !isTouched}
			onChange={(event) => setQuery(event.currentTarget.value)}
			placeholder={t("searchParameters", params.length)}
			type="search"
			value={query}
		/>
	);
	const foundWords = (
		<>{found !== undefined && <output className={styles.block}>{t("found", found.length)}</output>}</>
	);
	const noneShown = (
		<>
			{shown.length === 0 && (
				<p className={styles.quiet}>
					{t(found === undefined && group === "groupChanged" ? "noChanges" : "noneFound")}
				</p>
			)}
			{hidden > 0 && (
				<p className={styles.quiet}>
					{t("hidden", hidden, method)}{" "}
					<button className={styles.link} data-show-hidden="" onClick={() => setAll(true)} type="button">
						{t("showHidden")}
					</button>
				</p>
			)}
		</>
	);
	if (isTouched) {
		return (
			<>
				{config.foreign !== null && <ForeignChanges />}
				<FromLights />
				<div className={styles.seek}>
					{searchField}
					{groupList}
				</div>
				<section className={styles.pane} ref={list}>
					{foundWords}
					<div data-param-list="">
						{shown.map((param) => {
							const isOpen = picked === param.path;
							return (
								<Fragment key={param.path}>
									<ParamRow
										onSelect={() => setPicked(isOpen ? undefined : param.path)}
										param={param}
										selected={isOpen}
									/>
									{isOpen && (
										<div className={styles.helpBelow}>
											<ParamHelp detailed param={param} />
										</div>
									)}
								</Fragment>
							);
						})}
					</div>
					{noneShown}
				</section>
				<details className={`${styles.pane} ${styles.more}`} data-more-values="">
					<summary>{t("suggestions")}</summary>
					<Situations />
					<Presets />
				</details>
				{config.unknown.length > 0 && <p className={styles.quiet}>{t("unknownKeys", config.unknown.join(", "))}</p>}
				<ChangesFoot />
			</>
		);
	}
	return (
		<>
			{config.foreign !== null && <ForeignChanges />}
			<div className={styles.workbench}>
				{groupList}
				<section className={styles.pane} ref={list}>
					{searchField}
					{foundWords}
					<div className={styles.list} data-param-list="">
						{shown.map((param) => (
							<ParamRow
								key={param.path}
								onSelect={() => {
									setPicked(param.path);
									// Where the help stands below the list, it is brought into view.
									requestAnimationFrame(() => helped.current?.scrollIntoView({ block: "nearest" }));
								}}
								param={param}
								selected={selected?.path === param.path}
							/>
						))}
					</div>
					{noneShown}
				</section>
				<div className={styles.pane} ref={helped}>
					{selected !== undefined && <ParamHelp detailed param={selected} />}
				</div>
			</div>
			<div className={styles.columns}>
				<section className={styles.pane}>
					<h3>{t("suggestions")}</h3>
					<FromLights />
					<Situations />
					<Presets />
				</section>
				<SavePanel />
			</div>
			{config.unknown.length > 0 && <p className={styles.quiet}>{t("unknownKeys", config.unknown.join(", "))}</p>}
		</>
	);
}

/** How many changes are open, and the way to their check, over a phone's whole page. */
function ChangesFoot() {
	const t = useWords();
	const { draft, doing } = useDesk();
	const full = useFull();
	const changes = Object.keys(draft.edits).length;
	return (
		<Foot>
			<output className={changes === 0 ? styles.quiet : styles.grow} data-open-changes={changes}>
				{t("changesCount", changes)}
			</output>
			{doing !== undefined && changes > 0 && (
				<Button data-review-open="" hierarchy="primary" onClick={full.show}>
					{t("review")}
				</Button>
			)}
			{full.isOpen && (
				<Full onClose={full.close} title={t("review")}>
					<SavePanel />
				</Full>
			)}
		</Foot>
	);
}

/** The draft's changes in one line, each in the small tile. */
function OpenChanges() {
	const t = useWords();
	const label = useLabel();
	const { draft, doing, savedOf } = useDesk();
	const edits = Object.entries(draft.edits);
	if (edits.length === 0) return <p className={styles.quiet}>{t("noChanges")}</p>;
	return (
		<details className={styles.changes} data-changes="">
			<summary>{t("changesCount", edits.length)}</summary>
			<ul className={styles.plain}>
				{edits.map(([path, { json }]) => (
					<li key={path}>
						{label(path)}: {shownValue(t, savedOf(path))} → <b>{shownValue(t, json)}</b>
					</li>
				))}
			</ul>
			{doing !== undefined && (
				<Button density="compact" hierarchy="tertiary" onClick={() => void doing.clear()}>
					{t("undoAll")}
				</Button>
			)}
		</details>
	);
}

function Situations() {
	const t = useWords();
	const label = useLabel();
	const { draft, byPath, doing, valueAt } = useDesk();
	const conflicts = [...situationValues(draft.situations, byPath)].filter(([path, values]) => {
		const own = draft.edits[path];
		return values.length > 1 || (own !== undefined && own.from !== "situation" && own.json !== values[0]!.json);
	});
	return (
		<>
			<fieldset className={styles.chips}>
				<legend>{t("situationsAsk")}</legend>
				{SITUATION_IDS.map((id) => (
					<button
						aria-pressed={draft.situations.includes(id)}
						className={styles.chip}
						data-situation={id}
						disabled={doing === undefined}
						key={id}
						onClick={() => void doing?.situation(id, !draft.situations.includes(id))}
						type="button"
					>
						{t("situation", id)}
					</button>
				))}
			</fieldset>
			{conflicts.length > 0 && (
				<div className={styles.note} data-conflicts="">
					<p>{t("conflicts")}</p>
					{conflicts.map(([path, values]) => (
						<fieldset className={styles.chips} data-conflict={path} key={path}>
							<legend>{label(path)}</legend>
							{values.map(({ json, typed, by }) => (
								<button
									aria-pressed={valueAt(path) === json}
									className={styles.chip}
									disabled={doing === undefined}
									key={json}
									onClick={() => void doing?.edit({ [path]: typed }, "hand")}
									type="button"
								>
									{shownValue(t, json)}
									<small>{by.map((id) => t("situation", id)).join(", ")}</small>
								</button>
							))}
						</fieldset>
					))}
					<p className={styles.quiet}>{t("ownKept")}</p>
				</div>
			)}
		</>
	);
}

/** What the scan's facts speak for. Nothing of it is taken before it is pressed. */
function FromLights() {
	const t = useWords();
	const { found, draft, doing, valueAt, byPath } = useDesk();
	if (found === null) return null;
	const offers: { key: string; words: string; take: () => void }[] = [];
	const { frames, colorMode, bayer } = found;
	if (frames > 0 && frames < FEW_FRAMES && !draft.situations.includes("fewFrames")) {
		const take = () => void doing?.situation("fewFrames", true);
		offers.push({ key: "fewFrames", words: t("suggestFew", t("number", frames, 0), FEW_FRAMES), take });
	}
	const set = (path: string, value: string, words: string) => {
		offers.push({ key: path, words, take: () => void doing?.edit({ [path]: value }, "match") });
	};
	const mode = "data.color_mode";
	const allowed = byPath.get(mode)?.choices.includes(JSON.stringify(colorMode)) === true;
	if (colorMode !== null && allowed && valueAt(mode) !== JSON.stringify(colorMode))
		set(mode, colorMode, t("suggestMode", colorMode, shownValue(t, valueAt(mode))));
	const pattern = valueAt("data.bayer_pattern");
	// `auto` leaves it to the headers: nothing to say then.
	if (bayer !== null && pattern !== undefined && !['"auto"', '"NONE"', JSON.stringify(bayer)].includes(pattern)) {
		set("data.bayer_pattern", bayer, t("suggestBayer", bayer, shownValue(t, pattern)));
	}
	return offers.map(({ key, words, take }) => (
		<div className={styles.note} data-carries="frames" data-suggest={key} key={key}>
			<p>
				{t("ofLights")}: {words}
			</p>
			{doing !== undefined && (
				<Button density="compact" hierarchy="secondary" onClick={take}>
					{t("apply")}
				</Button>
			)}
		</div>
	));
}

function Presets() {
	const t = useWords();
	const { config, doing } = useDesk();
	const [preset, setPreset] = useState("");
	const [said, setSaid] = useState<{ readonly ok: boolean; readonly words: string }>();
	if (doing === undefined) return null;
	const load = async (name: string | null) => {
		const outcome = await doing.load(name);
		if (!outcome.ok) return setSaid({ ok: false, words: outcome.error });
		const { changed, unknown, programs } = outcome.value;
		const not = programs.length === 0 ? "" : ` ${t("loadedPrograms", programs.join(", "))}`;
		const left = `${unknown.length === 0 ? "" : ` ${t("loadedUnknown", unknown.join(", "))}`}${not}`;
		setSaid({ ok: true, words: `${t("loaded", changed)}${left}` });
	};
	return (
		<div className={styles.presets}>
			<h4>{t("presets")}</h4>
			{config.presets.length > 0 && (
				<div className={styles.actions}>
					<select
						aria-label={t("presetChoose")}
						className={styles.input}
						data-preset=""
						onChange={(event) => setPreset(event.currentTarget.value)}
						value={preset}
					>
						<option value="">{t("presetChoose")}</option>
						{config.presets.map((name) => (
							<option key={name} value={name}>
								{name}
							</option>
						))}
					</select>
					<Button
						data-load-preset=""
						disabled={preset === ""}
						hierarchy="secondary"
						onClick={() => void load(preset)}
					>
						{t("presetLoad")}
					</Button>
				</div>
			)}
			{config.run !== null && (
				<Button density="compact" hierarchy="tertiary" onClick={() => void load(null)}>
					{t("runLoad")}
				</Button>
			)}
			<p className={styles.quiet}>{t("presetHint")}</p>
			{said !== undefined && <output className={said.ok ? styles.block : styles.error}>{said.words}</output>}
			<Versions />
			<Template />
		</div>
	);
}
