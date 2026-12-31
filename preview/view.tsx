// A preview large: the parameters with their help on one side, the picture before and after on the other. Values are
// tried here alone; only a press takes them into the table's draft, from where the usual way leads to the resume.
import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import { ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import type { Param } from "../config/catalog.ts";
import { readValue, typedOf } from "../config/values.ts";
import { type Edit, type Monitor, sameRun } from "../contract.ts";
import { type Desk, DeskProvider, useDesk } from "../desk.tsx";
import { Viewer } from "../editor/viewer.tsx";
import type { Reading } from "../table-view.tsx";
import { ParamHelp, ParamRow } from "../tiles/param.tsx";
import { ControlProvider, useControl } from "../tiles/run-control.tsx";
import { useWords } from "../words.ts";
import type { PreviewKind, Previews, Shown } from "./model.ts";
import { beyondOf, boundsOf, isWithin, pathsOf, shortOf, withoutPreview } from "./params.ts";
import styles from "./preview.module.css";
import { usePreviewUrl, useRendering } from "./render.ts";
import { usePreviewWords } from "./words.ts";

/** The phase a preview is of. */
export const PHASE = { bge: "BGE", hms: "HYPERMETRIC_STRETCH" } as const;

type Props = {
	readonly kind: PreviewKind;
	readonly monitor: Monitor;
	readonly previews: Previews;
	readonly read: Reading | undefined;
};

export function PreviewLarge(props: Props) {
	const { kind, monitor, previews, read } = props;
	const v = usePreviewWords();
	const t = useWords();
	const outer = useDesk();
	const control = useControl();
	const { arrange } = control;
	const { config, draft, byPath, runs } = outer;
	/** The values tried here, as JSON by path. */
	const [tried, setTried] = useState<Readonly<Record<string, string>>>({});
	const [taken, setTaken] = useState(false);
	/** Taken over with the value the shared config has: the draft holds nothing for them, the resume is told by name. */
	const [shared, setShared] = useState<readonly string[]>([]);
	const [refusal, setRefusal] = useState("");
	const known = previews[kind];
	const last = known !== null && sameRun(known.run, monitor.run) ? known : null;

	const own = config.run !== null && sameRun(config.run.run, monitor.run) ? config.run.values : undefined;
	const ofRun = (path: string) => own?.[path] ?? byPath.get(path)?.fallback;
	const inDraft = (path: string) => draft.edits[path]?.json ?? ofRun(path);
	// Who can't try anything sees what the picture was made with.
	const valueAt = (path: string) =>
		arrange === undefined ? (last?.values[path] ?? inDraft(path)) : (tried[path] ?? inDraft(path));
	const params = pathsOf(kind).flatMap((path) => byPath.get(path) ?? []);
	const differing = params.filter(({ path }) => valueAt(path) !== ofRun(path)).map(({ path }) => path);
	const news = Object.keys(tried).filter((path) => tried[path] !== inDraft(path) && !shared.includes(path));

	const without = withoutPreview(kind, valueAt);
	const isOver = monitor.state === "ended";
	const possible = isOver && own !== undefined && without === undefined;
	const wanted = Object.fromEntries(differing.map((path) => [path, typedOf(valueAt(path)!)]));
	const busyRun = runs !== "none";
	const rendering = useRendering({
		...{ arrange, kind, run: monitor.run, quiet: busyRun },
		wanted: possible ? JSON.stringify(wanted) : "",
	});

	const desk: Desk = {
		...outer,
		draft: {
			...draft,
			edits: Object.fromEntries(
				differing.map((path): [string, Edit] => {
					const json = valueAt(path)!;
					return [path, { json, source: json, from: "hand" }];
				}),
			),
		},
		valueAt,
		savedOf: ofRun,
		doing:
			arrange === undefined || outer.doing === undefined
				? undefined
				: {
						...outer.doing,
						edit: async (changes) => {
							setTaken(false);
							setShared((now) => now.filter((path) => !(path in changes)));
							setTried((now) => {
								const next = { ...now };
								for (const [path, typed] of Object.entries(changes)) {
									const param = byPath.get(path);
									const value = param && typed !== null ? readValue(param, typed) : undefined;
									const json = typed === null ? ofRun(path) : value?.ok ? value.value.json : undefined;
									if (json !== undefined) next[path] = json;
								}
								return next;
							});
							return { ok: true, value: null };
						},
					},
	};
	const take = async () => {
		// A draft keeps no change that says what the shared config says.
		const said = news.filter((path) => tried[path] === outer.savedOf(path));
		const outcome = await outer.doing?.edit(
			Object.fromEntries(news.map((path) => [path, typedOf(tried[path]!)])),
			"hand",
		);
		if (outcome === undefined) return;
		setRefusal(outcome.ok ? "" : outcome.error);
		setTaken(outcome.ok);
		if (!outcome.ok) return;
		setShared((now) => [...now, ...said]);
		// They stay here: they are what the resume is to take.
		setTried((now) =>
			Object.fromEntries(Object.entries(now).filter(([path]) => [...shared, ...said].includes(path))),
		);
	};
	/** What the preview shows, to be handed to the resume: each value, and whether the draft holds it. */
	const handOver = () =>
		Object.fromEntries(
			differing.map((path) => {
				const after = valueAt(path)!;
				return [path, { after, isSaved: draft.edits[path]?.json !== after }];
			}),
		);
	/** Of those taken without a change in the draft: the ones the shared config states, and those that are the default. */
	const stated = shared.filter((path) => config.values[path] !== undefined);
	const unstated = shared.filter((path) => config.values[path] === undefined);
	const isCurrent = last !== null && Object.keys(last.values).every((path) => last.values[path] === valueAt(path));
	const { pending, trouble, error, live, compute } = rendering;
	const waits = pending && previews.busy !== kind;
	return (
		<div className={styles.preview} data-preview={kind}>
			<div className={styles.side}>
				<div className={styles.states} aria-live="polite">
					{pending && <output data-preview-busy="">{v(waits ? "waiting" : "computing")}</output>}
					{!pending && last !== null && last.modified !== monitor.run.modified && (
						<output className={styles.warning}>{v("older")}</output>
					)}
					{!pending && last !== null && last.modified === monitor.run.modified && !isCurrent && (
						<output className={styles.warning} data-other-values="">
							{v("others")}
						</output>
					)}
					{trouble !== undefined && (
						<output className={styles.bad} data-preview-trouble={trouble.kind}>
							{v("failed", trouble.kind, trouble.words)}
						</output>
					)}
					{without !== undefined && <output className={styles.warning}>{v("without", without)}</output>}
					{!isOver && <output className={styles.warning}>{v("own")}</output>}
					{isOver && busyRun && <output className={styles.warning}>{v("beside")}</output>}
				</div>
				<ErrorLine text={error} />
				{arrange === undefined ? (
					<p className={styles.quiet} data-preview-who="">
						{v("who")}
					</p>
				) : (
					<>
						<div className={styles.actions}>
							<Button
								data-compute=""
								disabled={!possible || (live && !busyRun && isCurrent && trouble === undefined)}
								hierarchy={last === null || busyRun ? "primary" : "secondary"}
								onClick={compute}
								pending={pending}
							>
								{v(last === null ? "compute" : "again")}
							</Button>
							<Button
								data-take=""
								disabled={news.length === 0}
								hierarchy="secondary"
								onClick={() => void take()}
							>
								{v("take")}
							</Button>
							{differing.length > 0 && news.length === 0 && control.resumable && (
								<Button
									data-to-resume=""
									hierarchy="secondary"
									onClick={() => control.open({ from: null, all: false, picked: handOver() })}
								>
									{v("toResume", PHASE[kind])}
								</Button>
							)}
						</div>
						<p className={styles.quiet}>
							{shared.length > 0
								? [
										stated.length > 0 ? v("takenShared", stated.join(", ")) : "",
										unstated.length > 0 ? v("takenDefault", unstated.join(", ")) : "",
									]
										.filter(Boolean)
										.join(" ")
								: taken
									? v("taken")
									: live
										? v(busyRun ? "notLive" : "live")
										: ""}
						</p>
						<ErrorLine text={refusal} />
					</>
				)}
				{last === null ? (
					<p className={styles.empty} data-no-preview="">
						{v("none")}
					</p>
				) : (
					<Pictures kind={kind} read={read} shown={last} />
				)}
				{last !== null && <Measures kind={kind} shown={last} />}
				<section className={styles.panel} data-limits="">
					<h3>{v("limits")}</h3>
					<ul>
						{shortOf(kind, (path) => tried[path] ?? inDraft(path)).map((code) => (
							<li key={code}>{v("limit", code, kind)}</li>
						))}
						{beyondOf(kind, valueAt).map(({ path, name, least, most }) => (
							<li className={styles.warning} key={path}>
								{v("beyond", name, least, most)}
							</li>
						))}
					</ul>
					<p className={styles.quiet}>{v("writes")}</p>
				</section>
			</div>
			<section className={styles.panel} data-preview-params="">
				<h3>{v("parameters")}</h3>
				<p className={styles.quiet}>{v("parametersNote")}</p>
				{own === undefined && <p>{t("configReading")}</p>}
				<DeskProvider desk={desk}>
					<ControlProvider value={{ ...control, openPreview: undefined }}>
						{params.map((param) => (
							<Tried key={param.path} kind={kind} param={param} />
						))}
					</ControlProvider>
				</DeskProvider>
			</section>
		</div>
	);
}

/** A parameter with its field, its help on a press, and a slider where its bounds are known. */
function Tried({ param, kind }: { readonly param: Param; readonly kind: PreviewKind }) {
	const { valueAt, doing } = useDesk();
	const [open, setOpen] = useState(false);
	const { path, type } = param;
	const bounds = boundsOf(kind, path);
	const now = Number(valueAt(path));
	return (
		<div className={styles.tried}>
			<ParamRow onSelect={() => setOpen(!open)} param={param} selected={open} />
			{/* Outside its ends a slider would stand at one of them and tell another value. */}
			{bounds !== undefined && isWithin(bounds, now) && (
				<input
					aria-label={path}
					className={styles.slider}
					data-slider={path}
					disabled={doing === undefined}
					max={bounds[1]}
					min={bounds[0]}
					onChange={(event) => {
						const to = event.currentTarget.valueAsNumber;
						// Without the digits a step of a hundredth leaves behind.
						void doing?.edit(
							{ [path]: String(type === "integer" ? Math.round(to) : Number(to.toFixed(4))) },
							"hand",
						);
					}}
					step={type === "integer" ? (path.endsWith("patch_size") ? 2 : 1) : stepOf(bounds[1] - bounds[0])}
					type="range"
					value={now}
				/>
			)}
			{open && <ParamHelp detailed={false} param={param} />}
		</div>
	);
}

/** A power of ten, so that round values can be hit. */
const stepOf = (range: number) => 10 ** Math.floor(Math.log10(range / 100));

type View = "after" | "before" | "split" | "model";

function Pictures({
	shown,
	kind,
	read,
}: {
	readonly shown: Shown;
	readonly kind: PreviewKind;
	readonly read: Reading | undefined;
}) {
	const v = usePreviewWords();
	const [view, setView] = useState<View>("after");
	const [at, setAt] = useState(50);
	const [dots, setDots] = useState(false);
	const views = (["after", "before", "split", "model"] as const).filter(
		(one) => one !== "model" || shown.model !== "",
	);
	const url = usePreviewUrl(read, view === "before" ? shown.before : view === "model" ? shown.model : shown.after);
	const other = usePreviewUrl(read, view === "split" ? shown.before : "");
	const { width, height, points, runName } = shown;
	const places = useMemo(() => points.map(({ x, y }) => ({ x: x * width, y: y * height })), [points, width, height]);
	const over =
		view === "split" || (dots && places.length > 0)
			? (pixel: number) => (
					<>
						{view === "split" && other !== "" && (
							<>
								<img
									alt=""
									className={styles.half}
									data-half=""
									draggable={false}
									src={other}
									style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}
								/>
								<span
									aria-hidden="true"
									className={styles.edge}
									style={{ left: `${at}%`, inlineSize: `${2 * pixel}px` }}
								/>
							</>
						)}
						{dots && (
							<svg aria-hidden="true" className={styles.dots} data-points="" viewBox={`0 0 ${width} ${height}`}>
								{places.map(({ x, y }) => (
									<circle cx={x} cy={y} key={`${x} ${y}`} r={3 * pixel} />
								))}
							</svg>
						)}
					</>
				)
			: undefined;
	return (
		<div className={styles.pictures}>
			<Viewer
				alt={v("alt", v(view), runName)}
				height={height}
				url={url}
				width={width}
				{...(over === undefined ? {} : { children: over })}
			/>
			<div className={styles.actions}>
				<SegmentedControl.Root
					aria-label={v("views")}
					onValueChange={([next]) => next !== undefined && setView(next as View)}
					value={[view]}
				>
					{views.map((one) => (
						<SegmentedControl.Item data-view-of={one} key={one} value={one}>
							{v(one)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
				{points.length > 0 && (
					<label className={styles.tick}>
						<input
							checked={dots}
							data-dots=""
							onChange={(event) => setDots(event.currentTarget.checked)}
							type="checkbox"
						/>
						{v("points")}
					</label>
				)}
			</div>
			{view === "split" && (
				<input
					aria-label={v("splitAt")}
					className={styles.slider}
					data-split=""
					max={100}
					min={0}
					onChange={(event) => setAt(event.currentTarget.valueAsNumber)}
					type="range"
					value={at}
				/>
			)}
			<p className={styles.quiet}>{v("beforeIs", kind)}</p>
		</div>
	);
}

function Measures({ shown, kind }: { readonly shown: Shown; readonly kind: PreviewKind }) {
	const v = usePreviewWords();
	const t = useWords();
	const { applied, failure, channels, facts, seconds } = shown;
	const number = (value: number | null) => (value === null ? "–" : t("number", Number(value.toPrecision(4)), 6));
	const pair = (from: number | null, to: number | null) =>
		from === null && to === null ? "–" : v("fromTo", number(from), number(to));
	return (
		<section className={styles.panel} data-measures="">
			<h3>{v("measures")}</h3>
			{!applied && <p className={styles.warning}>{v("notApplied", failure)}</p>}
			{kind === "bge" && channels.length > 0 && (
				<div className={styles.wide}>
					<table>
						<thead>
							<tr>
								{(["channel", "samples", "rms", "flat", "slope", "used"] as const).map((name) => (
									<th key={name} scope="col">
										{v(name)}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{channels.map(({ name, samples, rms, rejected, ...of }) => (
								<tr key={name}>
									<th scope="row">{name}</th>
									<td>{number(samples)}</td>
									<td>{number(rms)}</td>
									<td>{pair(of.flatBefore, of.flatAfter)}</td>
									<td>{pair(of.slopeBefore, of.slopeAfter)}</td>
									<td>{rejected === "" ? v("modelUsed") : v("modelRejected", rejected)}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{facts.length > 0 && (
				<dl className={styles.facts}>
					{facts.map(({ key, value }) => (
						<div key={key}>
							<dt>{v("fact", key)}</dt>
							<dd>{factOf(t, key, JSON.parse(value))}</dd>
						</div>
					))}
				</dl>
			)}
			<p className={styles.quiet}>{v("took", seconds < 1 ? "< 1 s" : t("duration", seconds))}</p>
		</section>
	);
}

function factOf(t: ReturnType<typeof useWords>, key: string, value: unknown): string {
	if (typeof value !== "number") return String(value);
	if (key === "scale") return t("percent", value);
	const text = t("number", Number(value.toPrecision(4)), 6);
	return key === "blackClip" || key === "whiteClip" ? `${text} %` : text;
}
