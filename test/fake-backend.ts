// A made-up tile_compile backend: the calls the plugin reads and the run's WebSocket, over runs invented here. It can go
// away and come back on its port, and it writes down every request.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { queueIds } from "../config/run-names.ts";
import { FakeAi } from "./fake-ai.ts";
import { CONFIG, DEFAULTS, HELP, PRESET, SCHEMA, sha } from "./fake-config.ts";
import { FakeEditor } from "./fake-editor.ts";
import { framesFiles, type Night } from "./fake-frames.ts";
import { BACKGROUND_MEASURES, backgroundPicture, STRETCH_MEASURES, stretchedPicture } from "./fake-preview.ts";
import { FakeTools } from "./fake-tools.ts";

export type FakePhase = { phase: string; status: string; pct: number; duration_s?: number };
export type FakeRun = {
	id: string;
	dir: string;
	status: string;
	/** What the list says instead: it reads the log alone, so it takes a run that died for one that goes on. */
	listed?: string;
	/** What a newer backend calls it running by. */
	activity?: string;
	/** Whether the list says it has a result picture; an older backend doesn't tell. */
	result?: boolean;
	modified: string;
	phases: FakePhase[];
	current: string | null;
	/** Why it failed, as the status tells it. */
	error?: string;
	/** The log; a text is a line as it is. */
	events: (object | string)[];
	files: Record<string, unknown>;
	/** Files with endings the backend's list of a run's files leaves out. */
	hidden?: string[];
	/** Sizes other than 10 bytes. */
	sizes?: Record<string, number>;
	config: string;
	/** What the AI or an MCP client did to it, as the backend notes it. */
	origin?: { source: string; aktionen: { aktion: string; source: string; zeit: string }[] };
	/** What its folder keeps of earlier configs. */
	versions?: { revision_id: string; created_at: string; source: string; config: string }[];
};

const NAMES = [
	...["SCAN_INPUT", "CHANNEL_SPLIT", "NORMALIZATION", "REGISTRATION", "NORMALIZED_CACHE", "SAMPLING_GEOMETRY"],
	...["COMMON_OVERLAP", "SOURCE_QUALITY_MAPS", "GLOBAL_QUALITY", "FORWARD_DRIZZLE", "MULTIBAND", "ASTROMETRY"],
	...["BGE", "PCC", "HYPERMETRIC_STRETCH"],
];

/** The config the runner writes out with every default, single precision in full. */
const EFFECTIVE = {
	expanded_yaml:
		"registration:\n  model_prediction_max_residual_px: 0.699999988\npcc:\n  max_residual_rms: 0.899999976\n  min_stars: 3\n" +
		"reconstruction:\n  multiband_validation:\n    fwhm_ratio_max: 0.94999999999999996\n",
};

/** The measures of 300 made-up frames; every tenth has no FWHM and no registration, and was left out. */
function files(): Record<string, unknown> {
	const frames = Array.from({ length: 300 }, (_, at) => at);
	const measure = (value: number) => ({ applicable: true, value, sample_count: 90 });
	const none = { applicable: false, value: null, sample_count: 0 };
	return {
		"artifacts/global_metrics.json": {
			metrics: frames.map((at) => ({
				fwhm: at % 10 === 0 ? 0 : 3 + Math.sin(at / 20),
				global_weight: 1 + at / 300,
			})),
		},
		"artifacts/global_registration.json": {
			num_frames: 300,
			ref_frame: 149,
			extra: { diag: { reg_rejected_frames: [{ frame_index: 10, reasons: ["low_cc"] }] } },
			cc: frames.map((at) => (at % 10 === 0 ? 0 : 0.8 - at / 1000)),
		},
		"artifacts/registration_sampling.json": {
			frames: frames.map((at) => ({
				frame_id: `made-up:${at}`,
				valid: at % 10 !== 0,
				model_predicted: at % 10 === 0,
				residual_applicable: at % 10 !== 0,
			})),
		},
		"artifacts/source_quality_plan.json": {
			quality_plan: { frames: frames.map((at) => ({ frame_id: `made-up:${at}`, g_eff: at / 300 })) },
		},
		"artifacts/effective_config.json": EFFECTIVE,
		"artifacts/sampling_geometry.json": { coverage_gate: { valid_frames: 270 } },
		"artifacts/forward_drizzle.json": {
			selected_candidate: "drizzle_raw",
			selection_reason: "multiband not promoted -> raw: an invented reason",
			validation: {
				drizzle_raw: {
					median_fwhm: measure(3.21),
					p90_fwhm: measure(3.9),
					elongation: measure(1.05),
					background_rms: measure(0.2),
				},
				drizzle_uniform: { median_fwhm: none, p90_fwhm: none, elongation: none, background_rms: measure(0.21) },
				drizzle_multiband: {
					median_fwhm: measure(3.2),
					p90_fwhm: measure(3.8),
					elongation: measure(1.06),
					background_rms: measure(0.22),
				},
			},
		},
		"artifacts/image_quality.json": { star_profiles: { status: "measured", halfmax_diameter_px: 2.75 } },
		"artifacts/acceleration_context.json": {
			device_name: "Made-up Card",
			phases: { FORWARD_DRIZZLE: { selected_backend: "cuda", using_gpu: true } },
		},
		"artifacts/forward_drizzle_checkpoint.json": { source_cache_retained: true },
		"outputs/stacked_rgb.fits": "fits",
		"outputs/stacked_rgb_pcc.fits": "fits",
		"outputs/stacked_rgb_hms.fits": "fits",
	};
}

const at = (minute: number) => new Date(Date.UTC(2030, 0, 5, 20, minute)).toISOString();

type Made = { seconds?: number; day?: number; input?: string; night?: Night };

