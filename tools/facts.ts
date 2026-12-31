// What the plugin knows of the tools without the backend: how large the downloads are. The backend tells a size only once
// it downloads. Read from the servers it downloads from (SourceForge) on 2026-12-30.
import type { CatalogId, OrderKind } from "./model.ts";

const SOURCEFORGE = "https://sourceforge.net/projects/astap-program/files";
/** ASTAP's command-line program for Linux, zipped, and what the backend calls the archive. */
export const PROGRAM = {
	bytes: 350_383,
	archive: "astap_cli.zip",
	source: `${SOURCEFORGE}/linux_installer/astap_command-line_version_Linux_amd64.zip`,
};
export const catalogSource = (file: string): string => `${SOURCEFORGE}/star_databases/${file}`;
export const SIRIL_SOURCE = "https://zenodo.org/records/14738271";
export const SIRIL_ARCHIVES = "siril_cat1_healpix8_xpsamp_*.dat.bz2";
/** ASTAP's star catalogs as they are downloaded for Linux, by how many stars per square degree they hold (in hundreds). */
export const CATALOGS: Readonly<Record<CatalogId, { readonly bytes: number; readonly file: string }>> = {
	d05: { bytes: 102_151_943, file: "d05_star_database.zip" },
	d20: { bytes: 399_561_156, file: "d20_star_database.zip" },
	d50: { bytes: 901_308_858, file: "d50_star_database.zip" },
	d80: { bytes: 1_213_392_756, file: "d80_star_database.deb" },
};

/** Siril's star catalog in its 48 parts as they are downloaded from Zenodo (record 14738271), in millions of bytes. */
export const SIRIL_MB: readonly number[] = [
	...[75, 294, 255, 295, 98, 55, 159, 97, 60, 102, 49, 82, 407, 404, 455, 303],
	...[32, 55, 56, 88, 243, 356, 108, 345, 90, 60, 43, 27, 626, 466, 145, 345],
	...[109, 97, 57, 54, 429, 403, 409, 320, 606, 621, 336, 120, 150, 79, 336, 151],
];

/** The type of the backend's job for each kind, `""` for what it answers at once. */
export const TYPES: Readonly<Record<OrderKind, string>> = {
	...{ install: "astrometry_install_cli", catalog: "astrometry_catalog_download", solve: "astrometry_solve" },
	...{ siril: "pcc_siril_download", pcc: "pcc_run", scan: "preprocessing_scan", stack: "preprocessing_run" },
	...{ saveSolved: "", savePcc: "" },
};

/** Kinds that write files beside or as what is named. Two that begin alike would write the same ones. */
export const WRITES_FILES: ReadonlySet<OrderKind> = new Set(["solve", "saveSolved", "pcc", "savePcc"]);

/** Kinds that download: they can go on where they broke off, and are cancelled only while they download. */
export const DOWNLOADS: ReadonlySet<OrderKind> = new Set(["install", "catalog", "siril"]);
