// The made-up backend's tools: a disk of invented files, jobs that go on until a case ends them, and answers that are lost.
// Every order sent writes to that disk what the real one would.
import type { FakeJob } from "./fake-backend.ts";

/** `lost`: the connection drops; `threw`: the call broke off, which its server answers with a 500 that is no JSON. */
export type ToolAnswer = { readonly value: unknown; readonly code?: number } | "lost" | "threw";

/** A refusal as `/api/tools`, `/api/jobs` and `/api/fs` word it (`route_utils.cpp`): flat, unlike `/api/runs`. */
const no = (status: number, code: string, message: string, details: object = {}): ToolAnswer => ({
	value: { error: true, code, message, details },
	code: status,
});
const CODES: Readonly<Record<number, string>> = { 400: "BAD_REQUEST", 403: "PATH_NOT_ALLOWED", 404: "NOT_FOUND" };

export class FakeTools {
	/** Every file there is. */
	readonly disk = new Set<string>();
	/** Links on it, by their own path: to a folder or a file there. */
	readonly links = new Map<string, string>();
	/** Folders the backend may not go to. */
	denied: string[] = [];
	astap = { program: "", dataDir: "/made-up/astap", catalogs: [] as string[] };
	/**
	 * What is made of an order: `lose` drops the connection and does nothing, `vanish` does it and drops the connection,
	 * `refuse` says no.
	 */
	onOrder: "do" | "lose" | "vanish" | "refuse" = "do";
	/** The folders looked through for ASTAP: whatever is called so in them was run. */
	readonly searched: string[] = [];
	/** What a saved picture lacks although the answer says yes: ends of names, such as `_G.fit`. */
	notCopied: string[] = [];
	/** The status of a refusal; at 500 the call throws, but for the one that says `IO_ERROR` itself. */
	refusal = 400;
	/** How the solution of a picture reads. */
	solution: object = {
		...{ ra_deg: 83.822, dec_deg: -5.391, pixel_scale_arcsec: 2.4, rotation_deg: 12.5 },
		...{ fov_width_deg: 2.6, fov_height_deg: 1.7, image_width: 3900, image_height: 2550 },
	};
	/** The parts of Siril's catalog that aren't there. */
	sirilMissing: number[] = [];
	/**
	 * From before tile_compile fd423e7d, 6e553d17 and 63a3d1e7: a calibration's result stands behind words the backend
	 * can't read it from, a catalog's archive counts as the catalog, and a raw stack takes a path for its picture's name.
	 */
	isOlder = false;
	/** What the check of a raw stack says; null for a backend without it. */
	issues: { key: string; message: string; blocking: boolean }[] | null = null;
	/** What a colour calibration tells. */
	calibration: object = {
		...{ ok: true, source: "siril", stars_catalog: 812, stars_matched: 120, stars_used: 97, residual_rms: 0.0412 },
		...{ condition_number: 1.38 },
		matrix: [
			[1.12, 0, 0],
			[0, 1, 0],
			[0, 0, 0.87],
		],
	};
	readonly #jobs: Map<string, FakeJob>;
	constructor(jobs: Map<string, FakeJob>) {
		this.#jobs = jobs;
	}

	/** The folder as a listing, undefined when nothing is in it or below. */
	list(asked: string): ToolAnswer {
		const path = this.real(asked);
		if (this.denied.some((folder) => path.startsWith(folder))) {
			return no(403, "PATH_NOT_ALLOWED", `Path not allowed: ${path}`, { path });
		}
		const below = [...this.files(), ...this.links.keys()].filter((file) => file.startsWith(`${path}/`));
		if (this.files().includes(path)) return no(400, "NOT_A_DIRECTORY", "path is not a directory", { path });
		if (below.length === 0) return no(400, "PATH_NOT_FOUND", `Path not found: ${path}`, { path });
		const names = new Map(
			below.map((file) => {
				const [name = "", ...rest] = file.slice(path.length + 1).split("/");
				const target = this.links.get(`${path}/${name}`);
				const isFolder = rest.length > 0 || (target !== undefined && !this.disk.has(target));
				return [name, isFolder ? "dir" : "file"];
			}),
		);
		const items = [...names].map(([name, type]) => ({ name, type, path: this.real(`${path}/${name}`) }));
		return { value: { path, parent: path.replace(/\/[^/]*$/, ""), parent_allowed: true, items } };
	}

