// What the tiles offer of new runs, reports, deletions and folders: how the last start went, a queue run by run, and the
// questions before each. An Admin of the Pi is offered starts and reports, an owner deletions and folders; the server
// decides it again.

import { Button } from "@earendil-works/elanor-react";
import { createContext, type ReactNode, useContext, useId, useState } from "react";
import type { Monitor, RunRef } from "../contract.ts";
import { sameRun } from "../contract.ts";
import type { Deleted, DeleteLook, GrantLook, Launch, Launches } from "../launch.ts";
import { launchMessages } from "../launch-messages.ts";
import { ConfirmSheet, ErrorLine, useAction, useMessages } from "../shell/page.ts";
import type { Arranger } from "../table-view.tsx";
import { clock, useWords } from "../words.ts";
import styles from "./launch.module.css";
import { Path } from "./path.tsx";

export const useLaunchWords = () => useMessages(launchMessages).t;

export type Launching = {
	readonly launches: Launches;
	/** Undefined for who isn't an Admin of the Pi. */
	readonly arrange: Arranger | undefined;
	/** Undefined for who isn't an owner of the Pi. */
	readonly owning: Arranger | undefined;
	/** Undefined for who may not delete runs. */
	readonly deleting: Arranger | undefined;
	readonly online: boolean;
	/** Opens the question before a start. */
	readonly open: () => void;
};
const Context = createContext<Launching | undefined>(undefined);
export const LaunchProvider = Context.Provider;
export function useLaunching(): Launching {
	const launching = useContext(Context);
	if (launching === undefined) throw new Error("tile-compile: the launches outside the table");
	return launching;
}

/** Opens the question before a new run. It starts nothing. */
export function NewRun() {
	const l = useLaunchWords();
	const { arrange, open } = useLaunching();
	if (arrange === undefined) return null;
	return (
		<Button data-new-run="" density="compact" hierarchy="secondary" onClick={open}>
			{l("start")}
		</Button>
	);
}

/** How the last start of this table went, until the run itself tells it. `short`: of a queue one line. */
export function LaunchNote({ monitor, short = false }: { readonly monitor: Monitor | null; readonly short?: boolean }) {
	const l = useLaunchWords();
	const { launches } = useLaunching();
	const { launch, queue } = launches;
	// Who was refused was told at once. What was never found is of no use any more once there is a newer run.
	const isTold = ({ state, id, at, queue }: Launch) =>
		state === "refused" ||
		(state === "notFound" && monitor !== null && monitor.run.modified > at) ||
		(state === "started" && (queue || monitor?.run.id !== id || monitor.phases.length > 0));
	return (
		<>
			{launch !== null && !isTold(launch) && (
				<output className={styles.sent} data-launch={launch.state}>
					{l("launch", launch.state, launch.id, clock(launch.at), launch.words)}
				</output>
			)}
			{queue !== null &&
				(short ? (
					queue.queueState === "running" && (
						<p className={styles.line} data-queue-line="">
							<QueueWords launch={queue} />
						</p>
					)
				) : (
					<Queue launch={queue} shown={monitor?.run.id ?? ""} />
				))}
		</>
	);
}

function QueueWords({ launch: { items, queueState } }: { readonly launch: Launch }) {
	const l = useLaunchWords();
	return (
		<>
			<b>{l("queue")}</b>: {l("queueState", queueState)},{" "}
			{l("queueDone", items.filter(({ state }) => state === "ok").length, items.length)}
		</>
	);
}

