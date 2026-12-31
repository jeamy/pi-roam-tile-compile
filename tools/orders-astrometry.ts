// ASTAP's program and catalogs, solving a picture, and saving it with its solution.
import { lookInto } from "./calls.ts";
import { blockedBy, type Drafting, downloading, type Ground, NOTHING, note, obstacle } from "./draft.ts";
import { CATALOGS, catalogSource, PROGRAM, TYPES } from "./facts.ts";
import { type OrderKind, resultJob } from "./model.ts";
import { isAnyPicture, isPicture, isPlain, joined, savedFiles, solvedFiles, wcsOf } from "./paths.ts";

/** What is in ASTAP's folder, looked at without running anything in it. */
async function inFolder({ address, signal, astapFolder }: Ground) {
	const dataDir = await astapFolder();
	const folder = await lookInto(address, dataDir, signal);
	return { dataDir, names: folder.kind === "listed" ? [...folder.entries.keys()] : [] };
}

const install: Drafting = async (ground, order) => {
	const { dataDir, names } = await inFolder(ground);
	const { path, flags } = downloading("/api/tools/astrometry/install-cli", order);
	const goesOn = names.includes(PROGRAM.archive) && !order.restart;
	return {
		...NOTHING,
		writes: [joined(dataDir, "astap_cli")],
		folder: dataDir,
		bytes: PROGRAM.bytes,
		...{ source: PROGRAM.source, archives: [PROGRAM.archive] },
		notes: [
			...[note("noChecksum"), note("notRun")],
			...(goesOn ? [note("archiveThere", PROGRAM.archive)] : []),
			...(ground.form.program === "" ? [] : [note("otherProgram")]),
		],
		...{ path, body: { astap_data_dir: dataDir, ...flags } },
		mark: { type: TYPES.install, key: "data_dir", value: dataDir },
		target: dataDir,
	};
};

const catalog: Drafting = async (ground, order) => {
	const { dataDir, names } = await inFolder(ground);
	const id = order.catalog;
	const { file, bytes } = CATALOGS[id];
	// Before tile_compile 6e553d17 the backend takes the archive itself for the catalog, and does nothing unless told to
	// begin anew. What lies
	// beside it may be a part: the archive goes once all is unpacked.
	const isLeft = names.includes(file);
	if (isLeft && !order.restart) return blockedBy(obstacle("leftover", file));
	if (!isLeft && names.some((name) => name.startsWith(`${id}_`))) {
		return blockedBy(obstacle("installed", id.toUpperCase()));
	}
	const { path, flags } = downloading("/api/tools/astrometry/catalog/download", order);
	return {
		...NOTHING,
		folder: dataDir,
		bytes,
		...{ source: catalogSource(file), archives: [file] },
		notes: [note("noChecksum")],
		...{ path, body: { astap_data_dir: dataDir, catalog_id: id, ...flags } },
		mark: { type: TYPES.catalog, key: "catalog_id", value: id },
		target: id.toUpperCase(),
	};
};

const solve: Drafting = async ({ detect, form }) => {
	const { image, program, radius } = form;
	if (image === "") return blockedBy(obstacle("noImage"));
	if (!isPlain(image)) return blockedBy(obstacle("notPlain", image));
	if (!isAnyPicture(image)) return blockedBy(obstacle("noPictureName", image));
	const found = await detect();
	if (found.program === "") return blockedBy(obstacle("noProgram", found.dataDir));
	return {
		...NOTHING,
		reads: [image],
		writes: solvedFiles(image),
		computes: true,
		...{ program: found.program, programFolder: found.dataDir },
		notes: found.catalogs.length === 0 ? [note("noCatalog")] : [],
		path: "/api/tools/astrometry/solve",
		body: { solve_file: image, astap_cli: program, astap_data_dir: found.dataDir, search_radius_deg: radius },
		// Not by the picture: the backend forgets that one as the job ends.
		mark: {
			...{ type: TYPES.solve, key: "wcs_path", value: wcsOf(image) },
			also: [{ key: "command", value: image }],
		},
		target: image,
	};
};

const saveSolved: Drafting = ({ jobs, address }, { target, of }) => {
	const job = resultJob(jobs, "solve", address);
	const solved = job?.solved ?? null;
	if (solved === null) return blockedBy(obstacle("nothingSolved"));
	if (job?.at !== of) return blockedBy(obstacle("otherResult", solved.image));
	if (!isPlain(target)) return blockedBy(obstacle("notPlain", target));
	if (!isPicture(target)) return blockedBy(obstacle("noPictureName", target));
	const { image, wcs } = solved;
	const writes = savedFiles(target);
	return {
		...NOTHING,
		reads: [image, wcs],
		writes,
		notes: [note("copyOnly")],
		path: "/api/tools/astrometry/save-solved",
		body: { input_path: image, output_path: target, wcs_path: wcs },
		target,
		// It copies the picture before it looks whether it may read the solution: a 403 may come after that.
		undone: [400, 404],
		lacks: ({ wcs_path }) => (typeof wcs_path === "string" ? [] : writes.slice(1)),
	};
};

export const ASTROMETRY = { install, catalog, solve, saveSolved } satisfies Partial<Record<OrderKind, Drafting>>;