	/** Where `path` is with its links followed. */
	real(path: string): string {
		for (const [link, target] of this.links) {
			if (path === link || path.startsWith(`${link}/`)) return this.real(target + path.slice(link.length));
		}
		return path;
	}
	/** The files there, those of the catalogs too. */
	files(): string[] {
		const { dataDir, catalogs } = this.astap;
		return [...this.disk, ...catalogs.map((id) => `${dataDir}/${id}_0101.1476`)];
	}

	siril(folder: string | null): ToolAnswer {
		const catalog_dir = folder ?? "/made-up/siril";
		const missing = this.sirilMissing;
		return { value: { catalog_dir, missing, total: 48, installed: 48 - missing.length } };
	}

	/** What a raw stack starts from. Named besides, but without a value: the background's, and one nobody reads. */
	stackBase = {
		config: {
			...{ mode: "linear_prestack", lights_dir: "", bias_dir: "", darks_dir: "", flats_dir: "", darkflats_dir: "" },
			calibration: { use_bias: false, use_dark: false, use_flat: false, bias_use_master: false, bias_master: "" },
			rejection: { method: "sigma", low: 3, max_iters: 3 },
			postprocess: { astrometry: true, pcc: true },
			hypermetric_stretch: { target_bg: 0.15, output_rgb: "stacked_rgb_hms.fits" },
			report: { detailed: true },
		},
		groups: [
			{ id: "input", label: "Input", paths: ["lights_dir", "bias_dir", "darks_dir", "flats_dir", "darkflats_dir"] },
			{
				id: "calibration",
				paths: [
					...["calibration.use_bias", "calibration.use_dark", "calibration.use_flat", "bias_dir"],
					...["calibration.bias_use_master", "calibration.bias_master"],
				],
			},
			{ id: "stacking", paths: ["rejection.method", "rejection.low", "rejection.max_iters", "made.up"] },
			{ id: "postprocess", paths: ["postprocess.astrometry", "postprocess.pcc"] },
			{ id: "bge_tile", paths: ["bge.method", "bge.sample_quantile"] },
			{ id: "hypermetric_stretch", paths: ["hypermetric_stretch.target_bg", "hypermetric_stretch.output_rgb"] },
			{ id: "report", paths: ["report.detailed"] },
		],
	};
	/** The raw stack's phases as its log has them. */
	phases = [
		{ phase: "INPUT_SCAN", status: "ok", pct: 1 },
		{ phase: "STACKING", status: "running", pct: 0.5 },
		{ phase: "PCC", status: "pending", pct: 0 },
		{ phase: "REPORT", status: "pending", pct: 0 },
	];

	/** Every job of the type. */
	of(type: string): FakeJob[] {
		return [...this.#jobs.values()].filter((job) => job.type === type);
	}
	#begin(type: string, data: object): ToolAnswer {
		const id = `job_${this.#jobs.size + 1}`;
		this.#jobs.set(id, { type, state: "running", created_at: new Date().toISOString(), data });
		return { value: { job_id: id, state: "running" }, code: 202 };
	}
	/**
	 * Ends the one of the type that goes on; what it writes is on the disk then. Its data are what the real one leaves:
	 * a solving forgets what it was begun with, and a calibration's log stands beside its result.
	 */
	end(type: string, state: "ok" | "error" | "cancelled", data: object = {}, files: readonly string[] = []): void {
		const job = this.of(type).findLast((one) => one.state === "running");
		if (job === undefined) throw new Error(`no ${type} goes on`);
		const { solve_file: _forgotten, ...begun } = job.data as Record<string, unknown>;
		job.data = { ...(type === "astrometry_solve" ? begun : job.data), ...data };
		if (type === "pcc_run" && "result" in data) job.data = saidBy(job.data as Record<string, unknown>, this.isOlder);
		job.state = state;
		job.ended_at = new Date().toISOString();
		for (const file of files) this.disk.add(file);
	}
	tell(type: string, data: object): void {
		const job = this.of(type).at(-1)!;
		job.data = { ...job.data, ...data };
	}

