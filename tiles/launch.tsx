// A new run, large: over which lights, with which config, where to, and what speaks against it. The server plans it anew
// with each change; only the last button of the confirmation starts anything, and with exactly what is shown.
import { Button } from "@earendil-works/elanor-react";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { type Difference, startChanges, startDiffers } from "../ai/acting.ts";
import { CarriedNote, Differences, useCardNote, useCarry } from "../ai/acting-card.tsx";
import { useCardConfig } from "../ai/card-config.ts";
import { useAiWords } from "../ai/state.tsx";
import { useDesk } from "../desk.tsx";
import type { ConfigChoice, StartPlan } from "../launch.ts";
import { Foot } from "../mobile/foot.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import type { Started } from "../run-control.ts";
import { ConfirmSheet, ErrorLine, useAction } from "../shell/page.ts";
import type { Arranger } from "../table-view.tsx";
import { dayTime, useWords } from "../words.ts";
import styles from "./launch.module.css";
import { LaunchNote, useLaunching, useLaunchWords } from "./launching.tsx";
import { shownValue, useLabel } from "./param.tsx";
import { Programs } from "./programs.tsx";
import { Free } from "./resume.tsx";

export function LaunchLarge(props: {
	/** Goes to the monitor, which follows what was started. */
	readonly onStarted: () => void;
	readonly onLights: () => void;
}) {
	const l = useLaunchWords();
	const { arrange } = useLaunching();
	if (arrange === undefined) return <p className={styles.note}>{l("who")}</p>;
	return <Planned {...props} arrange={arrange} />;
}

