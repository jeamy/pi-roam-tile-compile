// The live editor's small tile: the picture as it is edited, how it stands, and its last steps.
import { Button } from "@earendil-works/elanor-react";
import type { Monitor } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import type { OwnLink } from "../flow.ts";
import { Picture } from "../tiles/picture.tsx";
import { useWords } from "../words.ts";
import styles from "./editor.module.css";
import { Computing, FollowRun, followOf } from "./follow.tsx";
import type { Editor } from "./model.ts";
import {
	Elsewhere,
	isNewer,
	LeftNotes,
	OpenQuestion,
	type Rerun,
	troubleWords,
	useRerunWords,
	useStepWords,
} from "./notes.tsx";
import { computesOwn, type EditorProps, useOrders, usePicture } from "./state.tsx";
import { type EditorWords, useEditorWords } from "./words.ts";

/** How many steps the tile lists: the last ones. */
const LAST = 3;

export function editorState(e: EditorWords, { phase, steps }: Editor): string {
	if (phase === "closed") return e("closed");
	if (phase === "conflict") return e("conflict");
	return e(phase === "paused" ? "paused" : "stepsCount", steps.length);
}

/** What the tile's head says of another result, `""` without one. */
export const offerWord = (e: EditorWords, { offer }: Editor): string =>
	offer === "none" ? "" : e(offer === "unclear" ? "unclearShort" : "newResult");

/** The wire that brings the shown run's result. */
export function editorLinks(e: EditorWords, monitor: Monitor | null, online: boolean): OwnLink[] {
	const picture = monitor?.picture ?? null;
	return [
		{
			...{ id: "image", from: "monitor", to: "editor", carries: "image" },
			label: e("wire"),
			last: monitor === null || picture === null ? e("wireNone") : `${monitor.run.name}: ${picture.file}`,
			why: e("wireWhy"),
			stamp: picture?.key ?? "",
			idle: !online || picture === null,
		},
	];
}

type Props = EditorProps & { readonly rerun: Rerun | undefined; readonly onOpen: () => void };

export function EditorTile(props: Props & { readonly online: boolean }) {
	const { editor, monitor } = props;
	return monitor !== null && followOf(editor, monitor) !== "own" ? (
		<FollowRun {...props} monitor={monitor} />
	) : (
		<OwnTile {...props} />
	);
}

function OwnTile(props: Props & { readonly online: boolean }) {
	const { editor, monitor, read, arrange, rerun, onOpen } = props;
	const tell = useRerunWords();
	const [e, t] = [useEditorWords(), useWords()];
	const orders = useOrders(arrange, editor.elsewhere);
	const { runs } = useDesk();
	const { phase, run, steps, redo, picture: seen } = editor;
	const url = usePicture(read, seen);
	const stepWords = useStepWords();
	const busy = editor.busy !== "" || orders?.pending === true;
	const { offer } = editor;
	const computes = computesOwn(editor, monitor);
	const trouble = troubleWords(e, editor);
	return (
		<>
			{run !== null && <p className={styles.runName}>{run.name}</p>}
			{url !== "" && run !== null && (
				<div className={styles.crop43}>
					<img alt={e("picture", run.name, e("stepsCount", steps.length))} src={url} />
				</div>
			)}
			{url === "" && phase === "paused" && !computes && monitor !== null && monitor.picture !== null && (
				<Picture
					alt={t("picture", monitor.run.name)}
					key={monitor.picture.key}
					online={props.online}
					pictureKey={monitor.picture.key}
					plain
					read={read}
				/>
			)}
			{computes && monitor !== null && <Computing isPrevious={url !== ""} monitor={monitor} />}
			<output className={styles.quiet} data-editor-busy="">
				{editor.busy === "" ? "" : e("busy", editor.busy)}
			</output>
			{phase === "closed" && <p className={styles.quiet}>{e(monitor?.picture == null ? "noResult" : "notBegun")}</p>}
			{trouble !== "" && <p className={styles.warning}>{trouble}</p>}
			{phase === "conflict" && <p className={styles.warning}>{e("conflictSaid")}</p>}
			{isNewer(editor) && (
				<p className={styles.news} data-new-result="">
					{tell(rerun)} {e("newSame")}
				</p>
			)}
			{offer === "unclear" && (
				<p className={styles.news} data-unclear="">
					{e("unclearResult")}
				</p>
			)}
			{steps.length > 0 && (
				<ol className={styles.last} data-last-steps="" start={Math.max(1, steps.length - LAST + 1)}>
					{steps.slice(-LAST).map((step, n) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a step is its place among the others
						<li key={n}>{stepWords(step)}</li>
					))}
				</ol>
			)}
			{computes ? (
				<p className={styles.quiet} data-computes="">
					{e(phase === "open" ? "computesOpen" : "computes")}
				</p>
			) : (
				orders !== undefined &&
				runs === "running" &&
				phase !== "closed" && <p className={styles.quiet}>{e("loadsRun")}</p>
			)}
			{orders !== undefined && <OpenQuestion busy={busy} orders={orders} />}
			<LeftNotes left={editor.left} />
			<Elsewhere arrange={arrange} editor={editor} />
			<div className={styles.row}>
				{orders !== undefined && (phase === "closed" || phase === "paused") && (
					<Button
						data-editor-open=""
						disabled={busy || computes || monitor?.picture == null}
						hierarchy="secondary"
						onClick={() => void orders.give({ kind: "open", sure: false })}
					>
						{e(phase === "closed" ? "open" : "reopen")}
					</Button>
				)}
				{orders !== undefined && phase === "open" && (
					<>
						<Button
							data-tile-undo=""
							disabled={busy || steps.length === 0}
							hierarchy="secondary"
							onClick={() => void orders.give({ kind: "undo", seen })}
						>
							{e("undo")}
						</Button>
						<Button
							data-tile-redo=""
							disabled={busy || redo.length === 0}
							hierarchy="secondary"
							onClick={() => void orders.give({ kind: "redo", seen })}
						>
							{e("redo")}
						</Button>
					</>
				)}
				<Button data-editor-large="" hierarchy="secondary" onClick={onOpen}>
					{e("openLarge")}
				</Button>
			</div>
		</>
	);
}