/** A finished run of 15 phases, each of `seconds`, over the lights in `input`. */
export function finishedRun(
	id: string,
	{ seconds = 60, day = 5, input = "/made-up/lights", night }: Made = {},
): FakeRun {
	const phases = NAMES.map((phase) => ({ phase, status: "ok", pct: 1, duration_s: seconds }));
	const events: object[] = [{ type: "run_start", ts: at(0), run_id: id, input_dir: input }];
	NAMES.forEach((name, n) => {
		events.push({ type: "phase_start", phase: n, phase_name: name, ts: at(n) });
		events.push({
			type: "phase_progress",
			phase: n,
			phase_name: name,
			ts: at(n),
			progress: 0.4,
			substep: "step 4/10",
		});
		events.push({
			type: "phase_progress",
			phase: n,
			phase_name: name,
			ts: at(n),
			progress: 0.9,
			substep: "step 9/10",
		});
		const pcc = name === "PCC" ? { residual_rms: 0.05, stars_used: 12, stars_matched: 20 } : {};
		events.push({ type: "phase_end", phase: n, phase_name: name, ts: at(n + 1), status: "ok", ...pcc });
	});
	events.push({ type: "warning", ts: at(16), message: "an invented warning" });
	events.push({ type: "run_end", ts: at(17), status: "final_image_ready", success: true });
	const modified = new Date(Date.UTC(2030, 0, day, 21)).toISOString();
	const config = `registration:\n  star_topk: ${100 + day}\n  engine: made_up\nbge:\n  method: auto\n`;
	return {
		id,
		dir: `/made-up/${id}`,
		status: "completed",
		modified,
		phases,
		current: null,
		events,
		files: { ...files(), ...(night === undefined ? {} : framesFiles(night)) },
		config,
	};
}

/** A run in its REGISTRATION at 40 %, with no files yet. */
export function runningRun(id: string): FakeRun {
	const run = finishedRun(id, { day: 6 });
	run.status = "running";
	run.current = "REGISTRATION";
	run.phases = NAMES.map((phase, n) =>
		n < 3
			? { phase, status: "ok", pct: 1, duration_s: 60 }
			: { phase, status: n === 3 ? "running" : "pending", pct: n === 3 ? 0.4 : 0 },
	);
	run.events = run.events.slice(0, 1 + 3 * 4 + 2);
	run.files = {};
	return run;
}

/** Adds the phase STACKING, which the pipeline's list doesn't have, after MULTIBAND: the backend lists it last. */
export function withStacking(run: FakeRun): FakeRun {
	run.phases.push({ phase: "STACKING", status: "ok", pct: 1, duration_s: 2 });
	const next = run.events.findIndex(
		(event) => typeof event === "object" && "phase_name" in event && event.phase_name === "ASTROMETRY",
	);
	run.events.splice(
		next,
		0,
		{ type: "phase_start", phase: 99, phase_name: "STACKING", ts: at(11) },
		{ type: "phase_end", phase: 99, phase_name: "STACKING", ts: at(11), status: "ok" },
	);
	return run;
}

const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64",
);

/** What an answer in the place of the usual one returns to leave the request to that one. */
export const USUAL = Symbol("usual");
type Answer = (request: IncomingMessage, response: ServerResponse) => unknown;

export type FakeJob = {
	type: string;
	state: string;
	data: object;
	error?: string;
	run_id?: string;
	exit_code?: number | null;
	created_at?: string;
	started_at?: string;
	ended_at?: string;
};

type QueueData = {
	run_id: string;
	runs_dir: string;
	queue: { filter: string; input_dir: string; pattern: string; run_id: string; state: string; job_id?: string }[];
};

export class FakeBackend {
	/** The config file's text, and what is made of a save: carried out, refused, or carried out without an answer. */
	config = CONFIG;
	onSave: "save" | "refuse" | "vanish" | "lose" | "late" = "save";
	schema: unknown = SCHEMA;
	help: object | undefined = HELP;
	/** What the check says of any text. */
	check: { ok: boolean; errors: unknown[]; warnings: unknown[]; path_issues: unknown[] } = {
		ok: true,
		errors: [],
		warnings: [],
		path_issues: [],
	};
	/** What it resumes from; without the drizzle it is one from before, which knows no dry run. */
	entries = ["GLOBAL_QUALITY", "FORWARD_DRIZZLE", "ASTROMETRY", "BGE", "PCC", "HYPERMETRIC_STRETCH"];
	/**
	 * What is made of a resume: `lose` drops the connection and starts nothing, `vanish` starts it and drops the
	 * connection, `late` starts it after a while with the connection long dropped, `fail` starts a runner that ends at once.
	 */
	onResume: "start" | "refuse" | "lose" | "vanish" | "late" | "fail" = "start";
	/** Why a dry run and a resume are refused, by the backend's reason and words. */
	infeasible: { reason: string; message: string; code?: string } | undefined;
	onStop: "stop" | "none" | "vanish" = "stop";
	/** How large files are, by their path in any run; 10 bytes else. */
	readonly sizes = new Map<string, number>();
	/** Its live editor. */
	readonly editor = new FakeEditor();
	/** What is made of a start, as of a resume. `taken`: the backend refuses the id as one it has. */
	onStart: "start" | "refuse" | "lose" | "vanish" | "late" | "taken" | "active" | "failed" = "start";
	/** With what a config is refused: 422 before tile_compile c8138847, which its server made a 500 of. */
	refusal = 400;
	onStats: "start" | "lose" | "vanish" | "fail" = "start";
	/** What is made of a deletion: a refusal by its code, or no answer with the run gone (`vanish`) or not (`lose`). */
	onDelete: "delete" | "lose" | "vanish" | { code: string; message: string; status?: number; details?: object } =
		"delete";
	/** `slide`: the folder became a link while it was sent. */
	onGrant: "grant" | "lose" | "vanish" | "slide" = "grant";
	/** The backend's own checks. */
	guardrails: { id: string; status: string }[] = [{ id: "scan", status: "ok" }];
	/** Folders that aren't there, and files where a folder is asked for. */
	readonly missing = new Set<string>();
	readonly noFolders = new Set<string>();
	/** Folders the system doesn't let the backend read. */
	readonly unreadable = new Set<string>();
	/** Whether a refusal names the folder a path leads to. */
	tellsTarget = true;
	readonly roots: string[] = ["/made-up"];
	/** Where it writes runs by itself. */
	runsDir = "/made-up";
	/** Links, by the folder they lead to. */
	readonly links = new Map<string, string>();
	/** Whether the answer to a start names the run's folder, as a newer backend's does. */
	tellsDir = false;
	/** What the backend says it can do. */
	features: string[] = [];
	/** The process of a run the backend has no job of, as after it was started anew. Its folder is guarded by it. */
	orphan: { dir: string; pid: number } | undefined;
	/** Folders it allows no one as a whole, by where they lead. */
	tooWide: string[] = [];
	/** The folders a resume is told the run's id to stand for, its dry run being let pass. */
	twoFolders: string[] | undefined;
	/** Why a resume is answered with 409 `RUN_ACTIVE`, its dry run being let pass. */
	busy: "job_running" | "job_stopping" | "being_deleted" | "log_recent" | "process_unknown_run" | undefined;
	readonly jobs = new Map<string, FakeJob>();
	/** The tools, with a disk of their own; the folders above are looked at first. */
	readonly tools = new FakeTools(this.jobs);
	/** What was asked of it, the first with the number 1. */
	readonly uiEvents: { event: string; ts: string; run_id?: string; job_id?: string; payload: object }[] = [];
	/** Whether it makes pictures in stages; one from before sends the whole PNG whatever it is asked. */
	hasStages = false;
	/** Every POST with its body. */
	readonly posts: { path: string; body: Record<string, unknown> }[] = [];
	/** The versions it keeps of configs, the newest first. */
	versions: { revision_id: string; path: string; source: string; created_at: string; config: string }[] = [];
	folders: Record<string, { name: string; type: "dir" | "file" }[]> = {
		"/made-up": [
			{ name: "lights", type: "dir" },
			{ name: "darks", type: "dir" },
		],
		"/made-up/darks": [{ name: "dark_exp_5.0_gain_60.fits", type: "file" }],
	};
	runs: FakeRun[] = [];
	readonly ai = new FakeAi();
	/** Every request as `GET /path?query`, `WS /path` for a WebSocket. */
	readonly asked: string[] = [];
	/** Answers in the place of the usual ones, by the path's end (`/api/runs`, `/logs`). */
	readonly instead = new Map<string, Answer>();
	/** What an answer for a path waits for, if anything. */
	hold: (path: string) => Promise<void> | undefined = () => undefined;
	picture = PNG;
	/** Whether a result's picture is the one the editor begins with. */
	drawsResults = false;
	/** Whether the next `up` answers pings: without, its connections look alive and are dead. */
	pongs = true;
	port = 0;
	#server: Server | undefined;
	#sockets: WebSocketServer | undefined;

