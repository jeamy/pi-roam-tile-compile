// A card that starts, resumes or stops a run, or exports a picture. A press on it opens the plugin's own look, filled in
// from the card, and sends nothing: that is done there alone, by the same button and with the same checks as ever.

import { Button } from "@earendil-works/elanor-react";
import { createContext, type ReactNode, useContext, useState } from "react";
import { visible } from "../backend/plain.ts";
import { rowsOf } from "../config/lights.ts";
import { type Run, type RunRef, sameRun } from "../contract.ts";
import { useDesk } from "../desk.tsx";
import type { Started, Stopped } from "../run-control.ts";
import { keyOf } from "../run-key.ts";
import { ErrorLine, useAction } from "../shell/page.ts";
import type { Arranger } from "../table-view.tsx";
import desk from "../tiles/desk.module.css";
import { StopButton, useControl } from "../tiles/run-control.tsx";
import { type Carried, type Difference, sameFolder, type Want, type WantOf, wantOf } from "./acting.ts";
import styles from "./ai.module.css";
import { appliedWords, Outcome, type Said, useTalk } from "./card-parts.tsx";
import type { Card } from "./model.ts";
import { useAi, useAiWords } from "./state.tsx";

/** An export a card asks for. */
export type Exporting = { readonly card: string; readonly format: "png" | "fits" };

/** What the table keeps of the card a look was opened from. */
export type Carrying = {
	readonly runs: readonly Run[];
	/** The run the table shows. */
	readonly shown: RunRef | null;
	readonly carried: Carried | undefined;
	readonly toResume: (carried: Extract<Carried, { want: WantOf<"resume"> }>) => void;
	readonly toStart: (carried: Carried) => void;
	/** The export a card asks for: the live editor asks before it writes, and the card is dismissed once it did. */
	readonly exporting: Exporting | undefined;
	readonly toExport: (exporting: Exporting | undefined) => void;
	/** From here on the look is one like any other: the card stays as it is. */
	readonly drop: () => void;
};
const Context = createContext<Carrying | undefined>(undefined);
export const CarryProvider = Context.Provider;
export function useCarry(): Carrying {
	const carrying = useContext(Context);
	if (carrying === undefined) throw new Error("tile-compile: a card's look outside the table");
	return carrying;
}