function Planned(props: { readonly arrange: Arranger; readonly onStarted: () => void; readonly onLights: () => void }) {
	const { arrange, onStarted, onLights } = props;
	const l = useLaunchWords();
	const { draft, lights, scan, config } = useDesk();
	const { launches } = useLaunching();
	const planning = useAction(arrange);
	const open = Object.keys(draft.edits).length;
	// Undefined until a person chose: then with the open changes, if there are some.
	const a = useAiWords();
	const { carried, drop } = useCarry();
	const card = carried?.want.kind === "start" ? carried : undefined;
	const differing = (plan: StartPlan | undefined) =>
		plan === undefined || plan.kind === "failed" || carried?.want.kind !== "start"
			? []
			: startDiffers(carried.want, plan, plan.config === "text");
	const [tried, setTried] = useState(0);
	const own = useCardConfig(card, null, arrange, tried, () => {});
	const note = useCardNote();
	// The AI's card is of the config as it is saved, or brings one of its own.
	const [chosen, setChosen] = useState<ConfigChoice | undefined>(
		card === undefined ? undefined : card.want.own === undefined ? "saved" : "text",
	);
	const wanted = chosen ?? "draft";
	const choice =
		(wanted === "draft" && open === 0) || (wanted === "text" && own.text === undefined) ? "saved" : wanted;
	/** What is sent besides the choice: the very text that is shown. */
	const given = choice === "text" && own.text !== undefined ? { text: own.text } : {};
	/** A filter to compute alone, by its id; `""` for all as a queue. */
	const [filter, setFilter] = useState("");
	const [plan, setPlan] = useState<StartPlan>();
	const [busy, setBusy] = useState(true);
	const [asking, setAsking] = useState(false);
	const [went, setWent] = useState<Started>();
	const look = useEffectEvent(async (isOld: () => boolean) => {
		setBusy(true);
		const result = await planning.overlap((ctx) => arrange.planStart({ config: choice, filter, ...given }, ctx));
		if (isOld()) return;
		setBusy(false);
		setPlan(result.kind === "done" ? result.value : undefined);
	});
	// Anew with whatever changes it: the lights, the scan, the config, the draft, a person who asks again.
	const stamp = JSON.stringify([lights, scan.state, scan.startedAt, config.stamp, config.values, draft.rev]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: what `look` reads is named here
	useEffect(() => {
		// Without the card's config it would be the plan of something else.
		if (own.isMissing) return;
		let old = false;
		const soon = setTimeout(() => void look(() => old), 200);
		setBusy(true);
		return () => {
			old = true;
			clearTimeout(soon);
		};
	}, [choice, filter, tried, stamp, launches.launch?.state, own.isMissing]);
	const isBusy = busy && own.error === undefined;
	const ready = plan !== undefined && plan.kind === "ready" && !busy;
	const isTouched = useIsTouched();
	const deciding = (
		<>
			<Button data-start-go="" disabled={!ready} hierarchy="primary" onClick={() => setAsking(true)}>
				{l("go")}
			</Button>
			<Button data-start-again="" disabled={isBusy} hierarchy="tertiary" onClick={() => setTried((n) => n + 1)}>
				{l("again")}
			</Button>
		</>
	);
	return (
		<div className={styles.start} data-start={isBusy ? "busy" : (plan?.kind ?? "none")}>
			{went !== undefined && (
				<output className={went.kind === "started" ? styles.good : styles.bad} data-start-went={went.kind}>
					{went.against === undefined
						? l("started", went.kind, went.words)
						: `${l("started", "blocked", "")} ${l("obstacle", went.against.code, went.against.what)}`}{" "}
					{went.kind === "card" && a("cardNow", went.card ?? "")}
				</output>
			)}
			<CarriedNote carried={card} differences={differing(plan)} />
			{launches.launch !== null && launches.launch.state !== "started" && <LaunchNote monitor={null} />}
			<ErrorLine text={own.error ?? planning.error} />
			<div className={styles.columns}>
				<div className={styles.column}>
					{plan !== undefined && plan.kind !== "failed" && (
						<Lights filter={filter} onFilter={setFilter} onLights={onLights} plan={plan} />
					)}
					<Config busy={busy} choice={choice} onChoice={setChosen} open={open} plan={plan} text={own.text} />
				</div>
				<div className={styles.column}>
					{plan !== undefined && plan.kind !== "failed" && <Target plan={plan} />}
					<Panel title={l("checks")}>
						{isBusy ? (
							<output>{l("reading")}</output>
						) : plan === undefined || plan.kind === "failed" ? (
							<output className={styles.bad}>{l("failed")}</output>
						) : (
							<Verdict arrange={arrange} onFreed={() => setTried((n) => n + 1)} plan={plan} />
						)}
						{!isTouched && <div className={styles.actions}>{deciding}</div>}
					</Panel>
				</div>
			</div>
			{isTouched && <Foot>{deciding}</Foot>}
			{asking && plan !== undefined && (
				<Confirm
					arrange={arrange}
					card={card?.card}
					text={own.text}
					differing={differing}
					onClose={() => setAsking(false)}
					onWent={(went, of) => {
						setWent(went);
						const folders = [...new Set(of.items.map(({ folder }) => folder))].join(", ");
						const what = a("startSent", went.run ?? "", folders, startChanges(of));
						if (card !== undefined && note({ title: card.title, what, differences: differing(of) }, went)) drop();
						if (went.kind === "started") onStarted();
						else setTried((n) => n + 1);
					}}
					plan={plan}
				/>
			)}
		</div>
	);
}

/** The one place a run is started from: with the plan as it was when this opened. */
function Confirm(props: {
	readonly plan: StartPlan;
	readonly arrange: Arranger;
	/** The AI's card it was opened from. */
	readonly card: string | undefined;
	/** The config that card brings, for the plan that is of it. */
	readonly text: string | undefined;
	readonly differing: (plan: StartPlan) => readonly Difference[];
	readonly onClose: () => void;
	readonly onWent: (went: Started, plan: StartPlan) => void;
}) {
	const { arrange, differing, onClose, onWent } = props;
	const [card] = useState(props.card);
	const [text] = useState(props.text);
	const l = useLaunchWords();
	const t = useWords();
	// What a person reads here is what is started, whatever is planned behind it meanwhile.
	const [plan] = useState(props.plan);
	const [beside, setBeside] = useState(false);
	const [missed, setMissed] = useState(false);
	const { config, filter, token, others, items, queue, name, changes } = plan;
	const files = items.reduce((sum, item) => sum + (item.files ?? 0), 0);
	const words = changes.length === 0 ? "configOnly" : config === "saved" ? "configSaved" : undefined;
	const configured =
		config === "text"
			? l("configText", changes.length)
			: words === undefined
				? l("configDraft", changes.length)
				: l(words).replace(/\.$/, "");
	return (
		<ConfirmSheet
			act={l("confirmGo")}
			danger={false}
			data={{ "data-start-confirm": "" }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				if (others.length > 0 && !beside) {
					setMissed(true);
					throw new Error(l("started", "beside", ""));
				}
				const of = {
					...(card === undefined ? {} : { card }),
					...(config === "text" && text !== undefined ? { text } : {}),
				};
				onWent(await arrange.startRun({ config, filter, token, besideRun: beside, ...of }, ctx), plan);
			}}
			text={l("confirmText", name, l("filesCount", t("number", files, 0)), configured)}
			title={queue ? l("confirmQueue", items.length) : l("confirmTitle")}
		>
			<Differences list={differing(plan)} />
			<ul className={styles.list}>
				{items.map(({ filter, folder, pattern }, at) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: two filters may be alike in all
					<li key={at}>
						{queue && `${l(plan.mode === "MONO" ? "filter" : "folderRun", filter || String(at + 1))}: `}
						<code>{pattern === "" ? folder : `${folder}: ${pattern}`}</code>
					</li>
				))}
			</ul>
			{config === "text" && <Changes list={changes} />}
			<Programs list={plan.programs} />
			{others.length > 0 && (
				<>
					<p className={styles.warning}>{l("others", others.join(", "))}</p>
					<label className={styles.tick}>
						<input
							aria-invalid={missed && !beside}
							checked={beside}
							data-start-beside=""
							onChange={(event) => setBeside(event.currentTarget.checked)}
							type="checkbox"
						/>
						{l("confirmBeside")}
					</label>
				</>
			)}
		</ConfirmSheet>
	);
}