	static async start(...runs: FakeRun[]): Promise<FakeBackend> {
		const backend = new FakeBackend();
		backend.runs = runs;
		await backend.up();
		return backend;
	}

	get address(): string {
		return `http://127.0.0.1:${this.port}`;
	}

	/** The run connections open now. */
	get connections(): number {
		return this.#sockets?.clients.size ?? 0;
	}

	async up(): Promise<void> {
		const server = createServer((request, response) => this.#answer(request, response));
		const sockets = new WebSocketServer({ server, autoPong: this.pongs });
		sockets.on("connection", (socket, request) => {
			this.asked.push(`WS ${request.url}`);
			if (request.url === "/ws/ki") return this.ai.connect(socket);
			const run = this.#runOf(request.url!);
			if (run === undefined) socket.send(JSON.stringify({ type: "run_stream_error", payload: { message: "none" } }));
			else socket.send(status(run));
		});
		await new Promise<void>((resolve) => server.listen(this.port, "127.0.0.1", resolve));
		const address = server.address();
		if (address !== null && typeof address === "object") this.port = address.port;
		this.#server = server;
		this.#sockets = sockets;
	}

	/** Where `path` leads. */
	follow(path: string): string {
		const link = [...this.links].find(([from]) => path === from || path.startsWith(`${from}/`));
		return link === undefined ? path : `${link[1]}${path.slice(link[0].length)}`;
	}

	/** What is in the folder `dir`: as it was set, the runs in it, and what is in a run. */
	#itemsIn(dir: string): { name: string; type: "dir" | "file" }[] | undefined {
		const [run] = this.runs
			.filter((one) => dir === one.dir || dir.startsWith(`${one.dir}/`))
			.sort((a, b) => b.dir.length - a.dir.length);
		const children = new Map(this.folders[dir]?.map(({ name, type }) => [name, type]));
		for (const { dir: one } of this.runs) {
			if (one.slice(0, one.lastIndexOf("/")) === dir && dir !== "") children.set(one.slice(dir.length + 1), "dir");
		}
		if (run !== undefined && this.folders[dir] === undefined) {
			for (const file of [...Object.keys(run.files), ...(run.hidden ?? [])]) {
				const at = `${run.dir}/${file}`;
				if (!at.startsWith(`${dir}/`)) continue;
				const [name, ...more] = at.slice(dir.length + 1).split("/");
				children.set(name!, more.length > 0 ? "dir" : "file");
			}
		}
		if (children.size === 0 && this.folders[dir] === undefined && run?.dir !== dir) return undefined;
		return [...children].map(([name, type]) => ({ name, type }));
	}

