// The tools on the table: how the last ones went.
import { Button } from "@earendil-works/elanor-react";
import type { Monitor } from "../contract.ts";
import type { OwnLink } from "../flow.ts";
import shared from "../tiles/resume.module.css";
import type { Words } from "../words.ts";
import type { Tools } from "./model.ts";
import { useTools } from "./state.tsx";
import styles from "./tools.module.css";
import { type ToolWords, useToolWords } from "./words.ts";

const latest = ({ jobs }: Tools) => [...jobs].sort((a, b) => b.at.localeCompare(a.at));

/** In the tile's head: what goes on now. */
export function toolsState(t: Words, w: ToolWords, tools: Tools): string {
	const going = latest(tools).find(({ state }) => state === "running" || state === "sending");
	if (going === undefined) return "";
	const part = tools.progress[going.kind]?.part ?? null;
	return [w("kind", going.kind), part === null ? "" : t("percent", part)].filter(Boolean).join(", ");
}

/** The last one in a line. */
export function toolsGlance(w: ToolWords, tools: Tools): string {
	const [last] = latest(tools);
	return last === undefined ? w("nothingYet") : `${w("kind", last.kind)}: ${w("jobState", last.state)}`;
}

/** The wire that brings the shown run's picture. */
export function toolLinks(w: ToolWords, monitor: Monitor | null, online: boolean): OwnLink[] {
	const picture = monitor?.picture ?? null;
	return [
		{
			...{ id: "toolPicture", from: "monitor", to: "tools", carries: "run" },
			label: w("wire"),
			last: monitor === null || picture === null ? w("wireNone") : `${monitor.run.name}: ${picture.file}`,
			why: w("wireWhy"),
			stamp: picture?.key ?? "",
			idle: !online || picture === null,
		},
	];
}

export function ToolsTile({ onOpen }: { readonly onOpen: () => void }) {
	const w = useToolWords();
	const { tools } = useTools();
	const jobs = latest(tools).slice(0, 5);
	return (
		<div className={styles.tile}>
			{jobs.length === 0 ? (
				<p className={shared.note}>{w("nothingYet")}</p>
			) : (
				<ul className={shared.list}>
					{jobs.map(({ kind, state, target }) => (
						<li data-tile-job={kind} key={kind}>
							{w("kind", kind)}: {w("jobState", state)}
							<small>{target}</small>
						</li>
					))}
				</ul>
			)}
			<Button data-open-tools="" hierarchy="secondary" onClick={onOpen}>
				{w("open")}
			</Button>
		</div>
	);
}
