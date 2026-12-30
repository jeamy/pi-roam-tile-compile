// A made-up tile_compile backend: the calls the plugin reads and the run's WebSocket, over runs invented here. It can go
// away and come back on its port, and it writes down every request.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { CONFIG, DEFAULTS, HELP, PRESET, SCHEMA, sha } from "./fake-config.ts";
import { framesFiles, type Night } from "./fake-frames.ts";

export type FakePhase = { phase: string; status: string; pct: number; duration_s?: number };
export type FakeRun = {
	id: string;
	dir: string;
	status: string;
	/** What the list says instead: it reads the log alone, so it takes a run that died for one that goes on. */
	listed?: string;
	modified: string;
	phases: FakePhase[];
	current: string | null;
	/** Why it failed, as the status tells it. */
	error?: string;
	/** The log; a text is a line as it is. */
	events: (object | string)[];
	files: Record<string, unknown>;
	config: string;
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
		"outputs/stacked_rgb.fits": "fits",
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
	started_at?: string;
	ended_at?: string;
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
	readonly jobs = new Map<string, FakeJob>();
	/** What was asked of it, the first with the number 1. */
	readonly uiEvents: { event: string; ts: string; run_id?: string; job_id?: string; payload: object }[] = [];
	/** Every POST with its body. */
	readonly posts: { path: string; body: Record<string, unknown> }[] = [];
	folders: Record<string, { name: string; type: "dir" | "file" }[]> = {
		"/made-up": [
			{ name: "lights", type: "dir" },
			{ name: "darks", type: "dir" },
		],
		"/made-up/darks": [{ name: "dark_exp_5.0_gain_60.fits", type: "file" }],
	};
	runs: FakeRun[] = [];
	/** Every request as `GET /path?query`, `WS /path` for a WebSocket. */
	readonly asked: string[] = [];
	/** Answers in the place of the usual ones, by the path's end (`/api/runs`, `/logs`). */
	readonly instead = new Map<string, Answer>();
	/** What an answer for a path waits for, if anything. */
	hold: (path: string) => Promise<void> | undefined = () => undefined;
	picture = PNG;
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
			if (config === undefined) return { value: { error: true, code: "PATH_NOT_ALLOWED" }, code: 403 };
			return {
				value: {
					config,
					source: path ?? "/made-up/an_invented_folder_with_a_long_name_that_goes_on_and_on/config.yaml",
					source_sha256: sha(config),
				},
			};
		}
		if (pathname === "/api/config/presets") {
			return { value: { items: [{ name: "wide.yaml", path: "/made-up/presets/wide.yaml", is_dir: false }] } };
		}
		if (pathname.startsWith("/ui/i18n/"))
			return this.help === undefined ? { value: {}, code: 404 } : { value: this.help };
		if (pathname === "/api/fs/roots") return { value: { items: ["/made-up"] } };
		if (pathname === "/api/fs/list") {
			const items = this.folders[path ?? ""];
			if (items === undefined) return { value: { error: true, code: "PATH_NOT_ALLOWED" }, code: 403 };
			const shown = items.filter(({ type }) => type === "dir" || searchParams.has("include_files"));
			const parent = path === "/made-up" ? "/" : "/made-up";
			const listed = shown.map(({ name, type }) => ({ name, type, path: `${path}/${name}` }));
			return { value: { path, parent, parent_allowed: path !== "/made-up", items: listed } };
		}
		if (pathname === "/api/app/ui-events") {
			const [after, limit] = ["after_seq", "limit"].map((name) => Number(searchParams.get(name))) as [
				number,
				number,
			];
			const items = this.uiEvents.map((event, at) => ({ seq: at + 1, source: "made up", ...event }));
			return { value: { items: items.slice(after, after + limit), latest_seq: items.length } };
		}
		if (pathname === "/api/jobs") {
			const items = [...this.jobs].map(([id, job]) => ({ job_id: id, ...job })).reverse();
			return { value: { items: items.slice(0, Number(searchParams.get("limit"))) } };
		}
		const job = /^\/api\/jobs\/(.+)$/.exec(pathname)?.[1];
		if (job === undefined) return undefined;
		const found = this.jobs.get(job);
		return found === undefined ? { value: { code: "NOT_FOUND" }, code: 404 } : { value: { job_id: job, ...found } };
	}

	async #post(
		path: string,
		body: Record<string, unknown>,
		json: (value: unknown, code?: number) => unknown,
		response: ServerResponse,
	): Promise<unknown> {
		if (path === "/api/config/validate") return json(this.check);
		if (path === "/api/config/save") {
			if (this.onSave === "lose") return response.destroy();
			if (this.onSave === "refuse")
				return json({ error: true, code: "PATH_NOT_ALLOWED", message: "invented no" }, 403);
			if (body.expected_source_sha256 !== sha(this.config)) {
				return json({ error: true, code: "CONFIG_SOURCE_CHANGED", message: "config changed" }, 409);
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
		if (path === "/api/scan") {
			const id = `job_${this.jobs.size + 1}`;
			const input = body.input_dir;
			this.jobs.set(id, { type: "scan", state: "running", data: { input_path: input } });
			return json({ job_id: id, state: "running" });
		}
		return json({ error: "no such call" }, 404);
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
		if (request.method === "POST") {
			const chunks: Buffer[] = [];
			for await (const chunk of request) chunks.push(chunk as Buffer);
			const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
			this.posts.push({ path: url.pathname, body });
			return this.#post(url.pathname, body, json, response);
		}
		const other = this.#desk(url);
		if (other !== undefined) return json(other.value, other.code);
		if (url.pathname === "/api/runs") {
			const items = this.runs.map(({ id, dir, status, listed = status, modified }) => ({
				run_id: id,
				name: id,
				path: dir,
				status: listed,
				modified,
			}));
			return json({ items, total: items.length });
		}
		const run = this.#runOf(request.url!);
		if (run === undefined) return json({ error: "no such run" }, 404);
		const path = url.searchParams.get("path") ?? "";
		if (url.pathname.endsWith("/logs")) {
			const [head, tail] = ["head", "tail"].map((end) => Number(url.searchParams.get(end) ?? 0));
			const events = head ? run.events.slice(0, head) : run.events.slice(-(tail || 250));
			return json({ lines: events.map((event) => (typeof event === "string" ? event : JSON.stringify(event))) });
		}
		if (url.pathname.includes("/artifacts/raw/")) {
			const raw = run.files[decodeURIComponent(url.pathname.split("/artifacts/raw/")[1]!)];
			if (typeof raw !== "string") return json({ error: "none" }, 400);
			response.writeHead(200, { "Content-Type": "text/html" });
			return response.end(raw);
		}
		if (url.pathname.endsWith("/artifacts")) {
			return json({ items: Object.keys(run.files).map((name) => ({ path: name, size: 10 })) });
		}
		if (url.pathname.endsWith("/config")) return json({ config: run.config });
		if (url.pathname.endsWith("/artifacts/view")) {
			const file = run.files[path];
			return file === undefined ? json({ error: "none" }, 400) : json({ json: file, is_json: true, text: "" });
		}
		if (url.pathname.endsWith("/image-preview")) {
			response.writeHead(200, { "Content-Type": "image/png" });
			return response.end(this.picture);
		}
		return json({ error: "no such call" }, 404);
	}
}

const status = (run: FakeRun) =>
	JSON.stringify({
		type: "run_status",
		run_id: run.id,
		state: run.status,
		payload: {
			run_dir: run.dir,
			status: run.status,
			current_phase: run.current,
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
