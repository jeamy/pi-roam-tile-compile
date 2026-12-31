// The live editor large: the picture to zoom, move and compare, the commands with their preview, the steps, presets and
// the export. The picture is always the backend's: nothing is computed here.
import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import { useState } from "react";
import { useDesk } from "../desk.tsx";
import { useWords } from "../words.ts";
import { CropFrame } from "./crop-frame.tsx";
import { CurvesEditor } from "./curves.tsx";
import styles from "./editor.module.css";
import { memoryOf, type Step } from "./model.ts";
import { memoryWords, Notes, useStepWords } from "./notes.tsx";
import {
	COMMANDS,
	type Command,
	type Crop,
	type Curves,
	changesNothing,
	commandStep,
	cropStep,
	cropWithin,
	curvesStep,
	GROUPS,
	isStep,
	isUntouched,
	type NumberField,
	START_CURVES,
	startOf,
	type Values,
} from "./operations.ts";
import { CommandPanel, Fields } from "./panel.tsx";
import { Export, Presets } from "./saving.tsx";
import { computesOwn, type EditorProps, elsewhere, useLook, useOrders, usePicture } from "./state.tsx";
import { Viewer } from "./viewer.tsx";
import { useEditorWords } from "./words.ts";

/** A command being set, of the picture it was begun on. */
type Setting = {
	readonly command: Command;
	readonly values: Values;
	readonly curves: Curves;
	readonly crop: Crop;
};
type Shown = "picture" | "before" | "original" | "split";
const SHOWN = { picture: "current", before: "before", original: "original", split: "split" } as const;

const pixels = (key: string, max: number, min = 0): NumberField => ({
	kind: "number",
	key,
	min,
	max,
	start: 0,
	step: 1,
});