function Lights(props: {
	readonly plan: StartPlan;
	readonly filter: string;
	readonly onFilter: (filter: string) => void;
	readonly onLights: () => void;
}) {
	const { plan, filter, onFilter, onLights } = props;
	const l = useLaunchWords();
	const t = useWords();
	const { items, queue, mode, scan, calibration, filters } = plan;
	const files = (n: number | null) => (n === null ? "–" : t("number", n, 0));
	return (
		<Panel title={l("what")}>
			{filters.length > 0 && (
				<fieldset className={styles.choices} data-start-filter={filter}>
					<legend>{l(mode === "MONO" ? "filters" : "folders")}</legend>
					{[{ id: "", name: "" }, ...filters].map(({ id, name }) => (
						<label className={styles.tick} key={id}>
							<input
								checked={filter === id}
								name="start-filter"
								onChange={() => onFilter(id)}
								type="radio"
								value={id === "" ? "all" : name}
							/>
							{id === ""
								? l(mode === "MONO" ? "filtersAll" : "foldersAll", filters.length)
								: l(mode === "MONO" ? "filterAlone" : "folderAlone", name)}
						</label>
					))}
				</fieldset>
			)}
			{items.map(({ filter, folder, pattern, files: n, flat }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: two filters may be alike in all
				<div data-start-item={filter} key={at}>
					{queue && <h4>{l(mode === "MONO" ? "filter" : "folderRun", filter || String(at + 1))}</h4>}
					<Facts
						rows={[
							[l("folder"), <code key="folder">{folder || "–"}</code>],
							...(pattern === "" ? [] : [[l("pattern"), <code key="pattern">{pattern}</code>] as const]),
							[l("files"), files(n)],
							...(flat === "" || !queue
								? []
								: [[l("calibrationOf", "flat"), <code key="flat">{flat}</code>] as const]),
						]}
					/>
				</div>
			))}
			<Facts
				rows={[
					[l("mode"), mode || "–"],
					[
						l("scan"),
						scan.state === "current" && scan.frames !== null
							? l("scanCurrent", t("number", scan.frames, 0), scan.mode ?? "–", dayTime(scan.at))
							: l("scanNone"),
					],
					[
						l("calibration"),
						calibration.length === 0
							? l("calibrationNone")
							: calibration.map(({ kind, source }) => (
									<div key={kind}>
										{l("calibrationOf", kind)}:{" "}
										{kind === "flat" && queue && items.every(({ flat }) => flat !== "") ? (
											l("flatsEach")
										) : (
											<code>{source || "–"}</code>
										)}
									</div>
								)),
					],
				]}
			/>
			<Button density="compact" hierarchy="tertiary" onClick={onLights}>
				{l("lightsOpen")}
			</Button>
		</Panel>
	);
}

function Config(props: {
	readonly plan: StartPlan | undefined;
	readonly choice: ConfigChoice;
	readonly open: number;
	/** The config the AI's card brings. */
	readonly text: string | undefined;
	readonly busy: boolean;
	readonly onChoice: (choice: ConfigChoice) => void;
}) {
	const { plan, choice, open, text, busy, onChoice } = props;
	const l = useLaunchWords();
	const { last = null, queue = false, changes = [] } = plan ?? {};
	return (
		<Panel title={l("config")}>
			{open === 0 && text === undefined ? (
				<p data-start-config="saved">{l("configOnly")}</p>
			) : (
				<fieldset className={styles.choices} data-start-config={choice}>
					<legend className={styles.hidden}>{l("config")}</legend>
					{(
						[
							...(text === undefined ? [] : ["text" as const]),
							...(open === 0 ? [] : ["draft" as const]),
							"saved",
						] as const
					).map((one) => (
						<label className={styles.tick} key={one}>
							<input
								checked={choice === one}
								name="start-config"
								onChange={() => onChoice(one)}
								type="radio"
								value={one}
							/>
							{one === "text"
								? plan?.config === "text" && !busy
									? l("configText", changes.length)
									: l("configCard")
								: one === "draft"
									? l("configDraft", open)
									: l(open === 0 ? "configOnly" : "configSaved")}
						</label>
					))}
				</fieldset>
			)}
			{choice !== "saved" && plan?.config === choice && <Changes list={changes} />}
			{choice === "text" && (
				<details className={styles.more} data-start-text="">
					<summary>{l("configWhole")}</summary>
					<pre data-selectable="">{text}</pre>
				</details>
			)}
			<p className={styles.note}>{l("configNote")}</p>
			{plan !== undefined && plan.kind !== "failed" && (
				<div data-start-last="">
					<h4>{last === null ? l(queue ? "lastQueue" : "lastNone") : l("last", last.run, dayTime(last.at))}</h4>
					{last !== null &&
						(last.changes.length === 0 ? (
							<p>{l("lastSame")}</p>
						) : (
							<details className={styles.more} open={last.changes.length <= 12}>
								<summary>{l("lastCount", last.changes.length)}</summary>
								<Changes list={last.changes} />
							</details>
						))}
				</div>
			)}
		</Panel>
	);
}

