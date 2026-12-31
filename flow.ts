// What flows between the tiles. The wires are fixed, and what goes over one is only shown: a wire starts nothing and
// saves nothing.
import type { Desk } from "./desk.tsx";
import type { Told } from "./feed.ts";
import type { Link } from "./grid/wires.tsx";
import { calibrationWords } from "./tiles/calibration.tsx";
import type { ProtocolWords } from "./tiles/ending.tsx";
import { headersWords, rangeWords } from "./tiles/lights.tsx";
import { countsLine } from "./tiles/protocol.tsx";
import { clock, dayTime, type Words } from "./words.ts";

type Known = Pick<Told, "measures" | "monitor" | "comparison" | "connection" | "protocol">;
/** A wire without its title. */
export type OwnLink = Omit<Link, "title">;

/** `more`: the wires of tiles that word their own. */
export function linksOf(t: Words, p: ProtocolWords, told: Known, desk: Desk, more: readonly OwnLink[] = []): Link[] {
	const { measures, monitor, comparison, connection, protocol } = told;
	const { found, draft, deviations } = desk;
	const away = connection.state !== "online";
	const compared = comparison.runs.map(({ run }) => `${run.name} (${dayTime(run.modified)})`);
	const lights =
		found === null
			? []
			: [
					t("framesCount", t("number", found.frames, 0)),
					rangeWords(t, found.exposure, (n) => t("seconds", n)),
					found.gain === null ? null : `${t("gain")} ${rangeWords(t, found.gain, (n) => n)}`,
					found.bayer,
					found.width === null || found.height === null ? null : `${found.width} × ${found.height}`,
				].filter((fact) => fact !== null);
	const facts = found === null ? t("noScan") : `${lights.join(", ")} (${headersWords(t, found)}).`;
	const calibrated = Object.keys(draft.edits).filter((path) => path.startsWith("calibration."));
	const between = (from: Link["from"], to: Link["to"]) => ({ from, to, title: t("wireTo", t(from), t(to)) });
	return [
		{
			id: "headers",
			...between("lights", "calibration"),
			carries: "frames",
			label: t("wireHeaders"),
			last: facts,
			why: t("wireHeadersWhy"),
			stamp: found?.at ?? "",
			idle: found === null,
		},
		{
			id: "traits",
			...between("lights", "parameters"),
			carries: "frames",
			label: t("wireTraits"),
			last: facts,
			why: t("wireTraitsWhy"),
			stamp: found?.at ?? "",
			idle: found === null,
		},
		{
			id: "calibration",
			...between("calibration", "parameters"),
			carries: "config",
			label: t("wireCalibration"),
			last: `${calibrationWords(t, desk)}; ${t("changesCount", calibrated.length)}.`,
			why: t("wireCalibrationWhy"),
			stamp: JSON.stringify(calibrated.map((path) => [path, draft.edits[path]?.json])),
			idle: desk.params.length === 0,
		},
		{
			id: "config",
			...between("parameters", "monitor"),
			carries: "config",
			label: t("wireConfig"),
			last:
				deviations === undefined
					? t("nothingYet")
					: deviations.length === 0
						? t("deviatesNone")
						: `${t("deviates", deviations.length)} ${t("deviatesWhen")}`,
			why: t("wireConfigWhy"),
			stamp: String(draft.rev),
			// Dashed while the run isn't of this config.
			idle: deviations === undefined || deviations.length > 0,
		},
		{
			id: "events",
			...between("monitor", "protocol"),
			carries: "run",
			label: t("wireEvents"),
			last: protocol === null ? t("wireEventsNone") : `${protocol.run.id}: ${countsLine(p, protocol)}.`,
			why: t("wireEventsWhy"),
			stamp:
				protocol === null ? "" : JSON.stringify([protocol.run.id, protocol.steps.at(-1), countsLine(p, protocol)]),
			idle: away || protocol === null,
		},
		{
			id: "measures",
			...between("monitor", "statistics"),
			carries: "run",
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
			...between("runs", "statistics"),
			carries: "run",
			label: t("wireSelection"),
			last: compared.length === 0 ? t("wireSelectionNone") : `${compared.join(", ")}.`,
			why: t("wireSelectionWhy"),
			stamp: compared.join(),
			idle: away || compared.length === 0,
		},
		...more.map((link) => ({ ...link, ...between(link.from, link.to) })),
	];
}
