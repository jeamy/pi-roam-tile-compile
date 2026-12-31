// A tool's button with what stands behind it: a press has the server look what the order would do, a sheet shows exactly
// that, and only the sheet's last button sends it. And how the last one of a kind stands, with its cancel.
import { Button } from "@earendil-works/elanor-react";
import { ConfirmSheet, ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Arranger } from "../table-view.tsx";
import { Programs } from "../tiles/programs.tsx";
import shared from "../tiles/resume.module.css";
import { Free } from "../tiles/resume.tsx";
import { dayTime, useWords } from "../words.ts";
import { DOWNLOADS } from "./facts.ts";
import { jobsOf, type Order, type OrderKind, orderOf, type ToolJob, type ToolPlan } from "./model.ts";
import { useTools } from "./state.tsx";
import styles from "./tools.module.css";
import { sizeWords, useToolWords } from "./words.ts";

type Asked = { readonly order: Order; readonly plan: ToolPlan };

export function OrderButton(props: {
	readonly order: Order;
	readonly label: string;
	readonly primary?: boolean;
	readonly disabled?: boolean;
}) {
	const { order, label, primary = false, disabled = false } = props;
	const w = useToolWords();
	const { act } = useTools();
	const action = useAction(act);
	const [asked, setAsked] = useState<Asked>();
	const [said, setSaid] = useState("");
	if (act === undefined) return null;
	const ask = async () => {
		setSaid("");
		const result = await action.run((ctx) => act.planTool({ order }, ctx));
		if (result.kind === "done") setAsked({ order, plan: result.value });
	};
	const plan = asked?.plan;
	return (
		<div className={styles.order}>
			<Button
				data-order={order.kind}
				data-order-catalog={order.kind === "catalog" ? order.catalog : undefined}
				disabled={disabled}
				hierarchy={primary ? "primary" : "secondary"}
				onClick={() => void ask()}
				pending={action.pending}
			>
				{label}
			</Button>
			<ErrorLine text={action.error} />
			{plan?.kind === "failed" && (
				<output className={shared.bad} data-check-failed={plan.obstacles[0]?.code}>
					{w("checkFailed", plan.obstacles[0]?.code ?? "")}
				</output>
			)}
			{plan?.kind === "blocked" && <Obstacles plan={plan} />}
			{plan?.kind === "blocked" && (
				<Programs
					confirm={async ({ key, value }) => {
						const result = await action.run((ctx) => act.confirmProgram({ path: key, value }, ctx));
						if (result.kind !== "done") return result.kind === "failed" ? result.error : "";
						// Looked at anew: the sheet that opens then sends it.
						await ask();
						return "";
					}}
					list={plan.programs}
				/>
			)}
			{plan?.obstacles.some(({ code }) => code === "unclear") && (
				<FreeOrder act={act} kind={order.kind} onFreed={() => void ask()} stem={plan.stem} at="" />
			)}
			{said !== "" && (
				<output className={shared.warning} data-order-said="">
					{said}
				</output>
			)}
			{asked?.plan.kind === "ready" && (
				<Confirm
					act={act}
					asked={asked}
					onClose={() => setAsked(undefined)}
					onSaid={(kind, words) => {
						// How it goes on shows by itself, for everyone at the table.
						if (["started", "done", "refused", "halfway"].includes(kind)) setSaid("");
						else setSaid([w("started", kind), words].filter(Boolean).join(" "));
					}}
				/>
			)}
		</div>
	);
}

/** Shows what is known of an order without an answer, and frees it on a person's word, as for a resume. */
function FreeOrder(props: {
	readonly act: Arranger;
	readonly kind: OrderKind;
	readonly stem: string;
	/** Where it was sent, `""` for the table's backend. */
	readonly at: string;
	readonly onFreed: () => void;
}) {
	const { act, kind, stem, at: address, onFreed } = props;
	const w = useToolWords();
	return (
		<Free
			arrange={act}
			look={(ctx) => act.lookUnclearTool({ kind, stem, address }, ctx)}
			onFreed={onFreed}
			other={{ text: (time) => w("freeText", time), events: w("freeEvents") }}
			release={(token, gone, ctx) => act.releaseTool({ kind, stem, address, token, gone }, ctx)}
		/>
	);
}

