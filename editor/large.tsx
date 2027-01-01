// The live editor large: the picture to zoom, move and compare, the commands with their preview, the steps, presets and
// the export. The picture is always the backend's: nothing is computed here.
import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AskAi } from "../ai/tile.tsx";
import { useDesk } from "../desk.tsx";
import { Sign } from "../mobile/icons.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { sized, edgeFor as sizeFor } from "../picture-sizes.ts";
import { Picture, useResultUrl } from "../tiles/picture.tsx";
import { useWords } from "../words.ts";
import { CropFrame } from "./crop-frame.tsx";
import { CurvesEditor } from "./curves.tsx";
import styles from "./editor.module.css";
import { Computing, FollowRun, followOf } from "./follow.tsx";
import { edgeFor, memoryOf, type Step } from "./model.ts";
import { Elsewhere, memoryWords, Notes, Remembered, type Rerun, useStepWords } from "./notes.tsx";
import { OldCopyList } from "./old-copies.tsx";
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
import { placeOf } from "./place.ts";
import { Export, Presets } from "./saving.tsx";
import { useShare } from "./share.tsx";
import { computesOwn, type EditorProps, useLook, useOrders, usePicture } from "./state.tsx";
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
const SHOWN = { picture: "current", before: "before", original: "original" } as const;

const pixels = (key: string, max: number, min = 0): NumberField => ({
	kind: "number",
	key,
	min,
	max,
	start: 0,
	step: 1,
});

export function EditorLarge(props: EditorProps & { readonly online: boolean; readonly rerun: Rerun | undefined }) {
	const { editor, monitor } = props;
	return monitor !== null && followOf(editor, monitor) !== "own" ? (
		<FollowRun {...props} monitor={monitor} />
	) : (
		<OwnLarge {...props} />
	);
}