export function EditorLarge({ editor, monitor, read, arrange }: EditorProps) {
	const [e, t] = [useEditorWords(), useWords()];
	const orders = useOrders(arrange);
	const { runs } = useDesk();
	const computes = computesOwn(editor, monitor);
	const stepWords = useStepWords();
	const { phase, run, steps, redo, width, height, picture: seen } = editor;
	const isShown = run !== null && monitor !== null && monitor.run.id === run.id && monitor.run.dir === run.dir;
	const shownFile = isShown ? monitor.picture?.file : undefined;
	const busy = editor.busy !== "" || orders?.pending === true;
	const [shown, show] = useState<Shown>("picture");
	const [setting, setSetting] = useState<Setting>();
	const [previewing, setPreviewing] = useState(true);
	const [asksReset, askReset] = useState(false);

	const set = (part: Partial<Setting>) => setSetting((now) => now && { ...now, ...part });
	const open = orders !== undefined && phase === "open";
	const step = open && setting !== undefined ? stepNow(setting, width, height) : undefined;
	const crops = open && setting?.command.own === "crop";
	const look = useLook(arrange, seen, previewing && !crops ? step : undefined);

	const known = editor[shown === "split" ? "original" : shown];
	const at = known === "" || (shown === "split" && crops) ? "picture" : shown;
	const isEdited = at === "picture" || at === "split";
	const url = usePicture(read, editor[isEdited ? "picture" : at]);
	const unedited = usePicture(read, at === "split" ? editor.original : "");
	const previewed = step !== undefined && previewing && !crops && look.url !== "" && isEdited;
	const choices = (["picture", "before", "original", "split"] as const).filter((one) =>
		one === "split" ? editor.original !== "" && !crops : editor[one] !== "",
	);

	const begin = (command: Command) => {
		if (at !== "split") show("picture");
		setSetting({
			command,
			values: startOf(command),
			curves: START_CURVES,
			crop: { cx: width / 2, cy: height / 2, w: width * 0.9, h: height * 0.9, angle: 0 },
		});
	};
	const apply = async (step: Step) => {
		const done = await orders?.give({ kind: "apply", seen, step });
		if (done?.kind === "done") setSetting(undefined);
	};

	const reopen = orders !== undefined && (phase === "closed" || phase === "paused") && !elsewhere(editor, monitor) && (
		<Button
			data-editor-open=""
			disabled={busy || computes || monitor?.picture == null}
			hierarchy="primary"
			onClick={() => void orders.give({ kind: "open", sure: false })}
		>
			{phase === "paused" || monitor === null ? e("reopen") : e("openOf", monitor.run.name)}
		</Button>
	);

	return (
		<div className={styles.large} data-editor={phase}>
			<div className={styles.stageSide}>
				{url === "" && !previewed ? (
					<div className={styles.empty}>
						<p>
							{editor.busy !== ""
								? e("busy", editor.busy)
								: phase === "open"
									? e("busy", "resume")
									: phase === "closed"
										? e(monitor?.picture == null ? "noResult" : "notBegun")
										: e("paused", steps.length)}
						</p>
						{reopen}
					</div>
				) : (
					<>
						<Viewer
							alt={e("picture", run?.name ?? "", e("stepsCount", steps.length))}
							height={height}
							note={
								(previewed || editor.busy !== "") && (
									<output className={styles.badge} data-badge="">
										{editor.busy !== "" ? e("busy", editor.busy) : e("previewOf")}
									</output>
								)
							}
							split={at === "split" ? { url: unedited, left: e("original"), right: e("current") } : undefined}
							url={previewed ? look.url : url}
							width={width}
						>
							{crops && setting !== undefined && at === "picture"
								? (pixel) => (
										<CropFrame
											crop={setting.crop}
											height={height}
											onCrop={(crop) => set({ crop })}
											pixel={pixel}
											width={width}
										/>
									)
								: undefined}
						</Viewer>
						{choices.length > 1 && (
							<SegmentedControl.Root
								aria-label={e("compare")}
								className={styles.compare}
								density="compact"
								onValueChange={([next]) => next !== undefined && show(next)}
								value={[at]}
							>
								{choices.map((one) => (
									<SegmentedControl.Item data-compare={one} key={one} value={one}>
										{e(SHOWN[one])}
									</SegmentedControl.Item>
								))}
							</SegmentedControl.Root>
						)}
					</>
				)}
			</div>
			<div className={styles.notes}>
				{url !== "" && phase === "paused" && reopen}
				<Notes busy={busy} editor={editor} monitor={monitor} orders={orders} />
				{orders !== undefined && runs === "running" && (
					<p className={styles.warning} data-loads-run="">
						{e("loadsRun")}
					</p>
				)}
				{computes && (
					<p className={styles.warning} data-computes="">
						{e(phase === "open" ? "computesOpen" : "computes")}
					</p>
				)}
			</div>
			<div className={styles.foot}>
				{editor.file !== "" && phase === "open" && (
					<p className={styles.quiet} data-edited-file="">
						{e("file", editor.file, editor.byName)}
						{shownFile !== undefined && shownFile !== editor.file && (
							<>
								<br />
								{e("otherFile", shownFile)}
							</>
						)}
					</p>
				)}
				{editor.old.count > 0 && phase === "open" && (
					<p className={styles.quiet} data-old-copies="">
						{e("oldCopies", editor.old.count, memoryWords(t, editor.old.bytes))}
					</p>
				)}
				{orders === undefined ? (
					<p className={styles.quiet} data-editor-who="">
						{e("who")}
					</p>
				) : (
					<>
						<p className={styles.quiet}>{e("writes")}</p>
						{phase === "open" && editor.pixels > 0 && (
							<p className={styles.quiet}>{e("memory", memoryWords(t, memoryOf(editor)), editor.most)}</p>
						)}
					</>
				)}
			</div>
			<div className={styles.tools}>
				{open && (
					<div className={styles.row}>
						<Button
							data-undo-step=""
							disabled={busy || steps.length === 0}
							hierarchy="secondary"
							onClick={() => void orders.give({ kind: "undo", seen })}
						>
							{e("undo")}
						</Button>
						<Button
							data-redo-step=""
							disabled={busy || redo.length === 0}
							hierarchy="secondary"
							onClick={() => void orders.give({ kind: "redo", seen })}
						>
							{e("redo")}
						</Button>
						<Button
							data-reset=""
							disabled={busy || steps.length === 0}
							hierarchy="secondary"
							onClick={() => askReset(true)}
						>
							{e("reset")}
						</Button>
						<Button
							data-editor-close=""
							disabled={busy}
							hierarchy="tertiary"
							onClick={() => void orders.give({ kind: "close" })}
						>
							{e("close")}
						</Button>
					</div>
				)}
				{open && asksReset && steps.length > 0 && (
					<div className={styles.asked} data-reset-asked="">
						<p>{e("resetAsk")}</p>
						<div className={styles.row}>
							<Button
								data-reset-now=""
								disabled={busy}
								hierarchy="primary"
								onClick={() => {
									askReset(false);
									void orders.give({ kind: "reset", seen });
								}}
							>
								{e("resetNow")}
							</Button>
							<Button hierarchy="secondary" onClick={() => askReset(false)}>
								{e("cancel")}
							</Button>
						</div>
					</div>
				)}
				{open && setting !== undefined && (
					<CommandPanel
						arrange={arrange}
						busy={busy}
						command={setting.command}
						look={crops ? undefined : look}
						onApply={() => step !== undefined && void apply(step)}
						onCancel={() => setSetting(undefined)}
						onPreview={setPreviewing}
						onValues={(values) =>
							// Only the values the command has a field for.
							set({
								values: Object.fromEntries(
									setting.command.fields.map(({ key, start }) => [key, values[key] ?? start]),
								),
							})
						}
						previewing={previewing}
						seen={seen}
						step={step}
					>
						{setting.command.own === "curves" ? (
							<CurvesEditor curves={setting.curves} onCurves={(curves) => set({ curves })} />
						) : crops ? (
							<CropFields crop={setting.crop} height={height} onCrop={(crop) => set({ crop })} width={width} />
						) : (
							<Fields
								fields={setting.command.fields}
								onValue={(key, value) =>
									setSetting((now) => now && { ...now, values: { ...now.values, [key]: value } })
								}
								values={setting.values}
							/>
						)}
					</CommandPanel>
				)}
				{open && (
					<section className={styles.part} data-commands="">
						<h3>{e("commands")}</h3>
						{GROUPS.map((group) => (
							<div className={styles.group} key={group}>
								<span className={styles.quiet}>{e("group", group)}</span>
								<div className={styles.chips}>
									{COMMANDS.filter((command) => command.group === group).map((command) => (
										<button
											aria-pressed={setting?.command === command}
											data-command={command.id}
											disabled={busy}
											key={command.id}
											onClick={() => begin(command)}
											type="button"
										>
											{e("command", command.id)}
										</button>
									))}
								</div>
							</div>
						))}
					</section>
				)}
				{phase !== "closed" && (
					<section className={styles.part} data-steps={steps.length}>
						<h3>{e("steps")}</h3>
						{steps.length === 0 ? (
							<p className={styles.quiet}>{e("noSteps")}</p>
						) : (
							<ol className={styles.steps}>
								{steps.map((step, n) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: a step is its place among the others
									<li key={n}>
										<span>{stepWords(step)}</span>
										{open && isStep(step) && (
											<Button
												aria-label={e("againOf", stepWords(step))}
												density="compact"
												disabled={busy}
												hierarchy="tertiary"
												onClick={() => void orders.give({ kind: "apply", seen, step })}
											>
												{e("again")}
											</Button>
										)}
									</li>
								))}
							</ol>
						)}
					</section>
				)}
				{open && (
					<>
						<Presets busy={busy} editor={editor} orders={orders} />
						<Export busy={busy} editor={editor} orders={orders} />
					</>
				)}
			</div>
		</div>
	);
}