	async down(): Promise<void> {
		for (const socket of this.#sockets?.clients ?? []) socket.terminate();
		this.#sockets?.close();
		this.#server?.closeAllConnections();
		await new Promise<void>((resolve) =>
			this.#server === undefined ? resolve() : this.#server.close(() => resolve()),
		);
		this.#server = undefined;
	}

	/** The config, folders and jobs, as far as a GET asks for them. */
	#desk({ pathname, searchParams }: URL): { value: unknown; code?: number } | undefined {
		const path = searchParams.get("path");
		if (pathname === "/api/config/schema") return { value: this.schema };
		if (pathname === "/api/config/defaults") return { value: DEFAULTS };
		if (pathname === "/api/config/current") {
			const config = path === null ? this.config : path === "/made-up/presets/wide.yaml" ? PRESET : undefined;
			if (config === undefined) return notAllowed(path);
			return {
				value: {
					config,
					source: path ?? "/made-up/an_invented_folder_with_a_long_name_that_goes_on_and_on/config.yaml",
					source_sha256: sha(config),
				},
			};
		}
		if (pathname === "/api/config/revisions") {
			const items = this.versions.map(({ config, ...item }) => ({ ...item, has_snapshot: config !== "" }));
			return { value: { items, active_revision_id: "" } };
		}
		const revision = /^\/api\/config\/revisions\/([^/]+)$/.exec(pathname)?.[1];
		if (revision !== undefined) {
			const found = this.versions.find(({ revision_id }) => revision_id === decodeURIComponent(revision));
			return found === undefined ? { value: flat("NOT_FOUND", "revision not found"), code: 404 } : { value: found };
		}
		if (pathname === "/api/config/presets") {
			const own = { name: "wide.yaml", path: "/made-up/presets/wide.yaml", is_dir: false };
			return { value: { items: [own], dir: "/made-up/presets" } };
		}
		if (pathname.startsWith("/ui/i18n/"))
			return this.help === undefined ? { value: {}, code: 404 } : { value: this.help };
		if (pathname === "/api/fs/roots") return { value: { items: this.roots, default_path: this.runsDir } };
		if (pathname === "/api/tools/preprocessing/parameters") return { value: this.tools.stackBase };
		if (pathname === "/api/tools/preprocessing/status") return { value: { phases: this.tools.phases } };
		if (pathname === "/api/guardrails") return { value: { status: "check", checks: this.guardrails } };
		if (pathname === "/api/fs/list") {
			if (this.folders[path ?? ""] === undefined && this.tools.disk.size > 0) {
				const listed = this.tools.list(path ?? "");
				return typeof listed === "string" ? undefined : listed;
			}
			const real = this.follow(path ?? "");
			if ([...this.missing].some((one) => real === one || real.startsWith(`${one}/`)))
				return { value: flat("PATH_NOT_FOUND", "no such folder", { path }), code: 400 };
			if (this.noFolders.has(real)) return { value: flat("NOT_A_DIRECTORY", "no folder", { path }), code: 400 };
			// An exception in the backend: its server answers without a word.
			if (this.unreadable.has(real)) return { value: {}, code: 500 };
			const items = this.#itemsIn(real);
			// Below the folder it may read, one that isn't there is told as that.
			if (items === undefined && this.isGone(real))
				return { value: flat("PATH_NOT_FOUND", "no such folder", { path }), code: 400 };
			if (items === undefined && this.links.has(path ?? "") && real.startsWith("/made-up/"))
				return { value: { path: real, items: [] } };
			if (items === undefined) return notAllowed(path);
			const shown = items.filter(({ type }) => type === "dir" || searchParams.has("include_files"));
			const parent = path === "/made-up" ? "/" : "/made-up";
			const listed = shown.map(({ name, type }) => ({ name, type, path: this.follow(`${real}/${name}`) }));
			return { value: { path: real, parent, parent_allowed: path !== "/made-up", items: listed } };
		}
		if (pathname === "/api/tools/pcc/siril/status") {
			const answer = this.tools.siril(searchParams.get("catalog_dir"));
			return typeof answer === "string" ? undefined : answer;
		}
		if (pathname === "/api/app/ui-events") {
			const [after, limit] = ["after_seq", "limit"].map((name) => Number(searchParams.get(name))) as [
				number,
				number,
			];
			const items = this.uiEvents.map((event, at) => ({ seq: at + 1, source: "made up", ...event }));
			return { value: { items: items.slice(after, after + limit), latest_seq: items.length } };
		}
		if (pathname === "/api/app/constants") return { value: { resume_from: this.entries, features: this.features } };
		if (pathname === "/api/jobs") {
			const items = [...this.jobs].map(([id, job]) => ({ job_id: id, ...job })).reverse();
			return { value: { items: items.slice(0, Number(searchParams.get("limit"))) } };
		}
		const job = /^\/api\/jobs\/(.+)$/.exec(pathname)?.[1];
		if (job === undefined) return undefined;
		const found = this.jobs.get(job);
		return found === undefined
			? { value: flat("NOT_FOUND", `job '${job}' not found`), code: 404 }
			: { value: { job_id: job, ...found } };
	}

