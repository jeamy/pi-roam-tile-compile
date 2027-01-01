// The resume of the shown run, large: which open changes it takes over, where it begins, what is computed and replaced,
// and what speaks against it. Each choice is planned anew by the server; only the last button of the confirmation
// starts anything, and with exactly what is shown.

import { Button } from "@earendil-works/elanor-react";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { type Difference, resumeDiffers } from "../ai/acting.ts";
import { CarriedNote, Differences, useCardNote, useCarry } from "../ai/acting-card.tsx";
import { useCardConfig } from "../ai/card-config.ts";
import { useAiWords } from "../ai/state.tsx";
import { type Entry, isEarlier } from "../config/resume.ts";
import { configMessages } from "../config-messages.ts";
import type { Monitor } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { Foot } from "../mobile/foot.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { usePreviewWords } from "../preview/words.ts";
import type { Obstacle, Option, Plan, Released, Started, Unclear } from "../run-control.ts";
import { ConfirmSheet, ErrorLine, useAction, useMessages } from "../shell/page.ts";
import type { Arranger } from "../table-view.tsx";
import { clock, useWords, type Words } from "../words.ts";
import { shownValue, useLabel } from "./param.tsx";
import { Path } from "./path.tsx";
import { Programs } from "./programs.tsx";
import styles from "./resume.module.css";
import { ConfigText } from "./resume-text.tsx";
import { useControl, useResumeWords } from "./run-control.tsx";
import { type Pick, pickOf, picksOf, reconciled, type Selection } from "./selection.ts";

export function ResumeLarge(props: {
	readonly monitor: Monitor;
	readonly selection: Selection;
	readonly onSelect: (next: Selection) => void;
	/** Goes back to the monitor, which follows what was started. */
	readonly onStarted: () => void;
}) {
	const p = useResumeWords();
	const { arrange } = useControl();
	if (arrange === undefined) return <p className={styles.note}>{p("who")}</p>;
	return <Planned {...props} arrange={arrange} />;
}

/** What a call of the table is made with. */
type CallContext = Parameters<Arranger["lookUnclear"]>[1];

