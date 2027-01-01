// What the live editor shows while the run shown isn't the one that is edited: that run, as far as it is. An edit of
// another run stays as it was left, one press away.
import { Button } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import { type Monitor, sameRun } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { phaseLabel } from "../phase-names.ts";
import { useAction } from "../shell/page.ts";
import { Picture } from "../tiles/picture.tsx";
import { useWords } from "../words.ts";
import styles from "./editor.module.css";
import type { Editor } from "./model.ts";
import { Elsewhere, LeftNotes, OpenQuestion, Remembered, troubleWords } from "./notes.tsx";
import { useShare } from "./share.tsx";
import { type EditorProps, useOrders } from "./state.tsx";
import { type EditorWords, useEditorWords } from "./words.ts";

/**
 * How the editor stands to the run shown. `own`: that is the one edited, or none is shown. Else what there is of it:
 * `computing` and `previous` while it is computed, without a picture and with the one from before, `none` once it ended
 * without one.
 */
export type Follow = "own" | "computing" | "previous" | "ready" | "none" | "reading";
export function followOf(editor: Pick<Editor, "run" | "phase" | "steps">, monitor: Monitor | null): Follow {
	const { run, phase, steps } = editor;
	// An edit without a step that isn't open either is none: the run's picture says more.
	const isNone = run === null || (phase === "paused" && steps.length === 0);
	if (monitor === null || (!isNone && sameRun(run, monitor.run))) return "own";
	if (monitor.state === "live") return monitor.picture === null ? "computing" : "previous";
	if (monitor.state === "reading") return "reading";
	return monitor.picture === null ? "none" : "ready";
}

/** The run shown in a word, undefined where the editor's own state says more. */
export function followWord(e: EditorWords, editor: Editor, monitor: Monitor | null): string | undefined {
	const follow = followOf(editor, monitor);
	if (monitor?.state === "live") return e("computingAt", Math.round(monitor.progress * 100));
	return follow === "own" ? undefined : follow === "reading" ? "" : e(follow === "ready" ? "resultThere" : "without");
}

/** That the picture is of before, and how far the new one is. */
export function Computing({ monitor, isPrevious }: { readonly monitor: Monitor; readonly isPrevious: boolean }) {
	const [e, t] = [useEditorWords(), useWords()];
	const { phase, progress } = monitor;
	const label = phase === "" ? "" : phaseLabel(t("language"), phase) || phase;
	return (
		<div className={styles.computing} data-computing={isPrevious ? "previous" : "new"}>
			{isPrevious && <b>{e("previousResult")}</b>}
			<span>{[e("computingAt", Math.round(progress * 100)), label].filter(Boolean).join(", ")}</span>
			<progress aria-label={e("computingAt", Math.round(progress * 100))} max={1} value={progress} />
		</div>
	);
}

/** The edit of another run, kept as it is: a press shows that run again, and with it the edit. */
function OtherEdit({ editor, arrange, onOpen }: Pick<EditorProps, "editor" | "arrange"> & { onOpen?: () => void }) {
	const e = useEditorWords();
	const { run, steps, phase } = editor;
	const showing = useAction(arrange);
	if (run === null || (steps.length === 0 && phase !== "open" && phase !== "conflict")) return null;
	const show = async () => {
		const ref = { id: run.id, dir: run.dir };
		const result = await showing.run((ctx) => arrange!.watchRun({ run: ref }, ctx));
		if (result.kind === "done") onOpen?.();
	};
	return (
		<div className={styles.other} data-other-edit={run.id}>
			<span>{e("otherEdit", run.name, steps.length)}</span>
			{arrange !== undefined && (
				<Button
					data-other-open=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => void show()}
					pending={showing.pending}
				>
					{e("otherOpen")}
				</Button>
			)}
			{showing.error !== undefined && <p className={styles.warning}>{showing.error}</p>}
		</div>
	);
}