function Queue({ launch, shown }: { readonly launch: Launch; readonly shown: string }) {
	const l = useLaunchWords();
	const { arrange } = useLaunching();
	const watching = useAction(arrange);
	const { items, queueState, stop, job, runsDir, stopWords } = launch;
	const isOver = queueState !== "running";
	return (
		<section aria-label={l("queue")} className={styles.queue} data-queue={queueState}>
			<p>
				<QueueWords launch={launch} />
			</p>
			<ol>
				{items.map(({ filter, run, state, error }) => {
					const began = state !== "pending";
					const name = filter || run.split("/").at(-1)!;
					const dir = `${runsDir.replace(/\/+$/, "")}/${run}`;
					return (
						<li data-queued={state} key={run}>
							{began && arrange !== undefined && run !== shown ? (
								<button
									aria-label={l("queueShow", name)}
									onClick={() =>
										void watching.overlap((ctx) => arrange.watchRun({ run: { id: run, dir } }, ctx))
									}
									type="button"
								>
									{name}
								</button>
							) : (
								<b>{name}</b>
							)}
							<span>{!began && isOver ? l("queueNever") : l("queueItem", state)}</span>
							{error !== "" && <small lang="en">{error}</small>}
						</li>
					);
				})}
			</ol>
			<ErrorLine text={watching.error} />
			{stop !== "" && !isOver && (
				<output className={styles.sent} data-queue-stopping={stop}>
					{l("queueStopState", stop, stopWords)}
				</output>
			)}
			{!isOver && (stop === "" || stop === "refused" || stop === "unclear") && arrange !== undefined && (
				<StopQueue arrange={arrange} job={job} />
			)}
		</section>
	);
}