function Obstacles({ plan: { obstacles } }: { readonly plan: ToolPlan }) {
	const w = useToolWords();
	return obstacles.map(({ code, what, words }) => (
		<div className={shared.bad} data-obstacle={code} key={`${code} ${what}`}>
			<output>{w("obstacle", code, what)}</output>
			{words !== "" && (
				<small className={shared.words} lang="en">
					{words}
				</small>
			)}
		</div>
	));
}

/** The one place an order is sent from: with the plan as it was when this opened. */
function Confirm(props: {
	readonly asked: Asked;
	readonly act: Arranger;
	readonly onClose: () => void;
	readonly onSaid: (kind: string, words: string) => void;
}) {
	const { act, onClose, onSaid } = props;
	const w = useToolWords();
	const t = useWords();
	const [{ order, plan }] = useState(props.asked);
	const [agreed, setAgreed] = useState({ replace: false, intoRun: false, besideRun: false });
	const [missed, setMissed] = useState(false);
	const { files, folder, bytes, inRuns, others, computes, notes, token } = plan;
	const { program, programFolder, source, archives } = plan;
	const names = others.map((one) => w("other", one)).join(", ");
	const ticks = [
		...(files.some(({ exists }) => exists) ? [["replace", w("agreeReplace")] as const] : []),
		...(inRuns.length > 0 ? [["intoRun", w("agreeRun", inRuns.join(", "))] as const] : []),
		...(computes && others.length > 0 ? [["besideRun", w("agreeBeside")] as const] : []),
	];
	return (
		<ConfirmSheet
			act={w("start")}
			danger={files.some(({ exists }) => exists)}
			data={{ "data-tool-confirm": order.kind }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				const missing = ticks.filter(([name]) => !agreed[name]).map(([, label]) => label);
				if (missing.length > 0) {
					setMissed(true);
					throw new Error(w("missingTick", missing.join(" ")));
				}
				const { kind, words } = await act.startTool({ order, token, agreed }, ctx);
				onSaid(kind, words);
			}}
			text={w("confirmText")}
			title={w("confirmTitle", w("kind", order.kind))}
		>
			<div className={styles.plan}>
				{plan.reads.length > 0 && (
					<p data-plan-reads="">
						<b>{w("reads")}</b>: <code>{plan.reads.join(", ")}</code>
					</p>
				)}
				{files.length > 0 && (
					<>
						<b>{w("writes")}</b>
						<ul className={shared.list} data-plan-files="">
							{files.map(({ path, exists, real }) => (
								<li data-exists={exists ? "" : undefined} key={path}>
									<code>{path}</code>
									{real !== "" && <code> → {real}</code>}
									{exists && <span className={shared.warning}> {w("replaced")}</span>}
								</li>
							))}
						</ul>
					</>
				)}
				{folder !== "" && (
					<p>
						<b>{w("intoFolder")}</b>: <code>{folder}</code>
					</p>
				)}
				{program !== "" && (
					<p data-plan-program="">
						<b>{w("runs")}</b>: <code>{program}</code>
						<br />
						<b>{w("dataDir")}</b>: <code>{programFolder}</code>
					</p>
				)}
				<Programs list={plan.programs} />
				{source !== "" && (
					<p data-plan-source="">
						<b>{w("source")}</b>: <code>{source}</code>
						<br />
						<b>{w("archive")}</b>: <code>{archives.join(", ")}</code>
					</p>
				)}
				{bytes !== null && (
					<p>
						<b>{w("size")}</b>: {w("sizeAbout", sizeWords(t, bytes))}
					</p>
				)}
				{notes.map(({ code, what }) => (
					<p data-note={code} key={code}>
						{w("note", code, what)}
					</p>
				))}
				{others.length > 0 && <p className={shared.warning}>{w("others", names)}</p>}
				{ticks.map(([name, label]) => (
					<label className={shared.tick} key={name}>
						<input
							aria-invalid={missed && !agreed[name]}
							checked={agreed[name]}
							data-agree={name}
							onChange={(event) => {
								const on = event.currentTarget.checked;
								setAgreed((now) => ({ ...now, [name]: on }));
							}}
							type="checkbox"
						/>
						<span>{label}</span>
					</label>
				))}
			</div>
		</ConfirmSheet>
	);
}