type Props = Omit<EditorProps, "monitor"> & {
	readonly monitor: Monitor;
	readonly online: boolean;
	/** Opens the editor large; undefined where it is. */
	readonly onOpen?: () => void;
};

/** The run shown in the editor's place: its picture when it has one, and the way to edit it. */
export function FollowRun({ editor, monitor, read, arrange, online, onOpen }: Props) {
	const [e, t] = [useEditorWords(), useWords()];
	const orders = useOrders(arrange, editor.elsewhere);
	const { runs } = useDesk();
	const isTouched = useIsTouched();
	const share = useShare();
	const follow = followOf(editor, monitor);
	const { run, picture } = monitor;
	const isLarge = onOpen === undefined;
	const busy = editor.busy !== "" || orders?.pending === true;
	const trouble = troubleWords(e, editor);
	const shown = picture !== null && (
		<Picture
			alt={t("picture", run.name)}
			key={picture.key}
			online={online}
			pictureKey={picture.key}
			plain={!isLarge}
			read={read}
		/>
	);
	const words: ReactNode = (
		<>
			{(follow === "computing" || follow === "previous") && (
				<Computing isPrevious={follow === "previous"} monitor={monitor} />
			)}
			{follow === "none" && (
				<p className={styles.quiet} data-without="">
					{e("without")}
				</p>
			)}
			{follow === "ready" && isLarge && <p className={styles.quiet}>{e("notBegun")}</p>}
			<output className={styles.quiet} data-editor-busy="">
				{editor.busy === "" ? "" : e("busy", editor.busy)}
			</output>
			{trouble !== "" && (
				<p className={styles.warning} data-note="trouble" role="alert">
					{trouble}
				</p>
			)}
			{orders !== undefined && orders.said !== "" && (
				<p className={styles.warning} role="alert">
					{orders.said}
				</p>
			)}
			{orders === undefined && editor.elsewhere === null && isLarge && (
				<p className={styles.quiet} data-editor-who="">
					{e("who")}
				</p>
			)}
			{orders !== undefined && follow === "ready" && runs === "running" && (
				<p className={styles.quiet}>{e("loadsRun")}</p>
			)}
			{orders !== undefined && <OpenQuestion busy={busy} orders={orders} />}
			<LeftNotes left={editor.left} />
			<Elsewhere arrange={arrange} editor={editor} />
			<div className={styles.row}>
				{orders !== undefined && (follow === "ready" || follow === "previous") && (
					<Button
						data-editor-open=""
						disabled={busy || follow !== "ready"}
						hierarchy={isLarge ? "primary" : "secondary"}
						onClick={() => void orders.give({ kind: "open", sure: false })}
					>
						{e("open")}
					</Button>
				)}
				{onOpen !== undefined && (
					<Button data-editor-large="" hierarchy="secondary" onClick={onOpen}>
						{e("openLarge")}
					</Button>
				)}
			</div>
			<OtherEdit arrange={arrange} editor={editor} {...(onOpen === undefined ? {} : { onOpen })} />
			{isLarge && <Remembered busy={busy} editor={{ ...editor, phase: "closed" }} orders={orders} />}
		</>
	);
	if (!isLarge) {
		return (
			<div className={styles.follow} data-follows={follow}>
				<p className={styles.runName}>{run.name}</p>
				{shown}
				{words}
			</div>
		);
	}
	const main = shown || (
		<div className={styles.empty}>
			<p>{follow === "computing" ? e("computingHint") : follow === "none" ? e("without") : e("reading")}</p>
		</div>
	);
	return isTouched ? (
		<div className={styles.whole} data-editor="closed" data-follows={follow} data-whole="" style={share.style}>
			<div className={styles.pictureSide}>{main}</div>
			{share.edge}
			<div className={styles.rest} data-editor-rest="">
				{words}
			</div>
		</div>
	) : (
		<div className={styles.large} data-editor="closed" data-follows={follow}>
			<div className={styles.stageSide}>{main}</div>
			<div className={`${styles.tools} ${styles.follow}`}>{words}</div>
		</div>
	);
}