	async #post(
		path: string,
		body: Record<string, unknown>,
		json: (value: unknown, code?: number) => unknown,
		response: ServerResponse,
	): Promise<unknown> {
		if (path === "/api/config/validate") return json(this.check);
		// A preset: a file of its own, beside the shared config.
		if (path === "/api/config/save" && typeof body.path === "string") {
			return json({ saved: true, path: body.path, source_sha256: sha(String(body.yaml)) });
		}
		if (path === "/api/config/save") {
			if (this.onSave === "lose") return response.destroy();
			if (this.onSave === "refuse") return json(flat("PATH_NOT_ALLOWED", "invented no", { path: "/made-up" }), 403);
			if (body.expected_source_sha256 !== sha(this.config)) {
				return json(flat("CONFIG_SOURCE_CHANGED", "config changed"), 409);
			}
			this.config = String(body.yaml);
			if (this.onSave === "vanish") return response.destroy();
			if (this.onSave === "late") await new Promise((done) => setTimeout(done, 300));
			return json({
				saved: true,
				path: "/made-up/an_invented_folder_with_a_long_name_that_goes_on_and_on/config.yaml",
				source_sha256: sha(this.config),
			});
		}
		if (/\/(bge|hme)-preview$/.test(path)) return this.#preview(path, body, json, response);
		const told = this.tools.post(path, body);
		if (told === "lost") return response.destroy();
		if (told === "threw") {
			response.writeHead(500, { "Content-Type": "text/plain" });
			return response.end("500 Internal Server Error\r\n");
		}
		if (told !== undefined) return json(told.value, told.code);
		if (path.endsWith("/resume")) return this.#resume(body, json, response);
		if (path === "/api/runs/start") return this.#start(body, json, response);
		if (/^\/api\/runs\/[^/]+\/stop$/.test(path)) {
			const { orphan } = this;
			if (orphan === undefined || orphan.dir !== body.run_dir)
				return json({ ok: false, reason: "RUN_NOT_ACTIVE", message: "invented: not active" });
			this.orphan = undefined;
			const run = this.runs.find(({ dir }) => dir === orphan.dir)!;
			const payload = { run_dir: orphan.dir, cancelled_jobs: [], killed_pids: [orphan.pid] };
			this.uiEvents.push({ event: "run.stop", ts: new Date().toISOString(), run_id: run.id, payload });
			this.end(run, "cancelled");
			return json({ ok: true, run_id: run.id, cancelled_jobs: [], killed_pids: [orphan.pid] });
		}
		if (path.endsWith("/stats")) return this.#stats(path, body, json, response);
		if (path.endsWith("/delete")) return this.#delete(body, json, response);
		if (path === "/api/fs/grant-root") {
			const folder = String(body.path);
			if (this.onGrant === "lose") return response.destroy();
			if (this.missing.has(folder)) return json(flat("PATH_NOT_FOUND", "no such folder"), 400);
			const real = this.follow(folder);
			if (this.tooWide.includes(real)) {
				const details = { path: real, requested: folder };
				return json(nested("ROOT_NOT_GRANTABLE", "invented: not as a whole", details), 403);
			}
			this.roots.push(real);
			this.folders[real] ??= [];
			if (this.onGrant === "vanish") return response.destroy();
			return json({
				ok: true,
				path: this.onGrant === "slide" ? `${real}/elsewhere` : real,
				allowed_roots: this.roots,
			});
		}
		const ended = /^\/api\/jobs\/(.+)\/cancel$/.exec(path)?.[1];
		if (ended !== undefined) return this.#cancel(decodeURIComponent(ended), json, response);
		if (path === "/api/scan") {
			const id = `job_${this.jobs.size + 1}`;
			const input = body.input_dir;
			this.jobs.set(id, { type: "scan", state: "running", data: { input_path: input } });
			return json({ job_id: id, state: "running" });
		}
		return json({ error: "no such call" }, 404);
	}

	/** What a preview waits for before it is answered, and why it is refused. */
	previewHold: () => Promise<void> | undefined = () => undefined;
	previewRefusal = "";
	/** The previews computed now, and the most there were at once. */
	previewing = { now: 0, most: 0 };
	get previews() {
		return this.posts.filter(({ path }) => /-preview$/.test(path));
	}

	async #preview(
		path: string,
		body: Record<string, unknown>,
		json: (value: unknown, code?: number) => unknown,
		response: ServerResponse,
	): Promise<unknown> {
		this.previewing.now += 1;
		this.previewing.most = Math.max(this.previewing.most, this.previewing.now);
		try {
			await this.previewHold();
		} finally {
			this.previewing.now -= 1;
		}
		if (this.previewRefusal !== "") {
			const code = path.endsWith("bge-preview") ? "BGE_PREVIEW_FAILED" : "HMS_PREVIEW_FAILED";
			return json(nested(code, this.previewRefusal), this.refusal);
		}
		const params = body.params as Record<string, number>;
		if (body.view === "diagnostics") return json(BACKGROUND_MEASURES);
		const picture = path.endsWith("bge-preview")
			? backgroundPicture(String(body.view), params.poly_degree ?? 2)
			: stretchedPicture(params.target_bg ?? 0.15);
		response.writeHead(200, {
			"Content-Type": "image/png",
			...(path.endsWith("hme-preview") ? { "X-HMS-Diagnostics": JSON.stringify(STRETCH_MEASURES) } : {}),
		});
		return response.end(picture);
	}

	/** The resumes sent that were none to try. */
	get resumes() {
		return this.posts.filter(({ path, body }) => path.endsWith("/resume") && body.dry_run !== true);
	}
	get stops() {
		return this.posts.filter(({ path }) => /\/(stop|cancel)$/.test(path));
	}

	get starts() {
		return this.posts.filter(({ path }) => path === "/api/runs/start");
	}
	readonly #gone = new Set<string>();
	/** Takes a run's folder away. */
	remove(dir: string): void {
		this.runs = this.runs.filter((run) => run.dir !== dir);
		this.#gone.add(dir);
	}
	/** Notes that the backend removed `run`. */
	noteDeleted({ id, dir }: { id: string; dir: string }): void {
		const ts = new Date().toISOString();
		this.uiEvents.push({ event: "run.delete", ts, run_id: id, payload: { run_dir: dir, learning_retained: true } });
	}
	/** Whether a run's folder was deleted. */
	isGone(dir: string): boolean {
		return this.#gone.has(dir);
	}
	get deletes() {
		return this.posts.filter(({ path }) => path.endsWith("/delete"));
	}
	/** Every call that changes something: all but the check of a config and a dry run. */
	get writes() {
		return this.posts.filter(({ path, body }) => path !== "/api/config/validate" && body.dry_run !== true);
	}

	async #start(
		body: Record<string, unknown>,
		json: (value: unknown, code?: number) => unknown,
		response: ServerResponse,
	): Promise<unknown> {
		const root = String(body.run_id);
		if (this.onStart === "refuse") return json(nested("CONFIG_INVALID", "an invented refusal"), this.refusal);
		if (this.onStart === "active")
			return json(nested("RUN_ACTIVE", "a run is active", { reason: "job_running" }), 409);
		if (this.onStart === "failed") return json(nested("RUN_LAUNCH_FAILED", "an invented failure"), 500);
		if (this.onStart === "taken") return json(nested("RUN_CONFIG_SNAPSHOT_CONFLICT", "Run ID collision"), 409);
		if (this.onStart === "lose") return response.destroy();
		if (this.onStart === "late") {
			response.destroy();
			await new Promise((done) => setTimeout(done, 400));
		}
		const runsDir = String(body.runs_dir ?? "/made-up");
		const job = `job_${this.jobs.size + 1}`;
		const queue = body.queue as { filter: string; input_dir: string; pattern: string }[] | undefined;
		const now = new Date().toISOString();
		let first = root;
		if (queue === undefined) {
			const data = { run_id: root, runs_dir: runsDir, input_dir: body.input_dir };
			this.jobs.set(job, { type: "run", state: "running", started_at: now, exit_code: null, data });
			this.uiEvents.push({ event: "run.start", ts: now, run_id: root, job_id: job, payload: { runs_dir: runsDir } });
			this.#runs(root, runsDir, String(body.input_dir), String(body.config_yaml));
		} else {
			const ids = queueIds(
				root,
				queue.map(({ filter }) => filter),
			);
			const items = queue.map((item, n) => ({ ...item, run_id: ids[n]!, state: "pending" }));
			first = items[0]!.run_id;
			const data = { run_id: first, runs_dir: runsDir, current_index: 0, queue: items };
			this.jobs.set(job, { type: "run_queue", state: "running", started_at: now, data });
			this.uiEvents.push({ event: "run.start.queue", ts: now, run_id: first, job_id: job, payload: {} });
			this.queueAt(job, 0, String(body.config_yaml));
		}
		if (this.onStart === "vanish" || this.onStart === "late") return response.destroy();
		const dir = this.tellsDir ? { run_dir: `${runsDir}/${first}` } : {};
		return json({ job_id: job, run_id: first, ...dir }, 202);
	}

	/** A run that has just begun, as the list and its connection have it. */
	#runs(id: string, runsDir: string, input: string, yaml: string): void {
		const run = runningRun(id);
		const now = new Date().toISOString();
		run.phases = run.phases.map(({ phase }, n) => ({ phase, status: n === 0 ? "running" : "pending", pct: 0 }));
		run.events = [{ type: "run_start", ts: now, run_id: id, input_dir: input }];
		Object.assign(run, { dir: `${runsDir}/${id}`, modified: now, current: run.phases[0]!.phase, config: yaml });
		this.runs.unshift(run);
	}

	/** Lets the queue `job` compute its run number `at`; those before went well. */
	queueAt(job: string, at: number, yaml = CONFIG): void {
		const { data } = this.jobs.get(job) as { data: QueueData };
		data.queue.forEach((item, n) => {
			item.state = n < at ? "ok" : n === at ? "running" : "pending";
		});
		const { run_id, input_dir } = data.queue[at]!;
		Object.assign(data, { run_id, current_index: at });
		const child = `${job}_${at}`;
		Object.assign(data.queue[at]!, { job_id: child });
		this.jobs.set(child, { type: "run", state: "running", run_id, data: {} });
		const before = this.runs.find(({ id }) => id === data.queue[at - 1]?.run_id);
		if (before !== undefined) this.#over(before, "completed");
		this.#runs(run_id, data.runs_dir, input_dir, yaml);
	}

	/** Ends the queue at the run it computes: well, or with an error that leaves those behind it undone. */
	endQueue(job: string, how: "ok" | "error" | "cancelled"): void {
		const found = this.jobs.get(job)!;
		const data = found.data as QueueData;
		const item = data.queue.find(({ state }) => state === "running")!;
		Object.assign(item, { state: how, ...(how === "error" ? { error: "an invented failure" } : {}) });
		Object.assign(found, { state: how, ...(how === "error" ? { error: "an invented failure" } : {}) });
		Object.assign(this.jobs.get(String(item.job_id))!, { state: how });
		const run = this.runs.find(({ id }) => id === item.run_id)!;
		this.#over(run, how === "ok" ? "completed" : how === "error" ? "failed" : "cancelled");
	}

	#over(run: FakeRun, status: string): void {
		run.phases = run.phases.map((phase) => (status === "completed" ? { ...phase, status: "ok", pct: 1 } : phase));
		if (status !== "cancelled") {
			run.events.push({ type: "run_end", ts: new Date().toISOString(), status, success: status === "completed" });
		}
		Object.assign(run, { status, current: null });
		this.tell(run);
	}

	#stats(
		path: string,
		body: Record<string, unknown>,
		json: (value: unknown, code?: number) => unknown,
		response: ServerResponse,
	): unknown {
		if (this.onStats === "lose") return response.destroy();
		const run = this.#runOf(path)!;
		const job = `job_${this.jobs.size + 1}`;
		const now = new Date().toISOString();
		const data = { run_id: run.id, run_dir: body.run_dir };
		const state = this.onStats === "fail" ? "error" : "running";
		this.jobs.set(job, { type: "stats", state, started_at: now, data, error: state === "error" ? "invented" : "" });
		if (this.onStats === "vanish") return response.destroy();
		return json({ job_id: job, state: "running" }, 202);
	}

	/** Lets a report be written. */
	report(job: string): void {
		const found = this.jobs.get(job)!;
		found.state = "ok";
		const { run_id } = found.data as { run_id: string };
		this.runs.find(({ id }) => id === run_id)!.files["artifacts/report.html"] =
			"<!doctype html><p>An invented report</p>";
	}

	#delete(
		body: Record<string, unknown>,
		json: (value: unknown, code?: number) => unknown,
		response: ServerResponse,
	): unknown {
		const how = this.onDelete;
		if (how === "lose") return response.destroy();
		const isAgreed = body.allow_incomplete_snapshot === true;
		if (typeof how === "object" && !(how.code === "LEARNING_SNAPSHOT_INCOMPLETE" && isAgreed)) {
			const { status = 409, ...said } = how;
			return json(nested(said.code, said.message, said.details), status);
		}
		const gone = this.runs.find(({ dir }) => dir === body.run_dir);
		this.remove(String(body.run_dir));
		this.noteDeleted(gone!);
		if (how === "vanish") return response.destroy();
		return json({ ok: true, learning_retained: true });
	}

	async #resume(
		body: Record<string, unknown>,
		json: (value: unknown, code?: number) => unknown,
		response: ServerResponse,
	): Promise<unknown> {
		const run = this.runs.find(({ dir }) => dir === body.run_dir);
		if (run === undefined)
			return json(nested("PATH_NOT_FOUND", "run_dir does not exist", { path: String(body.run_dir) }), 404);
		if (this.orphan?.dir === run.dir) {
			const details = {
				run_id: run.id,
				run_dir: run.dir,
				reason: "process_running",
				pid: this.orphan.pid,
				job_id: null,
			};
			return json(nested("RUN_ACTIVE", "invented busy", details), 409);
		}
		if (this.infeasible !== undefined) {
			const { reason, message, code = "RESUME_PHASE_NOT_FEASIBLE" } = this.infeasible;
			return json(nested(code, message, { reason }), 409);
		}
		const from = String(body.from_phase);
		if (body.dry_run === true) return json({ run_id: run.id, run_dir: run.dir, feasible: true, dry_run: true });
		if (this.twoFolders !== undefined)
			return json(nested("RUN_ID_AMBIGUOUS", "invented words", { run_dirs: this.twoFolders }), 409);
		if (this.busy !== undefined)
			return json(
				nested("RUN_ACTIVE", "invented busy", { run_id: run.id, run_dir: run.dir, reason: this.busy }),
				409,
			);
		if (this.onResume === "refuse") return json(nested("NO", "an invented refusal"), 409);
		if (this.onResume === "lose") return response.destroy();
		if (this.onResume === "late") {
			response.destroy();
			await new Promise((done) => setTimeout(done, 400));
		}
		const job = this.begin(run, from, typeof body.config_yaml === "string" ? body.config_yaml : undefined);
		if (this.onResume === "fail") this.end(run, "failed");
		if (this.onResume === "vanish" || this.onResume === "late") return response.destroy();
		return json({ job_id: job, run_id: run.id }, 202);
	}

	/** Begins a resume as the backend does: the config is replaced, a job runs, and the log has nothing of it yet. */
	begin(run: FakeRun, from: string, yaml?: string): string {
		if (yaml !== undefined) run.config = yaml;
		const job = `job_${this.jobs.size + 1}`;
		const now = new Date().toISOString();
		const data = { run_id: run.id, run_dir: run.dir, from_phase: from };
		this.jobs.set(job, { type: "resume", state: "running", started_at: now, exit_code: null, data });
		this.uiEvents.push({ event: "run.resume", ts: now, run_id: run.id, job_id: job, payload: { from_phase: from } });
		// The phase is shown as running and those behind it as waiting, for as long as the job goes on.
		const at = run.phases.findIndex(({ phase }) => phase === from);
		run.phases = run.phases.map((phase, n) =>
			n < at ? phase : { phase: phase.phase, status: n === at ? "running" : "pending", pct: 0 },
		);
		Object.assign(run, { status: "running", listed: "completed", current: from });
		this.tell(run);
		return job;
	}

	/** Ends the run's job: well, by itself with an exit code, or stopped. */
	end(run: FakeRun, how: "completed" | "failed" | "cancelled"): void {
		const now = new Date().toISOString();
		let first = false;
		for (const job of this.jobs.values()) {
			if (job.state !== "running" || (job.data as { run_dir?: string }).run_dir !== run.dir) continue;
			const state = { completed: "ok", failed: "error", cancelled: "cancelled" }[how];
			const code = { completed: 0, failed: 1, cancelled: 143 }[how];
			Object.assign(job, { state, exit_code: code, ended_at: now });
			first ||= job.type === "run";
		}
		// A resume that comes to nothing leaves a run with a result called completed, and a first run one broken off.
		Object.assign(run, { status: first && how !== "completed" ? "aborted" : "completed", current: null });
		run.phases = run.phases.map((phase) => (how === "completed" ? { ...phase, status: "ok", pct: 1 } : phase));
		if (how === "completed") {
			run.events.push({ type: "run_end", ts: now, status: "final_image_ready", success: true });
			run.modified = now;
		}
		this.tell(run);
	}

	/** As `jobs_routes.cpp`: the one job is ended, also one that ended already; no process is looked for. */
	#cancel(id: string, json: (value: unknown, code?: number) => unknown, response: ServerResponse): unknown {
		const job = this.jobs.get(id);
		if (this.onStop === "none" || job === undefined) return json(flat("NOT_FOUND", `job '${id}' not found`), 404);
		const data = job.data as { run_id?: string; run_dir?: string };
		this.uiEvents.push({
			...{ event: "job.cancel", ts: new Date().toISOString(), job_id: id },
			...(data.run_id === undefined ? {} : { run_id: data.run_id }),
			payload: { ok: true, job_type: job.type, subprocess_cancelled: true },
		});
		const run = this.runs.find(({ dir }) => dir === data.run_dir);
		if (job.type === "run_queue" && job.state === "running") this.endQueue(id, "cancelled");
		else if (job.state === "running" && run !== undefined) this.end(run, "cancelled");
		if (this.onStop === "vanish") return response.destroy();
		return json({ ok: true });
	}

	#edited(url: URL, body: Record<string, unknown>) {
		const path = "/api/pi/live-image-chat";
		if (!url.pathname.startsWith(path)) return undefined;
		return this.editor.answer(url.pathname.slice(path.length), body, url.searchParams, this.runs);
	}

	/** Tells everyone following a run how `run` stands now. */
	tell(run: FakeRun): void {
		for (const socket of this.#sockets?.clients ?? [])
			if (socket.readyState === WebSocket.OPEN) socket.send(status(run));
	}

	/** Sends `text` as it is. */
	say(text: string): void {
		for (const socket of this.#sockets?.clients ?? []) socket.send(text);
	}

	#runOf(url: string): FakeRun | undefined {
		const segment = /\/runs\/([^/?]+)/.exec(url)?.[1] ?? "";
		const id = segment.startsWith("b64_") ? Buffer.from(segment.slice(4), "base64url").toString() : segment;
		const dir = new URL(url, "http://x").searchParams.get("run_dir");
		const same = this.runs.filter((run) => run.id === id);
		// As the real one: a folder it can't find falls back to the id alone.
		return same.find((run) => run.dir === dir) ?? same[0];
	}

	async #answer(request: IncomingMessage, response: ServerResponse): Promise<unknown> {
		this.asked.push(`${request.method} ${request.url}`);
		const url = new URL(request.url!, "http://x");
		const json = (value: unknown, code = 200) => {
			response.writeHead(code, { "Content-Type": "application/json" });
			return response.end(JSON.stringify(value));
		};
		await this.hold(url.pathname);
		for (const [end, answer] of this.instead) {
			if (url.pathname.endsWith(end) && answer(request, response) !== USUAL) return;
		}
		if (/^\/api\/(ki|pi\/run-learning|pi\/run-contexts)(\/|$)/.test(url.pathname))
			return this.ai.answer(request, response, url);
		if (request.method === "POST") {
			const chunks: Buffer[] = [];
			for await (const chunk of request) chunks.push(chunk as Buffer);
			const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
			this.posts.push({ path: url.pathname, body });
			if (url.pathname === "/api/fs/open") return json({ ok: true, path: body.path });
			const edited = this.#edited(url, body);
			if (edited !== undefined) return json(edited.value, edited.code);
			return this.#post(url.pathname, body, json, response);
		}
		const other = this.#desk(url) ?? this.#edited(url, {});
		if (other !== undefined && "jpeg" in other && other.jpeg !== undefined) {
			response.writeHead(200, { "Content-Type": "image/jpeg" });
			return response.end(other.jpeg);
		}
		if (other !== undefined) return json(other.value, other.code);
		if (url.pathname === "/api/runs") {
			const items = this.runs.map(({ id, dir, status, listed = status, modified, result, origin }) => ({
				run_id: id,
				name: id,
				path: dir,
				status: listed,
				modified,
				...(result === undefined ? {} : { has_result_image: result }),
				...(origin === undefined ? {} : { ki_herkunft: origin }),
			}));
			return json({ items, total: items.length });
		}
		const asked = url.searchParams.get("run_dir") ?? "";
		const target = this.follow(asked);
		if (asked !== "" && !this.runs.some(({ dir }) => dir === asked) && !target.startsWith("/made-up")) {
			const isRoot = this.roots.some((root) => target === root || target.startsWith(`${root}/`));
			if (isRoot)
				return json(nested("RUN_ID_ALIAS_CONFLICT", "Run id does not identify this allowed directory"), 409);
			return json(nested("PATH_NOT_ALLOWED", "Path not allowed", this.tellsTarget ? { path: target } : {}), 403);
		}
		const run = this.#runOf(request.url!);
		if (run === undefined) return json(nested("NOT_FOUND", "no such run"), 404);
		const path = url.searchParams.get("path") ?? "";
		if (url.pathname.endsWith("/logs")) {
			const [head, tail] = ["head", "tail"].map((end) => Number(url.searchParams.get(end) ?? 0));
			const events = head ? run.events.slice(0, head) : run.events.slice(-(tail || 250));
			return json({ lines: events.map((event) => (typeof event === "string" ? event : JSON.stringify(event))) });
		}
		if (url.pathname.includes("/artifacts/raw/")) {
			const raw = run.files[decodeURIComponent(url.pathname.split("/artifacts/raw/")[1]!)];
			if (typeof raw !== "string") return json(nested("ARTIFACT_NOT_FILE", "artifact path is not a file"), 400);
			response.writeHead(200, { "Content-Type": "text/html" });
			return response.end(raw);
		}
		if (url.pathname.endsWith("/artifacts")) {
			const sizeOf = (name: string) => run.sizes?.[name] ?? this.sizes.get(name) ?? 10;
			return json({ items: Object.keys(run.files).map((name) => ({ path: name, size: sizeOf(name) })) });
		}
		if (url.pathname.endsWith("/config")) return json({ config: run.config });
		const versions = run.versions ?? [];
		if (url.pathname.endsWith("/config-revisions")) {
			const items = versions.map(({ config, ...item }) => item);
			return json({ run_id: run.id, run_dir: run.dir, items });
		}
		const kept = versions.find(({ revision_id }) => url.pathname.endsWith(`/config-revisions/${revision_id}`));
		if (kept !== undefined) return json({ run_id: run.id, ...kept });
		if (url.pathname.endsWith("/artifacts/view")) {
			const file = run.files[path];
			return file === undefined
				? json(nested("ARTIFACT_NOT_FILE", "artifact path is not a file"), 400)
				: json({ json: file, is_json: true, text: "" });
		}
		if (url.pathname.endsWith("/image-preview")) {
			const drawn = this.drawsResults ? this.editor.result(run.id) : undefined;
			if (drawn !== undefined) {
				const size = { full_width: drawn.width, full_height: drawn.height };
				response.writeHead(200, { "Content-Type": "image/jpeg", "X-Preview": JSON.stringify(size) });
				return response.end(drawn.jpeg);
			}
			if (this.hasStages && url.searchParams.has("edge")) {
				response.writeHead(200, { "Content-Type": "image/jpeg" });
				return response.end(Buffer.from([0xff, 0xd8, 0xff, 0xe0, Number(url.searchParams.get("edge")) / 160]));
			}
			response.writeHead(200, { "Content-Type": "image/png" });
			return response.end(this.picture);
		}
		return json({ error: "no such call" }, 404);
	}
}