/** How the last one of `kind` stands; with `target` only when it is of that. */
export function JobState({ kind, target }: { readonly kind: OrderKind; readonly target?: string }) {
	const { tools } = useTools();
	const [last, ...before] = jobsOf(tools.jobs, kind).filter((job) => target === undefined || job.target === target);
	// Behind the last one, those without an answer: each is looked for and freed by itself.
	const open = before.filter(({ state }) => state === "unclear" || state === "sending");
	return [...(last === undefined ? [] : [last]), ...open].map((job) => <OneJob job={job} key={job.at} />);
}

function OneJob({ job }: { readonly job: ToolJob }) {
	const w = useToolWords();
	const { act, address } = useTools();
	const { kind, state, words, at } = job;
	const tone = state === "done" ? shared.good : state === "running" || state === "sending" ? "" : shared.warning;
	return (
		<div className={styles.job} data-job={kind} data-job-state={state}>
			<output className={tone}>{w("jobState", state)}</output>
			{words !== "" && (
				<small className={shared.words} lang="en">
					{words}
				</small>
			)}
			<small className={shared.words}>
				<code>{job.target}</code> {w("at", dayTime(at))}
				{job.address !== address && `, ${w("elsewhere", job.address)}`}
			</small>
			{state === "unclear" && act !== undefined && (
				<FreeOrder act={act} kind={kind} onFreed={() => {}} stem={job.stem} at={job.address} />
			)}
			{state === "running" && <Going job={job} />}
			{(state === "failed" || state === "cancelled") && DOWNLOADS.has(kind) && <GoOn job={job} />}
		</div>
	);
}

function Going({ job }: { readonly job: ToolJob }) {
	const w = useToolWords();
	const t = useWords();
	const { tools, act } = useTools();
	const now = tools.progress[job.kind];
	const { stage = "", part = null, received = null, total = null, done = null, files = null } = now ?? {};
	const isLoading = DOWNLOADS.has(job.kind);
	const words = [
		stage === "" ? "" : w("stage", stage),
		done === null || files === null ? "" : w("ofFiles", Math.min(done, files - 1), files),
		received === null || !isLoading
			? ""
			: total === null
				? sizeWords(t, received)
				: w("ofBytes", sizeWords(t, received), sizeWords(t, total)),
		part === null ? "" : t("percent", part),
	].filter(Boolean);
	const canCancel = act !== undefined && (!isLoading || stage === "" || stage === "download");
	return (
		<>
			{part !== null && <progress aria-label={w("kind", job.kind)} max={1} value={part} />}
			{words.length > 0 && <small data-progress="">{words.join(", ")}</small>}
			{canCancel && job.kind !== "solve" && <CancelButton act={act} job={job} />}
		</>
	);
}

function CancelButton({ act, job: { kind, job } }: { readonly act: Arranger; readonly job: ToolJob }) {
	const w = useToolWords();
	const [asking, setAsking] = useState(false);
	const [said, setSaid] = useState("");
	return (
		<div>
			<Button
				data-cancel={kind}
				density="compact"
				hierarchy="secondary"
				onClick={() => setAsking(true)}
				semantic="negative"
			>
				{w("cancel")}
			</Button>
			{said !== "" && <output className={shared.warning}>{said}</output>}
			{asking && (
				<ConfirmSheet
					act={w("cancelGo")}
					data={{ "data-cancel-confirm": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async (ctx) => {
						const { kind: went, words } = await act.cancelTool({ kind, job }, ctx);
						setSaid(went === "requested" ? "" : [w("cancelBack", went), words].filter(Boolean).join(" "));
					}}
					text={w(DOWNLOADS.has(kind) ? "cancelDownload" : "cancelCompute")}
					title={w("cancelTitle", w("kind", kind))}
				/>
			)}
		</div>
	);
}

/** A download that broke off goes on where it did, or begins anew: what is there of it may be broken. */
function GoOn({ job: { kind, mark } }: { readonly job: ToolJob }) {
	const w = useToolWords();
	const catalog = kind === "catalog" ? { catalog: mark.value as Order["catalog"] } : {};
	return (
		<div className={shared.actions}>
			{/* Before tile_compile 6e553d17 the backend takes the archive of a catalog for the catalog, and doesn't go on with it. */}
			{kind !== "catalog" && <OrderButton label={w("goOn")} order={orderOf(kind, { again: true })} />}
			<OrderButton label={w("anew")} order={orderOf(kind, { ...catalog, restart: true })} />
		</div>
	);
}
