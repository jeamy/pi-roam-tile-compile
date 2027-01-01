// The raw stack: its frames, the values by group, where it goes, how far it is, and what it left.
import { Button } from "@earendil-works/elanor-react";
import { useEffect, useState } from "react";
import { useDesk } from "../desk.tsx";
import { useIsTouched } from "../mobile/shape.ts";
import { ErrorLine, useAction } from "../shell/page.ts";
import { Labelled, PathField, TextField } from "../tiles/fields.tsx";
import { rangeWords } from "../tiles/lights.tsx";
import { Facts, Panel } from "../tiles/parts.tsx";
import shared from "../tiles/resume.module.css";
import { statusWord, useWords } from "../words.ts";
import { useFormEdit, useSetValues } from "./fields.tsx";
import { orderOf, type Scanned, type Stacked, type StackParams, type StackPhase } from "./model.ts";
import { JobState, OrderButton } from "./order.tsx";
import { jobOf, useTools } from "./state.tsx";
import { type Part, Steps } from "./steps.tsx";
import styles from "./tools.module.css";
import { ValueList } from "./value-list.tsx";
import { useToolWords } from "./words.ts";

/** What stands beside the frames' folders. The rest is in the groups. */
const FRAMES = [
	...["lights_dir", "calibration.use_bias", "bias_dir", "calibration.use_dark", "darks_dir"],
	...["calibration.use_flat", "flats_dir", "darkflats_dir"],
];
const NONE: StackParams = { groups: [], params: [], ignored: [] };

/** The parameters as the backend has them now; `ask` asks again. */
function useStackParams(): { readonly list: StackParams; readonly ask: () => void } {
	const { read } = useTools();
	const { config } = useDesk();
	const { overlap } = useAction(read);
	const [list, setList] = useState(NONE);
	const [asked, setAsked] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: asked again on a press, and for another backend's parameters
	useEffect(() => {
		if (read === undefined) return;
		let over = false;
		void overlap((ctx) => read.stackParams(ctx)).then((result) => {
			if (!over && result.kind === "done") setList(result.value);
		});
		return () => {
			over = true;
		};
	}, [read, overlap, asked, config.stamp]);
	return { list, ask: () => setAsked((n) => n + 1) };
}