	post(path: string, body: Record<string, unknown>): ToolAnswer | undefined {
		if (path === "/api/tools/astrometry/detect") {
			const { program, dataDir } = this.astap;
			const folder = String(body.astap_data_dir || dataDir);
			this.searched.push(folder);
			// As long as its archive is there it isn't unpacked; an older one takes anything that begins so for the catalog.
			const has = (id: string) =>
				this.files().some((file) => file.startsWith(`${folder}/${id}_`)) &&
				(this.isOlder || !this.files().some((file) => file.startsWith(`${folder}/${id}_star_database.`)));
			return {
				value: {
					...{ installed: program !== "", binary: program, data_dir: folder },
					catalogs: Object.fromEntries(["d05", "d20", "d50", "d80"].map((id) => [id, has(id)])),
				},
			};
		}
		if (path === "/api/tools/pcc/check-online") {
			const sources = [
				{ name: "Invented A", ok: true, latency_ms: 120, error: "" },
				{ name: "Invented B", ok: false, latency_ms: 8000, error: "an invented timeout" },
			];
			return { value: { ok: true, sources } };
		}
		if (path === "/api/tools/preprocessing/check" && this.issues !== null) {
			return { value: { ok: !this.issues.some(({ blocking }) => blocking), path_issues: this.issues } };
		}
		const cancelled =
			path === "/api/tools/preprocessing/cancel"
				? String(body.job_id)
				: /^\/api\/jobs\/(.+)\/cancel$/.exec(path)?.[1];
		// A run's job is the backend's own to end.
		const job = this.#jobs.get(cancelled ?? "");
		if (job !== undefined && !["run", "resume", "run_queue", "run_stats"].includes(job.type)) {
			if (job.state === "running") Object.assign(job, { state: "cancelled", ended_at: new Date().toISOString() });
			return { value: { ok: true } };
		}
		const order = ORDERS.find(([end]) => path === end || path === `${end}/retry`)?.[1];
		if (order === undefined) return undefined;
		if (this.onOrder === "refuse") return this.#refuse(path);
		if (this.onOrder === "lose") return "lost";
		const answer = order(this, body);
		return this.onOrder === "vanish" ? "lost" : answer;
	}
	#refuse(path: string): ToolAnswer {
		const [status, words] = [this.refusal, "an invented no"];
		if (status >= 500) return path.endsWith("/save-corrected") ? no(status, "IO_ERROR", words) : "threw";
		// This one says a 400 and a 404 with the words alone.
		if (path.endsWith("/save-solved") && status !== 403) return { value: { error: words }, code: status };
		return no(status, CODES[status] ?? "BAD_REQUEST", words);
	}
	begin(type: string, data: object): ToolAnswer {
		return this.#begin(type, data);
	}
}

/** A calibration's data once it is over. An older backend finds no JSON in an output that begins with words. */
function saidBy({ result, ...data }: Record<string, unknown>, isOlder: boolean): object {
	const { payload, output_rgb } = data as { payload: Record<string, unknown>; output_rgb: string };
	const told = { input_rgb: payload.input_rgb, output_rgb, wcs_file: payload.wcs_file, ...(result as object) };
	const said = "[PCC] Measuring 812 made-up stars\n[PCC] Matrix:\n  [1.12, 0, 0]\n";
	const text = `${JSON.stringify(told, null, 2)}\n`;
	return isOlder
		? { ...data, stdout: `${said}${text}`, stdout_truncated: false, stderr: "" }
		: { ...data, result: told, stdout: text, stdout_truncated: false, stderr: said };
}

