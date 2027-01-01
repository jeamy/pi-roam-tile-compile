// The way back to the backend: what would change, what its check says, and only then the save. When someone else saved
// meanwhile, both versions are shown and nothing is saved until a person said how to go on.

import { Button } from "@earendil-works/elanor-react";
import { useState } from "react";
import { useAiWords } from "../ai/state.tsx";
import { AskAi } from "../ai/tile.tsx";
import type { ConfigChange, Review, Saved } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { useWords } from "../words.ts";
import styles from "./desk.module.css";
import { shownValue, useLabel } from "./param.tsx";
import { Path } from "./path.tsx";
import { Programs } from "./programs.tsx";
import { ApplyToRun } from "./run-control.tsx";

export function SavePanel() {
	const t = useWords();
	const { draft, config, doing, machine } = useDesk();
	const [review, setReview] = useState<Review>();
	const [saved, setSaved] = useState<Saved["kind"]>();
	const [words, setWords] = useState<readonly string[]>([]);
	const [busy, setBusy] = useState(false);
	const changes = Object.keys(draft.edits).length;
	// A look at another draft than the one there now says nothing.
	const current = review?.rev === draft.rev ? review : undefined;

	const look = async () => {
		if (doing === undefined) return;
		setBusy(true);
		setSaved(undefined);
		const outcome = await doing.review();
		setBusy(false);
		setReview(outcome.ok ? outcome.value : undefined);
		setWords(outcome.ok ? [] : [outcome.error]);
	};
	const save = async () => {
		if (doing === undefined || current === undefined) return;
		setBusy(true);
		const outcome = await doing.save(current.rev);
		setBusy(false);
		setReview(undefined);
		setSaved(outcome.ok ? outcome.value.kind : undefined);
		setWords(outcome.ok ? outcome.value.errors : [outcome.error]);
	};
	return (
		<section className={styles.pane} data-save-panel="">
			<h3>{t("review")}</h3>
			<p className={styles.quiet}>
				{t("ofConfig", config.source)}, {t("changesCount", changes)}
			</p>
			{saved !== undefined && (
				<output className={saved === "saved" ? styles.good : styles.warning} data-saved={saved}>
					{t(SAVED[saved])}
				</output>
			)}
			{words.filter(Boolean).map((word) => (
				<p className={styles.error} key={word} role="alert">
					{word}
				</p>
			))}
			{current !== undefined && <Look review={current} />}
			{current !== undefined && doing !== undefined && (
				<Programs
					confirm={async ({ key, value }) => {
						const outcome = await doing.confirmProgram(key, value);
						if (!outcome.ok) return outcome.error;
						await look();
						return "";
					}}
					list={current.programs}
				/>
			)}
			{doing === undefined ? null : !machine ? (
				<p className={styles.quiet} data-save-who="">
					{t("saveWho")}
				</p>
			) : (
				<div className={styles.actions}>
					{current?.kind === "ready" && (
						<Button data-save="" hierarchy="primary" onClick={() => void save()} pending={busy}>
							{t("saveNow")}
						</Button>
					)}
					<Button
						data-review=""
						disabled={changes === 0 || config.foreign !== null}
						hierarchy="secondary"
						onClick={() => void look()}
						pending={busy}
					>
						{t(current === undefined ? "review" : "reviewAgain")}
					</Button>
					{changes > 0 && <ApplyToRun />}
				</div>
			)}
			{doing !== undefined && changes > 0 && (
				<Button data-clear="" density="compact" hierarchy="tertiary" onClick={() => void doing.clear()}>
					{t("undoAll")}
				</Button>
			)}
			{changes > 0 && <AskDraft />}
			<p className={styles.quiet}>{t("saveMeans")}</p>
		</section>
	);
}

function AskDraft() {
	const t = useWords();
	const a = useAiWords();
	const { draft, savedOf } = useDesk();
	const list = Object.entries(draft.edits).map(
		([path, { json }]) => `${path}: ${shownValue(t, savedOf(path))} → ${shownValue(t, json)}`,
	);
	return <AskAi label={a("askDraft")} subject={null} text={a("textDraft", list.join("\n"))} title={a("draft")} />;
}