function Changes({ list }: { readonly list: StartPlan["changes"] }) {
	const t = useWords();
	const label = useLabel();
	if (list.length === 0) return null;
	return (
		<ul className={styles.list}>
			{list.map(({ key, before, after }) => (
				<li data-start-change={key} key={key}>
					{label(key)}: {shownValue(t, before)} → <b>{shownValue(t, after)}</b>
				</li>
			))}
		</ul>
	);
}

function Target({ plan: { runsDir, ownRunsDir, name, queue } }: { readonly plan: StartPlan }) {
	const l = useLaunchWords();
	return (
		<Panel title={l("target")}>
			<Facts
				rows={[
					[
						l("runsDir"),
						runsDir === "" ? (
							l("unknownDir")
						) : (
							<>
								<code>{runsDir}</code>
								{!ownRunsDir && ` (${l("ownDir")})`}
							</>
						),
					],
					[l("name"), <code key="name">{l(queue ? "nameQueue" : "nameOf", name)}</code>],
					[l("space"), l("spaceUnknown")],
				]}
			/>
		</Panel>
	);
}

function Verdict(props: { readonly plan: StartPlan; readonly arrange: Arranger; readonly onFreed: () => void }) {
	const { plan, arrange, onFreed } = props;
	const { held } = plan;
	const confirming = useAction(arrange);
	const l = useLaunchWords();
	const { kind, obstacles, hints, errors, warnings, pathIssues, others } = plan;
	return (
		<>
			<output className={kind === "ready" ? styles.good : styles.bad}>
				{l(kind === "ready" ? "ready" : "blocked")}
			</output>
			<ul className={styles.list}>
				{obstacles.map(({ code, what }) => (
					<li className={styles.bad} data-start-obstacle={code} key={`${code} ${what}`}>
						{l("obstacle", code, what)}
					</li>
				))}
			</ul>
			<Programs
				confirm={async ({ key, value }) => {
					const result = await confirming.run((ctx) => arrange.confirmProgram({ path: key, value }, ctx));
					if (result.kind !== "done") return result.kind === "failed" ? result.error : "";
					// The plan is made anew.
					onFreed();
					return "";
				}}
				list={plan.programs}
			/>
			{held !== null && (
				<Free
					arrange={arrange}
					look={(ctx) => arrange.lookUnclear({ run: held }, ctx)}
					onFreed={onFreed}
					release={(token, gone, ctx) => arrange.releaseUnclear({ run: held, token, gone }, ctx)}
				/>
			)}
			{others.length > 0 && (
				<p className={styles.warning} data-start-others="">
					{l("others", others.join(", "))}
				</p>
			)}
			{hints.length > 0 && (
				<>
					<h4>{l("hints")}</h4>
					<ul className={styles.list}>
						{hints.map(({ code, what }) => (
							<li data-start-hint={code} key={`${code} ${what}`}>
								{l("hint", code, what)}
							</li>
						))}
					</ul>
				</>
			)}
			<Said list={errors} title={l("errors")} />
			<Said list={warnings} title={l("warnings")} />
			<Said list={pathIssues} title={l("pathIssues")} />
		</>
	);
}

function Said({ title, list }: { readonly title: string; readonly list: readonly string[] }) {
	if (list.length === 0) return null;
	return (
		<>
			<h4>{title}</h4>
			<ul className={styles.list} lang="en">
				{list.map((one) => (
					<li key={one}>{one}</li>
				))}
			</ul>
		</>
	);
}

const Facts = ({ rows }: { readonly rows: readonly (readonly [string, ReactNode])[] }) => (
	<dl className={styles.facts}>
		{rows.map(([name, value]) => [<dt key={`${name} name`}>{name}</dt>, <dd key={name}>{value}</dd>])}
	</dl>
);

const Panel = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
	<section className={styles.panel}>
		<h3>{title}</h3>
		{children}
	</section>
);