export function RawStack({ onSolve }: { readonly onSolve: () => void }) {
	const w = useToolWords();
	const { tools } = useTools();
	const { lights } = useDesk();
	const { list, ask } = useStackParams();
	const edit = useFormEdit();
	const isTouched = useIsTouched();
	const set = useSetValues("stack");
	const { stack: values, stackRuns, stackName } = tools.form;
	const byPath = new Map(list.params.map((param) => [param.path, param]));
	const baseOf = (path: string) => byPath.get(path)?.fallback;
	const shownIn = (paths: readonly string[]) => paths.flatMap((path) => byPath.get(path) ?? []);
	const groups = list.groups
		.map(({ id, paths }) => ({ id, params: shownIn(paths.filter((path) => !FRAMES.includes(path))) }))
		.filter(({ params }) => params.length > 0);
	const scanned = jobOf(tools, "scan")?.scanned ?? null;
	const job = jobOf(tools, "stack");
	const isKnown = list.params.length > 0;
	const lightsDir = String(JSON.parse(values.lights_dir ?? '""'));
	const inputs = (
		<Panel title={w("inputs")}>
			{isKnown ? (
				<ValueList baseOf={baseOf} onSet={set} params={shownIn(FRAMES)} set={values} />
			) : (
				<Away onAsk={ask} />
			)}
			<p className={shared.note}>{w("inputsNote")}</p>
			{isKnown && set !== undefined && lights.input !== "" && lights.input !== lightsDir && (
				<Button
					data-from-lights=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => void set([{ path: "lights_dir", typed: lights.input }])}
				>
					{w("fromLights")}
				</Button>
			)}
			<OrderButton disabled={lightsDir === ""} label={w("scan")} order={orderOf("scan")} />
			<JobState kind="scan" target={lightsDir} />
			{scanned !== null && scanned.folder === lightsDir && <Found scanned={scanned} />}
		</Panel>
	);
	const target = (
		<>
			<Labelled hint={w("runsDirHint")} label={w("runsDir")}>
				{(id) => (
					<PathField
						disabled={edit.isOff}
						field="stackRuns"
						files={false}
						id={id}
						onTake={(stackRuns) => edit({ stackRuns })}
						value={stackRuns}
					/>
				)}
			</Labelled>
			<Labelled hint={w("stackNameHint")} label={w("stackName")}>
				{(id) => (
					<TextField
						disabled={edit.isOff}
						field="stackName"
						id={id}
						onTake={(stackName) => edit({ stackName })}
						value={stackName}
					/>
				)}
			</Labelled>
		</>
	);
	const start = (
		<>
			<OrderButton disabled={lightsDir === ""} label={w("startStack")} order={orderOf("stack")} primary />
			<JobState kind="stack" />
			{job?.state === "running" && <Phases phases={tools.progress.stack?.phases ?? []} />}
		</>
	);
	const result = job?.stacked != null && <Left onSolve={onSolve} stacked={job.stacked} />;
	const parameters = (
		<Panel title={w("parameters")}>
			<p className={shared.note}>{w("parametersNote")}</p>
			{!isKnown && <Away onAsk={ask} />}
			{groups.map(({ id, params }) => {
				const own = params.filter(({ path }) => path in values).length;
				return (
					<details className={styles.values} data-group={id} key={id}>
						<summary>
							{w("group", id)}
							{own > 0 && <small> {w("own", own)}</small>}
						</summary>
						<ValueList baseOf={baseOf} onSet={set} params={params} set={values} />
					</details>
				);
			})}
			{list.ignored.length > 0 && <p className={shared.note}>{w("ignored", list.ignored.join(", "))}</p>}
		</Panel>
	);
	if (isTouched) {
		const none = w("nothingChosen");
		const isScanned = scanned !== null && scanned.folder === lightsDir;
		const own = Object.keys(values).filter((path) => !FRAMES.includes(path)).length;
		const parts: Part[] = [
			{ id: "inputs", title: w("inputs"), isSet: lightsDir !== "", body: inputs },
			{ id: "parameters", title: w("parameters"), isSet: true, body: parameters },
			{
				...{ id: "target", title: w("target"), isSet: stackRuns !== "" },
				body: <Panel title={w("target")}>{target}</Panel>,
			},
			{
				...{ id: "start", title: w("stepStart"), isSet: job?.stacked != null },
				body: (
					<>
						<Panel title={w("startStack")}>
							<Facts
								rows={[
									[w("inputs"), lightsDir === "" ? none : <code key="lights">{lightsDir}</code>],
									...(isScanned ? [[w("frames"), String(scanned.frames)] as const] : []),
									[w("ownValues"), String(own)],
									[w("runsDir"), stackRuns === "" ? none : <code key="runs">{stackRuns}</code>],
									[w("stackName"), stackName === "" ? none : stackName],
								]}
							/>
							{start}
						</Panel>
						{result}
					</>
				),
			},
		];
		return <Steps parts={parts} />;
	}
	return (
		<div className={shared.columns}>
			<div className={shared.column}>
				{inputs}
				<Panel title={w("target")}>
					{target}
					{start}
				</Panel>
				{result}
			</div>
			<div className={shared.column}>{parameters}</div>
		</div>
	);
}

function Away({ onAsk }: { readonly onAsk: () => void }) {
	const w = useToolWords();
	return (
		<div className={styles.order}>
			<p className={shared.note}>{w("parametersAway")}</p>
			<Button density="compact" hierarchy="secondary" onClick={onAsk}>
				{w("askAgain")}
			</Button>
		</div>
	);
}