export function ActingCard({ card }: { readonly card: Card }) {
	const a = useAiWords();
	const { calls, action } = useTalk();
	const { arrange } = useControl();
	const [said, setSaid] = useState<Said>();
	/** While a stop is under way the card isn't open, but its question has to stay until it is answered. */
	const [busy, setBusy] = useState(false);
	const want = wantOf(card);
	const open = card.state === "waiting";
	const dismiss = async () => {
		const result = await action.run((ctx) => calls!.dismiss({ card: card.id }, ctx));
		if (result.kind === "done") setSaid(appliedWords(a, result.value));
	};
	return (
		<>
			<dl className={desk.facts}>
				{card.args.map(({ name, value }) => (
					<div className={styles.arg} key={name}>
						<dt>{name}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
			{card.diff !== "" && <pre>{card.diff}</pre>}
			{open && want.kind === "no" && (
				<p className={desk.warning} data-card-no={want.why}>
					{a("cardNo", want.why, visible(want.what))}
				</p>
			)}
			{open && (want.kind === "resume" || want.kind === "start") && want.own !== undefined && (
				<p className={desk.quiet} data-card-own="">
					{a("cardOwn")}
				</p>
			)}
			{(open || busy) && arrange !== undefined && want.kind !== "no" && (
				<Way arrange={arrange} card={card} onBusy={setBusy} onSaid={setSaid} want={want} />
			)}
			{open && calls !== undefined && (
				<div className={desk.actions}>
					<Button
						data-card-dismiss=""
						hierarchy="tertiary"
						onClick={() => void dismiss()}
						pending={action.pending}
					>
						{a("dismiss")}
					</Button>
				</div>
			)}
			<Outcome error={action.error} said={said} />
		</>
	);
}

type WayProps<K extends Want["kind"]> = {
	readonly arrange: Arranger;
	readonly card: Card;
	readonly want: WantOf<K>;
	readonly onSaid: (said: Said | undefined) => void;
	readonly onBusy: (busy: boolean) => void;
};

function Way({ want, ...rest }: WayProps<"resume" | "stop" | "start" | "export">) {
	if (want.kind === "export") return <ExportWay {...rest} want={want} />;
	if (want.kind === "start") return <StartWay {...rest} want={want} />;
	return (
		<OfRun id={want.run}>
			{(run) =>
				want.kind === "resume" ? (
					<ResumeWay {...rest} run={run} want={want} />
				) : (
					<StopWay {...rest} run={run} want={want} />
				)
			}
		</OfRun>
	);
}

/** The one run with this id: the card names no folder, and an id may be that of two. */
function OfRun({ id, children }: { readonly id: string; readonly children: (run: Run) => ReactNode }) {
	const a = useAiWords();
	const found = useCarry().runs.filter((run) => run.id === id);
	if (found.length === 1) return children(found[0]!);
	const why = found.length === 0 ? "noRun" : "twoRuns";
	return (
		<p className={desk.warning} data-card-no={why}>
			{a("cardNo", why, visible(id))}
		</p>
	);
}

function ResumeWay({ arrange, card, want, run }: WayProps<"resume"> & { readonly run: Run }) {
	const a = useAiWords();
	const { shown, toResume } = useCarry();
	const watching = useAction(arrange);
	const isShown = sameRun(shown, run);
	const open = async () => {
		const ref = { id: run.id, dir: run.dir };
		if (!isShown && (await watching.run((ctx) => arrange.watchRun({ run: ref }, ctx))).kind !== "done") return;
		toResume({ card: card.id, title: card.title, run: keyOf(ref), want });
	};
	return (
		<>
			<p className={desk.quiet}>
				{a("cardOpens")} {!isShown && a("cardShows", run.name)}
			</p>
			<div className={desk.actions}>
				<Button data-card-open="" hierarchy="primary" onClick={() => void open()} pending={watching.pending}>
					{a("toResume", want.from)}
				</Button>
			</div>
			<ErrorLine text={watching.error} />
		</>
	);
}

function StopWay({ arrange, card, run, onSaid, onBusy }: WayProps<"stop"> & { readonly run: Run }) {
	const a = useAiWords();
	const note = useCardNote();
	return (
		<>
			<p className={desk.quiet}>{a("cardOpens")}</p>
			<StopButton
				arrange={arrange}
				card={card.id}
				name={run.name}
				onBusy={(busy) => {
					if (busy) onSaid(undefined);
					onBusy(busy);
				}}
				onWent={(went, words) => {
					note({ title: card.title, what: a("stopSent", run.id) }, went);
					const good = went.kind === "requested";
					onSaid({ good, words: good ? a("stopWent") : words });
				}}
				run={run}
			/>
		</>
	);
}

function ExportWay({ card, want }: WayProps<"export">) {
	const a = useAiWords();
	const { toExport } = useCarry();
	return (
		<div className={desk.actions}>
			<Button
				data-card-export=""
				hierarchy="primary"
				onClick={() => toExport({ card: card.id, format: want.format })}
			>
				{a("toExport")}
			</Button>
		</div>
	);
}

function StartWay({ arrange, card, want }: WayProps<"start">) {
	const a = useAiWords();
	const { lights, savedOf } = useDesk();
	const { toStart } = useCarry();
	const taking = useAction(arrange);
	const saved = savedOf("data.color_mode");
	// A config of its own says the mode itself: the check tells where that isn't what the card names.
	const mode =
		want.own !== undefined && want.mode !== "" ? want.mode : saved === undefined ? "" : String(JSON.parse(saved));
	const isFolder = sameFolder(want.folder, lights.input);
	const isName = want.name === "" || want.name.trim() === lights.runName.trim();
	// Neither is a field of the lights that could be filled in without a word: one is the config's, one a person's work.
	const against =
		want.mode !== "" && want.mode !== mode
			? a("cardNo", "mode", want.mode)
			: rowsOf(lights, mode).length > 0
				? a("cardNo", "filters", String(rowsOf(lights, mode).length))
				: "";
	const take = () =>
		taking.run((ctx) =>
			arrange.setLights({ input: want.folder, ...(want.name === "" ? {} : { runName: want.name }) }, ctx),
		);
	const rows = [
		{ of: "folder", is: lights.input, wanted: want.folder, same: isFolder },
		...(want.name === "" ? [] : [{ of: "name", is: lights.runName, wanted: want.name, same: isName }]),
	];
	const fits = isFolder && isName;
	return (
		<>
			<div className={styles.wide}>
				<table className={styles.values} data-card-lights={fits ? "same" : "other"}>
					<thead>
						<tr>
							<th scope="col">{a("lightsOf", "")}</th>
							<th scope="col">{a("atTable")}</th>
							<th scope="col">{a("proposed")}</th>
						</tr>
					</thead>
					<tbody>
						{rows.map(({ of, is, wanted, same }) => (
							<tr key={of}>
								<th scope="row">{a("lightsOf", of)}</th>
								<td>{visible(is) || "–"}</td>
								<td>{same ? wanted : <b>{wanted}</b>}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			{against !== "" && (
				<p className={desk.warning} data-card-no="lights">
					{against}
				</p>
			)}
			<p className={desk.quiet}>{a(fits ? "cardOpens" : "lightsFirst")}</p>
			<div className={desk.actions}>
				{!fits && (
					<Button
						data-card-lights-take=""
						hierarchy="primary"
						onClick={() => void take()}
						pending={taking.pending}
					>
						{a("lightsTake")}
					</Button>
				)}
				<Button
					data-card-open=""
					disabled={!fits || against !== ""}
					hierarchy={fits ? "primary" : "secondary"}
					onClick={() => toStart({ card: card.id, title: card.title, run: "", want })}
				>
					{a("toStart")}
				</Button>
			</div>
			<ErrorLine text={taking.error} />
		</>
	);
}

/** What a look would send otherwise than its card proposes, both values, and that the card stays open then. */
export function Differences({ list }: { readonly list: readonly Difference[] }) {
	const a = useAiWords();
	if (list.length === 0) return null;
	return (
		<div className={desk.warning} data-differs="">
			<p>{a("differs")}</p>
			<ul className={desk.plain}>
				{list.map((one) => (
					<li data-differs-of={one.of} key={one.of}>
						{differs(a, one)}
					</li>
				))}
			</ul>
		</div>
	);
}
const differs = (a: ReturnType<typeof useAiWords>, { of, card, sent }: Difference): string =>
	a("differsBy", of, visible(card), visible(sent));

/** Above a look that was filled in from a card: from which, what is another than there, and the way to leave it out. */
export function CarriedNote({
	carried,
	differences = [],
}: {
	readonly carried: Carried | undefined;
	readonly differences?: readonly Difference[];
}) {
	const a = useAiWords();
	const { drop } = useCarry();
	if (carried === undefined) return null;
	return (
		<div className={styles.carried} data-carried={carried.card}>
			<div>
				<p>
					{a("carriedFrom", carried.title)} {differences.length === 0 && a("carriedEnds")}
				</p>
				<Differences list={differences} />
			</div>
			<Button data-carried-drop="" density="compact" hierarchy="tertiary" onClick={drop}>
				{a("carriedDrop")}
			</Button>
		</div>
	);
}

type Went = Pick<Started | Stopped, "kind" | "card" | "run">;
type Told = { readonly title: string; readonly what: string; readonly differences?: readonly Difference[] };

/**
 * Puts what was sent into the field of the question, for a person to send along or to take out: the backend tells the AI
 * only that the card was dismissed, or nothing where it stays open. False when nothing was sent.
 */
export function useCardNote() {
	const a = useAiWords();
	const { edit } = useAi();
	return ({ title, what, differences = [] }: Told, went: Went): boolean => {
		if (went.card === undefined || went.kind === "card") return false;
		const unclear = went.kind === "unclear";
		const by = differences.map((one) => differs(a, one)).join("; ");
		const words =
			went.card === "differs" ? a("sentOther", title, what, by, unclear) : a("sentNote", title, what, unclear);
		edit((now) => ({ ...now, text: [now.text.trimEnd(), words].filter(Boolean).join("\n\n") }));
		return true;
	};
}
