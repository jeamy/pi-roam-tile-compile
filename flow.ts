// What flows between the tiles. The wires are fixed, and what goes over one is only shown: a wire starts nothing and
// saves nothing.
import type { Told } from "./feed.ts";
import type { Link } from "./grid/wires.tsx";
import { clock, dayTime, type Words } from "./words.ts";

export function linksOf(t: Words, told: Pick<Told, "measures" | "monitor" | "comparison" | "connection">): Link[] {
	const { measures, monitor, comparison, connection } = told;
	const away = connection.state !== "online";
	const compared = comparison.runs.map(({ run }) => `${run.name} (${dayTime(run.modified)})`);
	return [
		{
			id: "measures",
			from: "monitor",
			to: "statistics",
			title: t("wireTo", t("monitor"), t("statistics")),
			label: t("wireMeasures"),
			last:
				measures === null
					? t("wireMeasuresNone")
					: t("wireMeasuresLast", monitor?.run.name ?? measures.run.id, clock(measures.readAt)),
			why: t("wireMeasuresWhy"),
			stamp: measures?.readAt ?? "",
			idle: away || measures === null,
		},
		{
			id: "selection",
			from: "runs",
			to: "statistics",
			title: t("wireTo", t("runs"), t("statistics")),
			label: t("wireSelection"),
			last: compared.length === 0 ? t("wireSelectionNone") : `${compared.join(", ")}.`,
			why: t("wireSelectionWhy"),
			stamp: compared.join(),
			idle: away || compared.length === 0,
		},
	];
}