function Planned(props: {
	readonly monitor: Monitor;
	readonly selection: Selection;
	readonly onSelect: (next: Selection) => void;
	readonly arrange: Arranger;
	readonly onStarted: () => void;
}) {
	const { monitor, selection, onSelect, arrange, onStarted } = props;
	const p = useResumeWords();
	const c = useMessages(configMessages).t;
	const { draft } = useDesk();
	const planning = useAction(arrange);
	const [plan, setPlan] = useState<Plan>();
	const [busy, setBusy] = useState(true);
	const [tried, setTried] = useState(0);
	const [asking, setAsking] = useState(false);
	const [went, setWent] = useState<Started>();
	/** The config as written by hand, in the place of the chosen changes. */
	const [text, setText] = useState<string | null>(null);
	const label = useLabel();
	const { id, dir } = monitor.run;
	const { from, picked, unticked, had } = selection;
	const a = useAiWords();
	const { carried, drop } = useCarry();
	const card = carried?.want.kind === "resume" ? carried : undefined;
	const differing = (plan: Plan | undefined) =>
		plan === undefined || carried?.want.kind !== "resume" || plan.from === null
			? []
			: resumeDiffers(carried.want, plan, text !== null && text === own.text);
	const own = useCardConfig(card, { id, dir }, arrange, tried, setText);
	const note = useCardNote();
	/** What the plan is asked for, as one text: null for all changes that count. */
	const asked = JSON.stringify(picked === null ? null : Object.keys(picked));

	const look = useEffectEvent(async (isOld: () => boolean) => {
		setBusy(true);
		const paths = picked === null ? null : Object.keys(picked);
		const written = text === null ? {} : { text };
		const result = await planning.overlap((ctx) =>
			arrange.planResume({ run: { id, dir }, paths, from, ...written }, ctx),
		);
		if (isOld()) return;
		// A text's changes are not the picks: they stay as they were for when it is left.
		if (text === null && result.kind === "done" && result.value.kind !== "failed") {
			const next = reconciled(selection, result.value);
			if (next !== selection) {
				onSelect(next);
				// What was asked for is another by now: the plan of it follows.
				if (JSON.stringify(Object.keys(next.picked ?? {})) !== asked) return;
			}
		}
		setBusy(false);
		setPlan(result.kind === "done" ? result.value : undefined);
	});
	// Anew with each choice, and with whatever changes it: the draft, the run, a person who asks again.
	// biome-ignore lint/correctness/useExhaustiveDependencies: what `look` reads is named here
	useEffect(() => {
		// Without the card's config it would be the plan of something else.
		if (own.isMissing) return;
		let old = false;
		// A few ticks in a row are one question.
		const soon = setTimeout(() => void look(() => old), 200);
		setBusy(true);
		return () => {
			old = true;
			clearTimeout(soon);
		};
	}, [asked, from, text, tried, draft.rev, id, dir, monitor.state, own.isMissing]);

	const options = plan?.options ?? [];
	const toggle = (option: Option, on: boolean) => {
		const { key, from: needs } = option;
		const next: Record<string, Pick> = { ...(picked ?? picksOf(options)) };
		if (on) next[key] = pickOf(option);
		else delete next[key];
		// A phase chosen by hand stays, unless the change needs an earlier one.
		const earlier = on && needs !== null && from !== null && isEarlier(needs, from);
		const without = (list: readonly string[]) => list.filter((one) => one !== key);
		onSelect({
			...selection,
			...{ picked: next, from: earlier ? null : from, unticked: without(unticked), had: without(had) },
		});
	};
	const isBusy = busy && own.error === undefined;
	const ready = plan !== undefined && plan.kind === "ready" && !busy;
	const isTouched = useIsTouched();
	const deciding = (
		<>
			{plan?.from != null && (
				<Button data-resume-go="" disabled={!ready} hierarchy="primary" onClick={() => setAsking(true)}>
					{p("go", plan.from)}
				</Button>
			)}
			<Button data-resume-again="" disabled={isBusy} hierarchy="tertiary" onClick={() => setTried((n) => n + 1)}>
				{p("again")}
			</Button>
		</>
	);
	return (
		<div className={styles.resume} data-resume={isBusy ? "busy" : (plan?.kind ?? "none")}>
			{went !== undefined && (
				<output className={went.kind === "started" ? styles.good : styles.bad} data-went={went.kind}>
					{p("started", went.kind, went.words)} {went.kind === "card" && a("cardNow", went.card ?? "")}
				</output>
			)}
			<CarriedNote carried={card} differences={differing(plan)} />
			<ErrorLine text={own.error ?? planning.error} />
			{unticked.length > 0 && (
				<output className={styles.warning} data-unticked="">
					{p("unticked", unticked.map(label).join(", "))}
				</output>
			)}
			{had.length > 0 && (
				<output className={styles.note} data-had="">
					{p("had", had.map(label).join(", "))}
				</output>
			)}
			<div className={styles.columns}>
				<div className={styles.column}>
					{text === null ? (
						<Options busy={busy} onToggle={toggle} plan={plan} />
					) : (
						<Panel title={c("textChanges")}>
							<div data-text-changes="">
								<Changes list={plan?.options ?? []} />
							</div>
						</Panel>
					)}
					<ConfigText
						arrange={arrange}
						onText={(next) => {
							setText(next);
							// The text says itself from which phase on it counts.
							onSelect({ ...selection, from: null });
						}}
						run={{ id, dir }}
						text={text}
					/>
					<Entries busy={busy} onEntry={(from) => onSelect({ ...selection, from })} plan={plan} />
				</div>
				<div className={styles.column}>
					{plan !== undefined && plan.from !== null && <Consequences plan={plan} />}
					<Panel title={p("checks")}>
						{isBusy ? (
							<output>{p("reading")}</output>
						) : plan === undefined || plan.kind === "failed" ? (
							<output className={styles.bad}>{p("failed")}</output>
						) : (
							<Verdict arrange={arrange} onFreed={() => setTried((n) => n + 1)} plan={plan} />
						)}
						{!isTouched && <div className={styles.actions}>{deciding}</div>}
					</Panel>
				</div>
			</div>
			{isTouched && <Foot>{deciding}</Foot>}
			{asking && plan !== undefined && plan.from !== null && (
				<Confirm
					text={text}
					arrange={arrange}
					card={card?.card}
					differing={differing}
					name={monitor.run.name}
					onClose={() => setAsking(false)}
					onWent={(went, of) => {
						setWent(went);
						const what = a("resumeSent", id, of.from ?? "");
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

/** The one place a resume is started from: with the plan as it was when this opened. */
function Confirm(props: {
	readonly plan: Plan;
	/** The config written by hand the plan is of, null without one. */
	readonly text: string | null;
	readonly name: string;
	readonly arrange: Arranger;
	/** The AI's card it was opened from. */
	readonly card: string | undefined;
	readonly differing: (plan: Plan) => readonly Difference[];
	readonly onClose: () => void;
	readonly onWent: (went: Started, plan: Plan) => void;
}) {
	const { name, arrange, differing, onClose, onWent } = props;
	const [card] = useState(props.card);
	const p = useResumeWords();
	// What a person reads here is what is started, whatever is planned behind it meanwhile.
	const [plan] = useState(props.plan);
	const [written] = useState(props.text);
	const [beside, setBeside] = useState(false);
	const [missed, setMissed] = useState(false);
	const { run, from, token, options, others, rerun, files } = plan;
	if (from === null) return null;
	const paths = options.filter(({ chosen }) => chosen).map(({ key }) => key);
	return (
		<ConfirmSheet
			act={p("confirmGo")}
			data={{ "data-resume-confirm": "" }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				if (others.length > 0 && !beside) {
					setMissed(true);
					throw new Error(p("started", "beside", ""));
				}
				const of = { ...(card === undefined ? {} : { card }), ...(written === null ? {} : { text: written }) };
				onWent(await arrange.startResume({ run, paths, from, token, besideRun: beside, ...of }, ctx), plan);
			}}
			text={p("confirmText", name, rerun.length, files.length)}
			title={p("confirmTitle", from)}
		>
			<Differences list={differing(plan)} />
			<Changes list={options.filter(({ chosen }) => chosen)} />
			<Programs list={plan.programs} />
			{others.length > 0 && (
				<>
					<p className={styles.warning}>{p("others", others.join(", "))}</p>
					<label className={styles.tick}>
						<input
							aria-invalid={missed && !beside}
							checked={beside}
							data-beside=""
							onChange={(event) => setBeside(event.currentTarget.checked)}
							type="checkbox"
						/>
						{p("confirmBeside")}
					</label>
				</>
			)}
		</ConfirmSheet>
	);
}

function Options(props: {
	readonly plan: Plan | undefined;
	readonly busy: boolean;
	readonly onToggle: (option: Option, on: boolean) => void;
}) {
	const { plan, busy, onToggle } = props;
	const p = useResumeWords();
	const t = useWords();
	const label = useLabel();
	const options = plan?.options ?? [];
	const counting = options.filter(({ from, isSaved, chosen }) => from !== null && (!isSaved || chosen));
	const saved = options.filter(({ from, isSaved, chosen }) => from !== null && isSaved && !chosen);
	const useless = options.filter(({ from, isSaved }) => from === null && !isSaved);
	const row = (option: Option) => {
		const { key, before, after, chosen, from } = option;
		return (
			<li data-option={key} key={key}>
				<label className={styles.tick}>
					<input
						checked={chosen}
						// Not while it is planned: a tick would be of a list that is gone.
						disabled={busy}
						onChange={(event) => onToggle(option, event.currentTarget.checked)}
						type="checkbox"
					/>
					<span>
						{label(key)}: {shownValue(t, before)} → <b>{shownValue(t, after)}</b>
						<small>
							{label(key) !== key && `${key}, `}
							{p("countsFrom", from!)}
						</small>
					</span>
				</label>
			</li>
		);
	};
	return (
		<Panel title={p("changes")}>
			<p className={styles.note}>{p("changesNote")}</p>
			{plan !== undefined && counting.length === 0 && <p>{p("noChanges")}</p>}
			<ul className={styles.list}>{counting.map(row)}</ul>
			{saved.length > 0 && (
				<details className={styles.files} data-saved="">
					<summary>{p("savedDiffers", saved.length)}</summary>
					<ul className={styles.list}>{saved.map(row)}</ul>
				</details>
			)}
			{useless.length > 0 && (
				<div data-new-run="">
					<h4>{p("newRun")}</h4>
					<ul className={styles.list}>
						{useless.map(({ key, before, after, useless }) => (
							<li data-useless={key} key={key}>
								{label(key)}: {shownValue(t, before)} → {shownValue(t, after)}
								<small>{p(useless === "notAllowed" ? "notAllowed" : "noEffect")}</small>
							</li>
						))}
					</ul>
				</div>
			)}
			{plan !== undefined && plan.leftover.length > 0 && (
				<div data-leftover="">
					<h4>{p("leftover")}</h4>
					<Changes list={plan.leftover} />
				</div>
			)}
		</Panel>
	);
}

function Changes({ list }: { readonly list: readonly { key: string; before: string | null; after: string | null }[] }) {
	const t = useWords();
	const label = useLabel();
	if (list.length === 0) return null;
	return (
		<ul className={styles.list}>
			{list.map(({ key, before, after }) => (
				<li key={key}>
					{label(key)}: {shownValue(t, before)} → <b>{shownValue(t, after)}</b>
				</li>
			))}
		</ul>
	);
}

function Entries(props: {
	readonly plan: Plan | undefined;
	readonly busy: boolean;
	readonly onEntry: (entry: Entry) => void;
}) {
	const { plan, busy, onEntry } = props;
	const p = useResumeWords();
	if (plan === undefined || plan.entries.length === 0) return null;
	return (
		<Panel title={p("entry")}>
			{plan.from === null && <p>{p("entryChoose")}</p>}
			<fieldset className={styles.entries} disabled={busy}>
				<legend className={styles.hidden}>{p("entry")}</legend>
				{plan.entries.map(({ phase, obstacle }) => (
					<div className={styles.entry} key={phase}>
						<label className={styles.tick} data-choose-entry={phase}>
							<input
								checked={plan.from === phase}
								disabled={obstacle !== null}
								name="entry"
								onChange={() => onEntry(phase)}
								type="radio"
							/>
							<span>
								<code>{phase}</code>
								{obstacle !== null && <small>{p("obstacle", obstacle.code, obstacle.what)}</small>}
								{obstacle === null && plan.latest === phase && <small>{p("entryLatest")}</small>}
							</span>
						</label>
						<PreviewButton phase={phase} />
					</div>
				))}
			</fieldset>
		</Panel>
	);
}

const sizeOf = (t: Words, bytes: number): string =>
	bytes < 1024 * 1024 ? `${t("number", bytes / 1024, 1)} KiB` : `${t("number", bytes / 1024 / 1024, 1)} MiB`;

/** The way to a phase's preview, where it has one. */
function PreviewButton({ phase }: { readonly phase: Entry }) {
	const v = usePreviewWords();
	const { openPreview } = useControl();
	const kind = phase === "BGE" ? "bge" : phase === "HYPERMETRIC_STRETCH" ? "hms" : undefined;
	if (kind === undefined || openPreview === undefined) return null;
	return (
		<Button
			aria-label={v("openOf", phase)}
			data-open-preview={kind}
			density="compact"
			hierarchy="tertiary"
			onClick={() => openPreview(kind)}
		>
			{v("open")}
		</Button>
	);
}

/** What is computed anew and what is replaced. */
function Consequences({ plan }: { readonly plan: Plan }) {
	const p = useResumeWords();
	const t = useWords();
	const { rerun, kept, files, writesConfig } = plan;
	return (
		<Panel title={p("rerun")}>
			<ol className={styles.phases} data-rerun="">
				{rerun.map(({ phase, seconds }) => (
					<li key={phase}>
						<code>{phase}</code>
						<span>{seconds === null ? p("notMeasured") : t("duration", seconds)}</span>
					</li>
				))}
			</ol>
			<p className={styles.note}>{p("rerunNote")}</p>
			<h4>{p("kept")}</h4>
			<p data-kept="">
				<code>{kept.join(", ")}</code>
			</p>
			<h4>{p("files")}</h4>
			<p className={styles.warning} data-files-note="">
				{p("filesNote", files.length)}
			</p>
			{files.length > 0 && (
				<details className={styles.files} data-files="">
					<summary>{p("filesMore")}</summary>
					<ul className={styles.list}>
						{files.map(({ path, size }) => (
							<li key={path}>
								<code>
									<Path of={path} />
								</code>
								{size !== null && <small>{sizeOf(t, size)}</small>}
							</li>
						))}
					</ul>
				</details>
			)}
			<p className={styles.note} data-edited="">
				{p("edited")}
			</p>
			<p className={styles.note}>
				{p(
					"also",
					rerun.some(({ phase }) => phase === "HYPERMETRIC_STRETCH"),
					rerun.some(({ phase }) => phase === "ASTROMETRY"),
				)}{" "}
				{p(writesConfig ? "configFile" : "configSame")} {p("report")}
			</p>
		</Panel>
	);
}

function Verdict(props: { readonly plan: Plan; readonly arrange: Arranger; readonly onFreed: () => void }) {
	const { plan, arrange, onFreed } = props;
	const confirming = useAction(arrange);
	const p = useResumeWords();
	const { kind, obstacles, errors, warnings, pathIssues, others } = plan;
	return (
		<>
			{kind === "ready" && <output className={styles.good}>{p("ready")}</output>}
			{kind === "choose" && <output>{p("entryChoose")}</output>}
			{obstacles.map((obstacle) => (
				<Against key={`${obstacle.code} ${obstacle.what}`} obstacle={obstacle} />
			))}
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
			{obstacles.some(({ code }) => code === "unclear") && (
				<Free
					arrange={arrange}
					look={(ctx) => arrange.lookUnclear({ run: plan.run }, ctx)}
					onFreed={onFreed}
					release={(token, gone, ctx) => arrange.releaseUnclear({ run: plan.run, token, gone }, ctx)}
				/>
			)}
			{others.length > 0 && <p className={styles.warning}>{p("others", others.join(", "))}</p>}
			<Said list={errors} title={p("errors")} />
			<Said list={warnings} title={p("warnings")} />
			<Said list={pathIssues} title={p("pathIssues")} />
		</>
	);
}

/** Shows what is known of something sent without an answer, and frees it on a person's word. */
export function Free(props: {
	readonly arrange: Arranger;
	readonly look: (ctx: CallContext) => Promise<Unclear>;
	readonly release: (token: string, gone: boolean, ctx: CallContext) => Promise<Released>;
	readonly onFreed: () => void;
	/** For what is no run's: its own words, and no log to show. */
	readonly other?: { readonly text: (time: string) => string; readonly events: string };
}) {
	const { arrange, look, release, onFreed, other } = props;
	const p = useResumeWords();
	const action = useAction(arrange);
	const [known, setKnown] = useState<Unclear>();
	const [said, setSaid] = useState("");
	const [gone, setGone] = useState(false);
	const [missed, setMissed] = useState(false);
	const ask = async () => {
		setSaid("");
		setGone(false);
		setMissed(false);
		const result = await action.run(look);
		if (result.kind !== "done") return;
		if (result.value.kind === "ready") setKnown(result.value);
		else {
			setSaid(p("freeNo", result.value.kind, result.value.run));
			if (result.value.kind === "begun") onFreed();
		}
	};
	return (
		<div>
			<Button data-unclear-look="" hierarchy="secondary" onClick={() => void ask()} pending={action.pending}>
				{p("unclearLook")}
			</Button>
			{said !== "" && (
				<output className={styles.note} data-unclear-said="">
					{said}
				</output>
			)}
			<ErrorLine text={action.error} />
			{known !== undefined && (
				<ConfirmSheet
					act={p("free")}
					data={{ "data-unclear-confirm": "" }}
					onClose={() => setKnown(undefined)}
					onConfirm={async (ctx) => {
						if (known.gone !== "" && !gone) {
							setMissed(true);
							throw new Error(p("freeGoneMissing"));
						}
						const { kind } = await release(known.token, gone, ctx);
						if (kind !== "released") setSaid(p("freeNo", kind));
						onFreed();
					}}
					text={other === undefined ? p("freeText", clock(known.at)) : other.text(clock(known.at))}
					title={p("freeTitle")}
				>
					{known.gone !== "" && (
						<>
							<p className={styles.warning} data-unclear-gone="">
								{p("freeGone", known.gone)}
							</p>
							<label className={styles.tick}>
								<input
									aria-invalid={missed && !gone}
									checked={gone}
									data-gone=""
									onChange={(event) => setGone(event.currentTarget.checked)}
									type="checkbox"
								/>
								{p("freeGoneTick")}
							</label>
						</>
					)}
					<h4>{p("freeJobs")}</h4>
					<ul className={styles.list}>
						{known.jobs.length === 0 && <li>{p("freeNone")}</li>}
						{known.jobs.map(({ id, type, run }) => (
							<li key={id}>
								<code>
									{id} {type} {run}
								</code>
							</li>
						))}
					</ul>
					<h4>{other === undefined ? p("freeEvents") : other.events}</h4>
					<ul className={styles.list}>
						{known.events.length === 0 && <li>{p("freeNone")}</li>}
						{known.events.map(({ at, kind, job }) => (
							<li key={`${at} ${job}`}>
								<code>
									{at} {kind} {job}
								</code>
							</li>
						))}
					</ul>
					{other === undefined && (
						<>
							<h4>{p("freeLog")}</h4>
							<p data-unclear-log="">
								{known.log === null ? (
									p("freeNone")
								) : (
									<code>
										{known.log.at} {known.log.type} {known.log.phase}
									</code>
								)}
							</p>
						</>
					)}
				</ConfirmSheet>
			)}
		</div>
	);
}

function Against({ obstacle: { code, what, words } }: { readonly obstacle: Obstacle }) {
	const p = useResumeWords();
	return (
		<div className={styles.bad} data-obstacle={code}>
			<output>{p("obstacle", code, what)}</output>
			{words !== "" && (
				<small className={styles.words} lang="en">
					{words}
				</small>
			)}
		</div>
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

const Panel = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
	<section className={styles.panel}>
		<h3>{title}</h3>
		{children}
	</section>
);