type Act = (tools: FakeTools, body: Record<string, unknown>) => ToolAnswer;
const ORDERS: readonly (readonly [path: string, act: Act])[] = [
	[
		"/api/tools/astrometry/install-cli",
		(tools, body) =>
			tools.begin("astrometry_install_cli", { data_dir: body.astap_data_dir, stage: "download", progress: 0 }),
	],
	[
		"/api/tools/astrometry/catalog/download",
		(tools, body) =>
			tools.begin("astrometry_catalog_download", {
				...{ catalog_id: body.catalog_id, data_dir: body.astap_data_dir, stage: "download", progress: 0 },
			}),
	],
	[
		"/api/tools/astrometry/solve",
		(tools, body) => {
			const wcs_path = String(body.solve_file).replace(/\.(fits?|fts)(\.fz)?$/i, ".wcs");
			const command = ["astap_cli", "-f", body.solve_file, "-r", String(body.search_radius_deg)];
			return tools.begin("astrometry_solve", { solve_file: body.solve_file, wcs_path, command });
		},
	],
	[
		"/api/tools/astrometry/save-solved",
		(tools, { output_path, wcs_path }) => {
			const target = String(output_path);
			tools.disk.add(target);
			tools.disk.add(target.replace(/\.[^.]*$/, ".wcs"));
			return { value: { output_path, wcs_path: tools.notCopied.includes(".wcs") ? null : wcs_path } };
		},
	],
	[
		"/api/tools/pcc/siril/download-missing",
		(tools, body) =>
			tools.begin("pcc_siril_download", { catalog_dir: body.catalog_dir, total_chunks: 0, progress: 0 }),
	],
	[
		"/api/tools/preprocessing/scan",
		(tools, body) => tools.begin("preprocessing_scan", { input_path: body.lights_dir }),
	],
	[
		"/api/tools/preprocessing/run",
		(tools, { run_id, runs_dir, config }) => {
			// Cast: the config as the order has it.
			const { output_rgb = "" } =
				(config as { hypermetric_stretch?: { output_rgb?: string } }).hypermetric_stretch ?? {};
			if (!tools.isOlder && /^\.\.?$|[\\/:]/.test(output_rgb))
				return no(400, "BAD_REQUEST", "invented: output_rgb must be a file name without a folder");
			const run_dir = `${runs_dir}/${run_id}`;
			tools.disk.add(`${run_dir}/artifacts/preprocess/events.jsonl`);
			return tools.begin("preprocessing_run", { run_id, run_dir, effective_config: config });
		},
	],
	[
		"/api/tools/pcc/run",
		(tools, body) => {
			const { input_rgb, output_rgb, wcs_file } = body;
			return tools.begin("pcc_run", { input_rgb, output_rgb, wcs_file, payload: body });
		},
	],
	[
		"/api/tools/pcc/save-corrected",
		(tools, body) => {
			const target = String(body.output_rgb);
			const made = [".fits", "_R.fit", "_G.fit", "_B.fit", ".wcs"]
				.filter((end) => !tools.notCopied.includes(end))
				.map((end) => target.replace(/\.[^.]*$/, end));
			for (const file of made) tools.disk.add(file);
			const output_channels = made.filter((file) => file.endsWith(".fit"));
			const wcs_path = made.find((file) => file.endsWith(".wcs")) ?? null;
			return { value: { output_rgb: target, output_channels, wcs_path } };
		},
	],
];

/** What changes something on the machine: everything sent but questions. */
export const isOrder = (path: string): boolean =>
	/^\/api\/(tools|jobs)\//.test(path) && !/\/(detect|check-online|check)$/.test(path);