/** What Apply would send, undefined when that changes nothing or isn't allowed yet. */
function stepNow({ command, values, curves, crop }: Setting, width: number, height: number): Step | undefined {
	if (command.own === "crop") {
		const { angle } = crop;
		return Math.abs(angle) < 0.1 && crop.w >= width && crop.h >= height ? undefined : cropStep(crop, width, height);
	}
	if (command.own === "curves") return isUntouched(curves) ? undefined : curvesStep(curves);
	const step = commandStep(command, values);
	return changesNothing(command, values) || !isStep(step) ? undefined : step;
}

/** The frame by numbers: its upper left corner before it is turned, its size and its angle. */
function CropFields(props: {
	readonly crop: Crop;
	readonly width: number;
	readonly height: number;
	readonly onCrop: (crop: Crop) => void;
}) {
	const { crop, width, height, onCrop } = props;
	const e = useEditorWords();
	const { cx, cy, w, h, angle } = crop;
	const values = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.round(w), h: Math.round(h), angle };
	return (
		<>
			<p className={styles.quiet}>{e("cropHint")}</p>
			<Fields
				fields={[
					...[pixels("x", width - 1), pixels("y", height - 1), pixels("w", width, 1), pixels("h", height, 1)],
					{ kind: "number", key: "angle", min: -180, max: 180, start: 0, step: 0.1 },
				]}
				onValue={(key, value) => {
					const next = { ...values, [key]: Number(value) };
					onCrop(
						cropWithin(
							{ cx: next.x + next.w / 2, cy: next.y + next.h / 2, w: next.w, h: next.h, angle: next.angle },
							width,
							height,
						),
					);
				}}
				values={values}
			/>
		</>
	);
}