function OwnLarge(props: EditorProps & { readonly online: boolean; readonly rerun: Rerun | undefined }) {
	const { editor, monitor, read, arrange, online, rerun } = props;
	const [e, t] = [useEditorWords(), useWords()];
	const orders = useOrders(arrange, editor.elsewhere);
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
	const isTouched = useIsTouched();
	// Small screens and slow ways get the picture as large as it is seen; zoomed in, a larger one takes its place.
	const [seenEdge, setSeenEdge] = useState(() => edgeFor(innerWidth * devicePixelRatio));
	const grow = useCallback((edge: number) => {
		const next = edgeFor(edge);
		setSeenEdge((now) => (now === 0 || (next !== 0 && next <= now) ? now : next));
	}, []);
	const edge = isTouched ? seenEdge : 0;

	const set = (part: Partial<Setting>) => setSetting((now) => now && { ...now, ...part });
	const open = orders !== undefined && phase === "open";
	const step = open && setting !== undefined ? stepNow(setting, width, height) : undefined;
	const crops = open && setting?.command.own === "crop";
	const look = useLook(arrange, seen, previewing && !crops ? step : undefined, edge);

	// The unedited picture is the run's result, there on every device; held here only where the run has another one by now.
	const result = isShown ? monitor.picture : null;
	const isSource =
		result !== null && editor.offer === "none" && !editor.unknownCopy && [result.file, ""].includes(editor.file);
	const full = { width: editor.fullWidth, height: editor.fullHeight };
	const place = placeOf(steps, full, { width, height });
	const hasOriginal = phase === "open" && place !== undefined && (isSource || editor.original !== "") && !crops;
	const [isHeld, holdOriginal] = useState(false);
	const known = shown === "split" || shown === "original" ? hasOriginal : editor[shown] !== "";
	const at = isHeld && hasOriginal ? "original" : known ? shown : "picture";
	const url = usePicture(read, editor[at === "before" ? "before" : "picture"], edge);
	const wantsOriginal = at === "split" || at === "original";
	// A cut picture shows a part of it: it is fetched as much larger, and whole only where the picture itself is.
	const larger = Math.max(1, full.width / Math.max(1, width), full.height / Math.max(1, height));
	const ofResult =
		!wantsOriginal || !isSource ? "" : seenEdge === 0 ? result.key : sized(result.key, sizeFor(seenEdge * larger, 1));
	const found = useResultUrl(read, ofResult).url;
	const [last, setLast] = useState({ key: "", url: "" });
	const resultKey = result?.key ?? "";
	useEffect(() => {
		if (found !== "") setLast({ key: resultKey, url: found });
	}, [found, resultKey]);
	// The one of before stays until a larger one is there.
	const resultUrl = found || (last.key === resultKey ? last.url : "");
	const heldUrl = usePicture(read, wantsOriginal && !isSource ? editor.original : "", edge);
	const unedited = isSource ? resultUrl : heldUrl;
	const previewed = step !== undefined && previewing && !crops && look.url !== "" && at !== "before";
	const choices = (["picture", "before", "original"] as const).filter((one) =>
		one === "original" ? hasOriginal && steps.length > 0 : editor[one] !== "",
	);
	const showsResult = url === "" && !previewed && phase === "paused" && !computes && result !== null;

	// Under a finger the commands are scrolled below the picture, and what one is set with comes above them.
	const share = useShare();
	const rest = useRef<HTMLDivElement>(null);
	const command = setting?.command.id;
	const named = COMMANDS.find(({ id }) => id === editor.named);
	useEffect(() => {
		if (!isTouched || command === undefined) return;
		const panel = rest.current?.querySelector<HTMLElement>("[data-command-panel]");
		if (rest.current && panel) rest.current.scrollTop = panel.offsetTop - 6;
	}, [isTouched, command]);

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

	const both = phase === "open" && (
		<button
			aria-pressed={at === "split"}
			className={styles.both}
			data-compare="split"
			disabled={!hasOriginal || (steps.length === 0 && !previewed)}
			onClick={() => show(at === "split" ? "picture" : "split")}
			type="button"
		>
			<svg aria-hidden="true" viewBox="0 0 20 20">
				<rect height="13" rx="2" width="17" x="1.5" y="3.5" />
				<path d="M3.5 3.5H10v13H3.5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z" />
			</svg>
			{e("both")}
		</button>
	);
	const compare = choices.length > 1 && (
		<SegmentedControl.Root
			aria-label={e("compare")}
			className={styles.compare}
			density="compact"
			onValueChange={([next]) => next !== undefined && show(next)}
			value={at === "split" ? [] : [at]}
		>
			{choices.map((one) => (
				<SegmentedControl.Item data-compare={one} key={one} value={one}>
					{e(SHOWN[one])}
				</SegmentedControl.Item>
			))}
		</SegmentedControl.Root>
	);

	const reopen = orders !== undefined && (phase === "closed" || phase === "paused") && (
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
		<div
			className={isTouched ? styles.whole : styles.large}
			data-editor={phase}
			data-whole={isTouched ? "" : undefined}
			style={isTouched ? share.style : undefined}
		>
			<div className={isTouched ? styles.pictureSide : styles.stageSide}>
				{!isTouched && (url !== "" || previewed) && (
					<div className={styles.choose}>
						{both}
						{compare}
						{hasOriginal && steps.length > 0 && <span className={styles.quiet}>{e("holdHint")}</span>}
					</div>
				)}
				{showsResult ? (
					<Picture
						alt={t("picture", run!.name)}
						key={result.key}
						online={online}
						pictureKey={result.key}
						read={read}
					/>
				) : url === "" && !previewed ? (
					<div className={styles.empty}>
						<p>
							{editor.busy !== ""
								? e("busy", editor.busy)
								: phase === "open"
									? e("busy", "resume")
									: phase === "closed"
										? e(monitor?.picture == null ? "noResult" : "notBegun")
										: e("pausedHint", steps.length)}
						</p>
						{reopen}
					</div>
				) : (
					<Viewer
						alt={e("picture", run?.name ?? "", e("stepsCount", steps.length))}
						height={height}
						onEdge={grow}
						note={
							(previewed || editor.busy !== "") && (
								<output className={styles.badge} data-badge="">
									{editor.busy !== "" ? e("busy", editor.busy) : e("previewOf")}
								</output>
							)
						}
						onHold={hasOriginal && steps.length > 0 ? holdOriginal : undefined}
						split={
							wantsOriginal
								? {
										...{ url: unedited, left: e("earlier"), right: e("later") },
										...{ lies: place && { place, size: full }, isWhole: at === "original" },
									}
								: undefined
						}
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
				)}
				{isTouched && (
					<div className={styles.under}>
						{open &&
							(["undo", "redo"] as const).map((kind) => (
								<button
									aria-label={e(kind)}
									data-redo-step={kind === "redo" ? "" : undefined}
									data-undo-step={kind === "undo" ? "" : undefined}
									disabled={busy || (kind === "undo" ? steps : redo).length === 0}
									key={kind}
									onClick={() => void orders.give({ kind, seen })}
									type="button"
								>
									<Sign of={kind} />
								</button>
							))}
						{(url !== "" || previewed) && (
							<>
								{both}
								{compare}
							</>
						)}
					</div>
				)}
			</div>
			{isTouched && share.edge}
			<div className={styles.rest} data-editor-rest="" ref={rest}>
				<div className={styles.notes}>
					{showsResult && steps.length > 0 && (
						<p className={styles.quiet} data-result-shown="">
							{e("resultHint", steps.length)}
						</p>
					)}
					{(url !== "" || showsResult) && phase === "paused" && reopen}
					{phase === "open" && steps.length > 0 && editor.offer !== "none" && editor.original === "" && (
						<p className={styles.quiet} data-no-before="">
							{e("noBefore")}
						</p>
					)}
					<Elsewhere arrange={arrange} editor={editor} />
					<Notes busy={busy} editor={editor} orders={orders} rerun={rerun} />
					{orders !== undefined && runs === "running" && (
						<p className={styles.warning} data-loads-run="">
							{e("loadsRun")}
						</p>
					)}
					{computes && monitor !== null && <Computing isPrevious={url !== ""} monitor={monitor} />}
					{computes && (
						<p className={styles.warning} data-computes="">
							{e(phase === "open" ? "computesOpen" : "computes")}
						</p>
					)}
				</div>
				<div className={styles.foot}>
					{orders === undefined && editor.elsewhere === null && (
						<p className={styles.quiet} data-editor-who="">
							{e("who")}
						</p>
					)}
					<details className={styles.more} data-editor-more="">
						<summary>{e("more")}</summary>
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
							<OldCopyList
								old={editor.old}
								onDelete={
									orders === undefined ? undefined : (file) => orders.give({ kind: "deleteCopy", file })
								}
							/>
						)}
						{orders !== undefined && <p className={styles.quiet}>{e("writes")}</p>}
						{orders !== undefined && phase === "open" && editor.pixels > 0 && (
							<p className={styles.quiet}>{e("memory", memoryWords(t, memoryOf(editor)), editor.most)}</p>
						)}
					</details>
				</div>
				<div className={styles.tools}>
					{open && (
						<div className={styles.row}>
							{!isTouched && (
								<>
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
								</>
							)}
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
					{open && named !== undefined && setting === undefined && (
						<div className={styles.note} data-note="named">
							<p>{e("named", e("command", named.id))}</p>
							<div className={styles.row}>
								<Button data-named="" disabled={busy} hierarchy="secondary" onClick={() => begin(named)}>
									{e("openNamed")}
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
								<CropFields
									crop={setting.crop}
									height={height}
									onCrop={(crop) => set({ crop })}
									width={width}
								/>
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
							{open && (
								<div className={styles.row}>
									<AskAi
										label={e("askAi")}
										subject={{ kind: "edit" }}
										title={e("picture", run?.name ?? "", e("stepsCount", steps.length))}
									/>
								</div>
							)}
							{steps.length === 0 ? (
								<p className={styles.quiet}>{e("noSteps")}</p>
							) : (
								<ol className={styles.steps}>
									{steps.map((step, n) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: a step is its place among the others
										<li key={n}>
											<span>{stepWords(step)}</span>
											{step.ai && (
												<>
													{" "}
													<span className={styles.aiMark} data-by-ai="">
														{e("byAi")}
													</span>
												</>
											)}
											{open && step.ai && (
												<Button
													aria-label={e("removeOf", stepWords(step))}
													data-remove-step={n}
													density="compact"
													disabled={busy}
													hierarchy="tertiary"
													onClick={() => void orders.give({ kind: "remove", seen, at: n })}
												>
													{e("remove")}
												</Button>
											)}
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
							<Remembered busy={busy} editor={editor} orders={orders} />
						</section>
					)}
					{phase === "closed" && <Remembered busy={busy} editor={editor} orders={orders} />}
					{open && (
						<>
							<Presets busy={busy} editor={editor} orders={orders} />
							<Export busy={busy} editor={editor} orders={orders} />
						</>
					)}
				</div>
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