const SAVED = {
	saved: "savedNow",
	nothing: "noChanges",
	invalid: "reviewInvalid",
	foreign: "foreign",
	moved: "savedMoved",
	unwritable: "reviewUnwritable",
	unconfirmed: "reviewProgram",
	notSaved: "savedNot",
	unclear: "savedUnclear",
} as const;
const LOOKED = {
	ready: "reviewReady",
	nothing: "noChanges",
	invalid: "reviewInvalid",
	foreign: "foreign",
	unwritable: "reviewUnwritable",
	unconfirmed: "reviewProgram",
	failed: "reviewFailed",
} as const;

function Look({ review }: { readonly review: Review }) {
	const t = useWords();
	const { kind, changes, errors, warnings, pathIssues, blocked } = review;
	return (
		<div data-looked={kind}>
			<Changes changes={changes} />
			<output className={kind === "ready" ? styles.good : styles.warning}>{t(LOOKED[kind])}</output>
			{blocked !== null && (
				<p className={styles.error} data-blocked={blocked.why}>
					{t("blocked", blocked.path, blocked.why)}
				</p>
			)}
			<Messages list={errors} look={styles.error} title={t("errors")} />
			<Messages list={warnings} look={styles.warning} title={t("warnings")} />
			<Messages list={pathIssues} look={styles.warning} title={t("pathIssues")} />
		</div>
	);
}

function Messages(props: {
	readonly title: string;
	readonly list: readonly string[];
	readonly look: string | undefined;
}) {
	const { title, list, look } = props;
	if (list.length === 0) return null;
	return (
		<>
			<h4>{title}</h4>
			<ul className={styles.plain}>
				{list.map((message) => (
					<li className={look} key={message} lang="en">
						{message}
					</li>
				))}
			</ul>
		</>
	);
}

/** Changes with the value before and after, one below the other. */
function Changes({ changes }: { readonly changes: readonly ConfigChange[] }) {
	const t = useWords();
	const label = useLabel();
	return (
		<ul className={styles.diff}>
			{changes.map(({ key, before, after }) => (
				<li data-change={key} key={key}>
					<span>{label(key)}</span>
					{label(key) !== key && (
						<code>
							<Path of={key} />
						</code>
					)}
					<span>
						{shownValue(t, before)} → <b>{shownValue(t, after)}</b>
					</span>
				</li>
			))}
		</ul>
	);
}

/** Someone else's save, beside the draft: per value both changed, a person says which one counts. */
export function ForeignChanges() {
	const t = useWords();
	const label = useLabel();
	const { config, draft, doing } = useDesk();
	const [theirs, setTheirs] = useState<ReadonlySet<string>>(new Set());
	const [error, setError] = useState("");
	const foreign = config.foreign ?? [];
	const choose = (path: string, take: boolean) =>
		setTheirs((now) => new Set(take ? [...now, path] : [...now].filter((one) => one !== path)));
	const go = async () => {
		const both = foreign.map(({ key }) => key).filter((key) => theirs.has(key));
		const outcome = await doing?.rebase(both);
		setError(outcome === undefined || outcome.ok ? "" : outcome.error);
	};
	return (
		<section className={styles.foreign} data-foreign="">
			<p role="alert">
				<b>{t("foreign")}</b>
			</p>
			<h4>{t("foreignChanges")}</h4>
			<ul className={styles.diff}>
				{foreign.map(({ key, before, after }) => {
					const mine = draft.edits[key];
					return (
						<li data-change={key} key={key}>
							<span>{label(key)}</span>
							<span>
								{shownValue(t, before)} → <b>{shownValue(t, after)}</b>
							</span>
							{mine !== undefined && mine.json !== after && (
								<fieldset className={styles.choice} disabled={doing === undefined}>
									<legend>
										{t("foreignKeep")}: {shownValue(t, mine.json)}
									</legend>
									{([false, true] as const).map((take) => (
										<label key={String(take)}>
											<input
												checked={theirs.has(key) === take}
												name={`foreign-${key}`}
												onChange={() => choose(key, take)}
												type="radio"
												value={take ? "theirs" : "mine"}
											/>
											{t(take ? "foreignTheirs" : "foreignMine")}: {shownValue(t, take ? after : mine.json)}
										</label>
									))}
								</fieldset>
							)}
						</li>
					);
				})}
			</ul>
			{doing !== undefined && (
				<div className={styles.actions}>
					<Button data-rebase="" hierarchy="primary" onClick={() => void go()}>
						{t("foreignGo")}
					</Button>
					<Button hierarchy="tertiary" onClick={() => void doing.clear()}>
						{t("undoAll")}
					</Button>
				</div>
			)}
			{error !== "" && <p className={styles.error}>{error}</p>}
		</section>
	);
}