function Found({ scanned }: { readonly scanned: Scanned }) {
	const w = useToolWords();
	const t = useWords();
	const { frames, looked, width, height, colorMode, bayer, exposure, gain, temperature, errors, warnings } = scanned;
	const none = w("notTold");
	const count = t("number", frames, 0);
	return (
		<div data-scanned="">
			<Facts
				rows={[
					[w("frames"), count],
					[w("pixels"), width === null || height === null ? none : `${width} × ${height}`],
					[w("colorMode"), [colorMode, bayer].filter(Boolean).join(", ") || none],
					[w("exposure"), rangeWords(t, exposure, (n) => t("seconds", n)) ?? none],
					[w("gain"), rangeWords(t, gain, (n) => n) ?? none],
					[w("temperature"), rangeWords(t, temperature, (n) => `${n} °C`) ?? none],
				]}
			/>
			{looked < frames && <p className={shared.note}>{w("looked", t("number", looked, 0), count)}</p>}
			{[...errors, ...warnings].map((one) => (
				<p className={shared.warning} key={one} lang="en">
					{one}
				</p>
			))}
		</div>
	);
}

function Phases({ phases }: { readonly phases: readonly StackPhase[] }) {
	const w = useToolWords();
	const t = useWords();
	if (phases.length === 0) return null;
	return (
		<>
			<h4>{w("phases")}</h4>
			<ol className={shared.phases} data-stack-phases="">
				{phases.map(({ name, status, part, reason }) => (
					<li data-phase={name} key={name}>
						<code>{name}</code>
						<span>
							{status === "running" ? `${statusWord(t, status)}, ${t("percent", part)}` : statusWord(t, status)}
							{reason !== "" && status !== "ok" && `: ${w("leftOut", reason)}`}
						</span>
					</li>
				))}
			</ol>
		</>
	);
}

/** What a raw stack left behind. */
function Left({ stacked, onSolve }: { readonly stacked: Stacked; readonly onSolve: () => void }) {
	const w = useToolWords();
	const t = useWords();
	const { read } = useTools();
	const opening = useAction(read);
	const edit = useFormEdit();
	const { folder, phases, total, accepted, rejected, used, pictures, hasReport } = stacked;
	const number = (value: number | null) => (value === null ? w("notTold") : t("number", value, 0));
	const open = async () => {
		if (read === undefined) return;
		// Opened within the press, or the browser takes it for a popup; its address comes a moment later.
		const page = window.open("about:blank", "_blank");
		if (page === null) return;
		page.opener = null;
		const result = await opening.run((ctx) => read.stackReportUrl(ctx));
		if (result.kind !== "done" || result.value === "") page.close();
		else page.location.replace(new URL(result.value, location.href).href);
	};
	return (
		<Panel title={w("result")}>
			<div data-stacked="">
				<Facts
					rows={[
						[w("folder"), <code key="folder">{folder}</code>],
						[w("frames"), number(total)],
						[w("accepted"), number(accepted)],
						[w("rejected"), number(rejected)],
						[w("used"), number(used)],
					]}
				/>
				{pictures.length > 0 && (
					<>
						<h4>{w("pictures")}</h4>
						<ul className={shared.list}>
							{pictures.map((path) => (
								<li key={path}>
									<code>{path}</code>
								</li>
							))}
						</ul>
					</>
				)}
				<Phases phases={phases} />
			</div>
			<div className={shared.actions}>
				{hasReport ? (
					<Button data-stack-report="" hierarchy="secondary" onClick={() => void open()}>
						{w("report")}
					</Button>
				) : (
					<p className={shared.note}>{w("noReport")}</p>
				)}
				{pictures[0] !== undefined && !edit.isOff && (
					<Button
						data-solve-stacked=""
						hierarchy="tertiary"
						onClick={() => void edit({ image: pictures[0]! }).then(({ ok }) => ok && onSolve())}
					>
						{w("toTools")}
					</Button>
				)}
			</div>
			<ErrorLine text={opening.error} />
		</Panel>
	);
}