function StopQueue({ arrange, job }: { readonly arrange: Arranger; readonly job: string }) {
	const l = useLaunchWords();
	const [asking, setAsking] = useState(false);
	const [said, setSaid] = useState("");
	return (
		<>
			<Button
				data-stop-queue=""
				density="compact"
				hierarchy="secondary"
				onClick={() => setAsking(true)}
				semantic="negative"
			>
				{l("queueStop")}
			</Button>
			{said !== "" && <output className={styles.sent}>{said}</output>}
			{asking && (
				<ConfirmSheet
					act={l("queueStopGo")}
					data={{ "data-stop-queue-confirm": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async (ctx) => {
						const { kind } = await arrange.stopQueue({ job }, ctx);
						// What was asked for shows by itself, for everyone at the table.
						setSaid(kind === "none" ? l("queueStopNone") : "");
					}}
					text={l("queueStopText")}
					title={l("queueStopTitle")}
				/>
			)}
		</>
	);
}

/** Has the report of the shown run written, and tells how that goes. */
export function MakeReport({ monitor }: { readonly monitor: Monitor }) {
	const l = useLaunchWords();
	const { arrange, launches, online } = useLaunching();
	const [asking, setAsking] = useState(false);
	const [said, setSaid] = useState("");
	const { run } = monitor;
	const mine = launches.report !== null && sameRun(launches.report.run, run) ? launches.report : null;
	const waits = mine !== null && ["sending", "running", "unclear"].includes(mine.state);
	return (
		<>
			{mine !== null && (
				<output className={styles.sent} data-report-state={mine.state}>
					{l("reportState", mine.state, clock(mine.at), mine.words)}
				</output>
			)}
			{said !== "" && <output className={styles.sent}>{said}</output>}
			{arrange !== undefined && monitor.state === "ended" && !waits && (
				<Button data-make-report="" disabled={!online} hierarchy="tertiary" onClick={() => setAsking(true)}>
					{l(monitor.report === null ? "report" : "reportAgain")}
				</Button>
			)}
			{asking && arrange !== undefined && (
				<ConfirmSheet
					act={l("reportGo")}
					danger={false}
					data={{ "data-report-confirm": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async (ctx) => {
						const { kind, words } = await arrange.makeReport({ run: { id: run.id, dir: run.dir } }, ctx);
						if (kind === "failed" || kind === "moved") throw new Error(l("reportFailed", kind, words));
						setSaid(kind === "active" ? l("reportNo") : "");
					}}
					text={l("reportText")}
					title={l("report")}
				/>
			)}
		</>
	);
}

/** Deletes the shown run, one at a time and by its name. */
export function DeleteRun({ monitor }: { readonly monitor: Monitor }) {
	const l = useLaunchWords();
	const { deleting, launches } = useLaunching();
	const action = useAction(deleting);
	const [look, setLook] = useState<DeleteLook>();
	const [said, setSaid] = useState("");
	const { id, dir } = monitor.run;
	const last = launches.deletion;
	if (deleting === undefined) return null;
	const ask = async () => {
		setSaid("");
		const result = await action.run((ctx) => deleting.lookDelete({ run: { id, dir } }, ctx));
		if (result.kind !== "done") return;
		if (result.value.kind === "ready") setLook(result.value);
		else setSaid(l("deleteLook", result.value.kind, result.value.what, result.value.words));
	};
	const waits = last !== null && ["sending", "unclear"].includes(last.state);
	return (
		<div data-delete-run="">
			<p className={styles.note}>{l("deleteNote")}</p>
			<Button
				data-delete=""
				density="compact"
				disabled={waits || monitor.state !== "ended"}
				hierarchy="secondary"
				onClick={() => void ask()}
				pending={action.pending}
				semantic="negative"
			>
				{l("delete")}
			</Button>
			{last !== null && (sameRun(last.run, monitor.run) || waits) && (
				<output className={styles.sent} data-deletion={last.state}>
					{l("deletion", last.state, last.run.id, last.words)}
				</output>
			)}
			{said !== "" && (
				<output className={styles.sent} data-delete-said="">
					{said}
				</output>
			)}
			<ErrorLine text={action.error} />
			{look !== undefined && (
				<ConfirmDelete look={look} onClose={() => setLook(undefined)} deleting={deleting} run={{ id, dir }} />
			)}
		</div>
	);
}

function ConfirmDelete(props: {
	readonly run: RunRef;
	readonly look: DeleteLook;
	readonly deleting: Arranger;
	readonly onClose: () => void;
}) {
	const { run, look, deleting, onClose } = props;
	const { id } = run;
	const l = useLaunchWords();
	const t = useWords();
	const field = useId();
	const [typed, setTyped] = useState("");
	const [missing, setMissing] = useState<Deleted>();
	const [anyway, setAnyway] = useState(false);
	const size = look.bytes / 1024 ** 2;
	return (
		<ConfirmSheet
			act={l("deleteGo")}
			data={{ "data-delete-confirm": "" }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				if (typed !== id) throw new Error(l("deleted", "mistyped", ""));
				if (missing !== undefined && !anyway) throw new Error(l("deleted", "incomplete", ""));
				const incomplete = missing?.token ?? "";
				const went = await deleting.deleteRun({ run, typed, token: look.token, incomplete }, ctx);
				if (went.kind === "deleted" || went.kind === "unclear") return;
				setMissing(went.kind === "incomplete" ? went : undefined);
				setAnyway(false);
				throw new Error(l("deleted", went.kind, went.words));
			}}
			text={l("deleteText", look.dir)}
			title={l("deleteTitle", id)}
		>
			<p data-delete-size="">
				{l(
					"deleteSize",
					l("deleteFiles", t("number", look.files, 0), look.unseen.length === 0),
					l(
						"deleteBytes",
						size < 1024 ? `${t("number", size, 1)} MiB` : `${t("number", size / 1024, 1)} GiB`,
						t("number", look.unsized, 0),
					),
				)}{" "}
				{l("deleteKept")}
			</p>
			<Named list={look.unseen} name="unseen" text={l("deleteUnseen")} />
			<Named
				list={look.foreign}
				more={look.moreForeign === 0 ? "" : l("deleteMore", t("number", look.moreForeign, 0))}
				name="foreign"
				text={l("deleteForeign")}
			/>
			<Named list={look.unsure} name="unsure" text={l("deleteUnsure")} />
			{look.input === "" && <p className={styles.warning}>{l("deleteLightsUnknown")}</p>}
			{look.stays && <p data-delete-lights="">{l("deleteLights", look.input)}</p>}
			<p className={styles.note} data-delete-hidden="">
				{l("deleteMount")}
			</p>
			{missing !== undefined && (
				<div data-delete-missing="">
					<p className={styles.warning}>{l("deleteIncomplete")}</p>
					<ul className={styles.list} lang="en">
						{missing.issues.map(({ path, reason }) => (
							<li key={`${path} ${reason}`}>
								<code>
									<Path of={path} />
								</code>
								: {reason}
							</li>
						))}
					</ul>
					<label className={styles.tick}>
						<input
							checked={anyway}
							data-delete-anyway=""
							onChange={(event) => setAnyway(event.currentTarget.checked)}
							type="checkbox"
						/>
						{l("deleteAnyway")}
					</label>
				</div>
			)}
			<div className={styles.typed}>
				<label htmlFor={field}>{l("deleteType")}</label>
				<code>{id}</code>
				<input
					autoCapitalize="off"
					autoComplete="off"
					data-delete-name=""
					id={field}
					onChange={(event) => setTyped(event.currentTarget.value)}
					spellCheck={false}
					type="text"
					value={typed}
				/>
			</div>
		</ConfirmSheet>
	);
}

/** A warning with the paths it is about, nothing without any. */
function Named(props: {
	readonly name: string;
	readonly text: string;
	readonly list: readonly string[];
	readonly more?: string;
}) {
	const { name, text, list, more = "" } = props;
	if (list.length === 0) return null;
	return (
		<div className={styles.named} data-delete-named={name}>
			<p className={styles.warning}>{text}</p>
			<ul className={styles.list}>
				{list.map((path) => (
					<li key={path}>
						<code>
							<Path of={path} />
						</code>
					</li>
				))}
				{more !== "" && <li>{more}</li>}
			</ul>
		</div>
	);
}

/** Lets an owner allow the backend a folder. `onGranted` shows it. */
export function GrantFolder({
	from,
	onGranted,
}: {
	readonly from: string;
	readonly onGranted: (path: string) => void;
}): ReactNode {
	const l = useLaunchWords();
	const { owning } = useLaunching();
	const field = useId();
	const [asking, setAsking] = useState(false);
	const [path, setPath] = useState(from);
	const [said, setSaid] = useState("");
	/** Where the path as it is typed leads. */
	const [look, setLook] = useState<GrantLook>();
	const checking = useAction(owning);
	if (owning === undefined) return null;
	const check = async () => {
		const result = await checking.run((ctx) => owning.lookGrant({ path }, ctx));
		setLook(result.kind === "done" ? result.value : undefined);
	};
	return (
		<>
			<Button
				data-grant=""
				density="compact"
				hierarchy="tertiary"
				onClick={() => {
					setPath(from);
					setSaid("");
					setLook(undefined);
					setAsking(true);
				}}
			>
				{l("grant")}
			</Button>
			{said !== "" && (
				<output className={styles.sent} data-granted="">
					{said}
				</output>
			)}
			{asking && (
				<ConfirmSheet
					act={l("grantGo")}
					data={{ "data-grant-confirm": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async (ctx) => {
						if (look === undefined) throw new Error(l("grantUnchecked"));
						if (look.kind !== "ready") throw new Error(l("granted", look.kind, look.path, look.words));
						const went = await owning.grantFolder({ path, target: look.path }, ctx);
						const words = l("granted", went.kind, went.path, went.words);
						if (!["granted", "linked", "already"].includes(went.kind)) throw new Error(words);
						setSaid(words);
						onGranted(went.path);
					}}
					text={l("grantText")}
					title={l("grantTitle")}
				>
					<div className={styles.typed}>
						<label htmlFor={field}>{l("grantPath")}</label>
						<input
							autoCapitalize="off"
							autoComplete="off"
							data-grant-path=""
							id={field}
							onChange={(event) => {
								setPath(event.currentTarget.value);
								setLook(undefined);
							}}
							spellCheck={false}
							type="text"
							value={path}
						/>
					</div>
					<Button
						data-grant-check=""
						density="compact"
						hierarchy="secondary"
						onClick={() => void check()}
						pending={checking.pending}
					>
						{l("grantCheck")}
					</Button>
					<ErrorLine text={checking.error} />
					{look !== undefined && (
						<output
							className={look.kind === "ready" && look.known && !look.linked ? styles.sent : styles.warning}
							data-grant-look={look.kind}
						>
							{look.kind !== "ready"
								? l("granted", look.kind, look.path, look.words)
								: l(!look.known ? "grantUnknown" : look.linked ? "grantLinked" : "grantTarget", look.path)}
						</output>
					)}
					<p className={styles.note}>{l("grantUndo")}</p>
				</ConfirmSheet>
			)}
		</>
	);
}