// The backend has two forms of a refusal. Its routes below `/api/runs` nest it (`runs_routes.cpp`, `err_resp`); all
// others stated here have it flat (`route_utils.cpp`), some with the words alone.
export const nested = (code: string, message: string, details: object = {}) => ({ error: { code, message, details } });
const flat = (code: string, message: string, details?: object) => ({ error: true, code, message, details });
const notAllowed = (path: string | null) => ({
	value: flat("PATH_NOT_ALLOWED", "Path is outside allowed roots", { path }),
	code: 403,
});

const status = (run: FakeRun) =>
	JSON.stringify({
		type: "run_status",
		run_id: run.id,
		state: run.status,
		payload: {
			run_dir: run.dir,
			status: run.status,
			current_phase: run.current,
			...(run.activity === undefined ? {} : { activity: run.activity }),
			...(run.error === undefined ? {} : { error: run.error }),
			progress: run.phases.filter(({ status }) => status === "ok").length / run.phases.length,
			phases: run.phases,
			events: run.events.slice(-200),
		},
	});

/** What a scan of 40 made-up lights answers; `frame`: what each file's header says besides. */
export function scanResult(input: string, frame: object = { exposure_seconds: 5, gain: 60 }) {
	const frames = Array.from({ length: 40 }, (_, at) => ({ file_name: `light_5s_${at}.fits`, ...frame }));
	return {
		ok: true,
		input_path: input,
		frames_detected: 40,
		image_width: 1000,
		image_height: 500,
		color_mode: "OSC",
		bayer_pattern: "RGGB",
		frames,
		errors: [],
		warnings: [],
	};
}
