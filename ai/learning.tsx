// The backend's learning archive: which runs it learns from, how each was captured, and leaving one out. It is read; the
// one thing it changes is that mark, after a second press.
import { Button } from "@earendil-works/elanor-react";
import { useEffect, useState } from "react";
import { ErrorLine, useAction, useHeld } from "../shell/page.ts";
import desk from "../tiles/desk.module.css";
import { dayTime } from "../words.ts";
import styles from "./ai.module.css";
import { EXCLUSIONS, type Learned, type Snapshot } from "./model.ts";
import { ArchivedRun } from "./moved.tsx";
import { AiTalk } from "./own.ts";
import { useAi, useAiWords } from "./state.tsx";
import { AskAi } from "./tile.tsx";

const NONE = [] as const;

export function Learning() {
	const a = useAiWords();
	const { where } = useAi();
	const hold = useHeld(AiTalk, where, NONE);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const plain = held?.plain;
	const reading = useAction(held);
	const [runs, setRuns] = useState<readonly Learned[]>();
	const [open, setOpen] = useState("");
	const [again, setAgain] = useState(0);
	const { overlap } = reading;
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again once one was marked
	useEffect(() => {
		if (plain === undefined) return;
		let over = false;
		void overlap((ctx) => plain.learned(ctx)).then((result) => {
			if (!over && result.kind === "done") setRuns(result.value);
		});
		return () => {
			over = true;
		};
	}, [plain, overlap, again]);
	return (
		<section className={desk.pane} data-ai-learning="">
			<p className={desk.quiet}>{a("learnedHint")}</p>
			<ErrorLine text={reading.error} />
			{runs === undefined && reading.error === undefined && <output>{a("reading")}</output>}
			{runs?.length === 0 && <p className={desk.quiet}>{a("learnedNone")}</p>}
			<ul className={styles.rows}>
				{runs?.map((run) => (
					<li data-ai-learned={run.uid} key={run.uid}>
						<button
							aria-expanded={open === run.uid}
							className={desk.link}
							onClick={() => setOpen(open === run.uid ? "" : run.uid)}
							type="button"
						>
							{run.run || run.uid}
						</button>
						<span className={desk.quiet}>
							{[dayTime(run.at), a("learnedStatus", run.status), a("issues", run.issues)].join(", ")}
						</span>
						{run.excluded && <span className={desk.warning}>{a("excludedFor", run.why)}</span>}
						{open === run.uid && (
							<>
								<ArchivedRun onRelinked={() => setAgain((n) => n + 1)} run={run} />
								<AskAi
									label={a("askEntry")}
									subject={null}
									text={[
										run.run || run.uid,
										dayTime(run.at),
										a("learnedStatus", run.status),
										a("issues", run.issues),
									].join(", ")}
									title={run.run || run.uid}
								/>
								<LearnedRun onMarked={() => setAgain((n) => n + 1)} run={run} />
							</>
						)}
					</li>
				))}
			</ul>
		</section>
	);
}

function LearnedRun({ run, onMarked }: { readonly run: Learned; readonly onMarked: () => void }) {
	const a = useAiWords();
	const { where } = useAi();
	const hold = useHeld(AiTalk, where, NONE);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const plain = held?.plain;
	const reading = useAction(held);
	const marking = useAction(held);
	const [snapshots, setSnapshots] = useState<readonly Snapshot[]>();
	const [shown, setShown] = useState<{ readonly id: string; readonly text: string | undefined }>();
	const [why, setWhy] = useState<(typeof EXCLUSIONS)[number]>("test_run");
	const [asked, setAsked] = useState(false);
	const { overlap } = reading;
	const { uid, excluded } = run;
	useEffect(() => {
		if (plain === undefined) return;
		let over = false;
		void overlap((ctx) => plain.snapshots({ uid }, ctx)).then((result) => {
			if (!over && result.kind === "done") setSnapshots(result.value);
		});
		return () => {
			over = true;
		};
	}, [plain, overlap, uid]);
	if (plain === undefined) return null;
	const show = async (id: string) => {
		if (shown?.id === id) return setShown(undefined);
		setShown({ id, text: undefined });
		const result = await reading.overlap((ctx) => plain.snapshot({ uid, id }, ctx));
		setShown((now) => (now?.id !== id ? now : result.kind === "done" ? { id, text: result.value } : undefined));
	};
	const mark = async () => {
		const result = await marking.run((ctx) => plain.exclude({ uid, why: excluded ? null : why }, ctx));
		setAsked(false);
		if (result.kind === "done") onMarked();
	};
	return (
		<div className={styles.learned}>
			<p className={desk.quiet}>
				{a("filesState", run.files)}, <code>{uid}</code>
			</p>
			<h4>{a("snapshots")}</h4>
			<ul className={desk.plain}>
				{snapshots?.map(({ id, at, stage, status, issues }) => (
					<li key={id}>
						<button
							aria-expanded={shown?.id === id}
							className={desk.link}
							data-ai-snapshot=""
							onClick={() => void show(id)}
							type="button"
						>
							{dayTime(at)}
						</button>{" "}
						<span className={desk.quiet}>
							{[stage, a("learnedStatus", status), a("issues", issues)].filter(Boolean).join(", ")}
						</span>
						{shown?.id === id && (
							<pre data-selectable="">{shown.text === undefined ? a("reading") : shown.text}</pre>
						)}
					</li>
				))}
			</ul>
			{!asked ? (
				<Button data-ai-exclude="" density="compact" hierarchy="secondary" onClick={() => setAsked(true)}>
					{a(excluded ? "includeRun" : "excludeRun")}
				</Button>
			) : (
				<fieldset className={styles.confirm}>
					<legend>{a(excluded ? "includeAsk" : "excludeAsk")}</legend>
					{!excluded && (
						<select
							aria-label={a("excludeWhy")}
							className={desk.input}
							data-ai-why=""
							onChange={(event) =>
								setWhy(EXCLUSIONS.find((one) => one === event.currentTarget.value) ?? "test_run")
							}
							value={why}
						>
							{EXCLUSIONS.map((one) => (
								<option key={one} value={one}>
									{a("exclusion", one)}
								</option>
							))}
						</select>
					)}
					<div className={desk.actions}>
						<Button
							data-ai-exclude-now=""
							hierarchy="primary"
							onClick={() => void mark()}
							pending={marking.pending}
						>
							{a(excluded ? "includeRun" : "excludeRun")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => setAsked(false)}>
							{a("cancel")}
						</Button>
					</div>
				</fieldset>
			)}
			<ErrorLine text={marking.error ?? reading.error} />
		</div>
	);
}
