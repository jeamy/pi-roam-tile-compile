// Colour calibration with stars (PCC): Siril's catalog, the calibration itself, and saving what came of it.
import { listOf } from "../backend/parse.ts";
import { blockedBy, type Drafting, downloading, NOTHING, note, obstacle } from "./draft.ts";
import { SIRIL_ARCHIVES, SIRIL_MB, SIRIL_SOURCE, TYPES } from "./facts.ts";
import { type OrderKind, resultJob } from "./model.ts";
import { calibratedFiles, isPicture, isPlain, savedFiles } from "./paths.ts";
import { pccBody } from "./values.ts";

const siril: Drafting = async ({ siril }, order) => {
	const { folder, missing } = await siril();
	if (missing.length === 0) return blockedBy(obstacle("complete"));
	const { path, flags } = downloading("/api/tools/pcc/siril/download-missing", order);
	return {
		...NOTHING,
		folder,
		bytes: missing.reduce((sum, part) => sum + (SIRIL_MB[part] ?? 0), 0) * 1e6,
		...{ source: SIRIL_SOURCE, archives: [SIRIL_ARCHIVES] },
		notes: [note("noChecksum"), note("unpackedTwice")],
		// Exactly the parts that were missing as it was shown.
		...{ path, body: { catalog_dir: folder, chunk_ids: missing, ...flags } },
		mark: { type: TYPES.siril, key: "catalog_dir", value: folder },
		target: folder,
	};
};

const pcc: Drafting = async ({ form, pccValues, siril }) => {
	const { pccImage, wcs, output } = form;
	if (pccImage === "") return blockedBy(obstacle("noImage"));
	if (wcs === "") return blockedBy(obstacle("noWcs"));
	for (const path of [pccImage, wcs, output]) if (!isPlain(path)) return blockedBy(obstacle("notPlain", path));
	if (!isPicture(output)) return blockedBy(obstacle("noPictureName", output));
	const values = await pccValues();
	if (values["pcc.source"] === undefined) return blockedBy(obstacle("configUnread"));
	const body = pccBody(values);
	const local = body.source === "siril" || body.source === "auto";
	const missing = local ? (await siril()).missing.length : 0;
	return {
		...NOTHING,
		reads: [pccImage, wcs],
		writes: calibratedFiles(output),
		computes: true,
		notes: missing === 0 ? [] : [note(body.source === "siril" ? "sirilMissing" : "sirilElseOnline")],
		path: "/api/tools/pcc/run",
		body: { ...body, input_rgb: pccImage, output_rgb: output, wcs_file: wcs },
		mark: {
			...{ type: TYPES.pcc, key: "output_rgb", value: output },
			also: [
				{ key: "input_rgb", value: pccImage },
				{ key: "wcs_file", value: wcs },
			],
		},
		target: output,
	};
};

const savePcc: Drafting = ({ jobs, address }, { target, of }) => {
	const job = resultJob(jobs, "pcc", address);
	const result = job?.calibrated ?? null;
	if (result !== null && job?.at !== of) return blockedBy(obstacle("otherResult", result.output));
	if (result === null || result.output === "") return blockedBy(obstacle("nothingCalibrated"));
	if (!isPlain(target)) return blockedBy(obstacle("notPlain", target));
	if (!isPicture(target)) return blockedBy(obstacle("noPictureName", target));
	const { output, channels, wcs } = result;
	const made = calibratedFiles(target).slice(1, 1 + channels.length);
	const [, solution = ""] = savedFiles(target);
	return {
		...NOTHING,
		reads: [output, ...channels, wcs],
		writes: [target, ...made, solution],
		path: "/api/tools/pcc/save-corrected",
		body: { source_output_rgb: output, source_output_channels: channels, output_rgb: target, wcs_file: wcs },
		target,
		// It says yes also when a channel or the solution could not be copied.
		lacks: ({ output_channels, wcs_path }) => [
			...made.filter((path) => !listOf(output_channels).includes(path)),
			...(typeof wcs_path === "string" ? [] : [solution]),
		],
	};
};

export const PCC = { siril, pcc, savePcc } satisfies Partial<Record<OrderKind, Drafting>>;
