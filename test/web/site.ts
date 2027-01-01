// The web page as its backend serves it: the built folder below a path, the made-up backend behind it, and in between
// what the web interface needs of a newer one: shared values with versions, orders carried out once, and news of both
// (`docs/api/v4_state_orders_de.md` of tile_compile).

import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { connect } from "node:net";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type WebSocket, WebSocketServer } from "ws";
import type { FakeBackend } from "../fake-backend.ts";

const DIST = fileURLToPath(new URL("../../dist/web/", import.meta.url));
const MIME: Readonly<Record<string, string>> = {
	...{ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" },
	...{ ".png": "image/png", ".webmanifest": "application/manifest+json" },
};
type Body = Record<string, unknown>;
type Order = {
	readonly order_id: string;
	state: "running" | "done" | "refused" | "unclear" | "released";
	readonly path: string;
	readonly text: string;
	readonly claims: readonly string[];
	readonly subject: Body;
	readonly created_at: string;
	result?: { readonly status: number; readonly body: Body };
};

export class Site {
	/** What the backend says it can do besides. */
	features = ["state_v4", "orders", "ws_ui_events", "ui_v4"];
	ownMachine = true;
	readonly values = new Map<string, { version: number; value: unknown }>();
	readonly orders = new Map<string, Order>();
	/** What came with an order number and was carried out, by its path. */
	readonly carried: string[] = [];
	/** All but GET, as `METHOD /path`. */
	readonly written: string[] = [];
	/** What is made of an order's answer: it gets lost, once or for good, or the backend ends before it. */
	onOrder: (path: string) => "answer" | "lose" | "end" = () => "answer";
	/** What an order waits for before it is carried out. */
	hold: (path: string) => Promise<void> | undefined = () => undefined;
	/** Whether the sign of life goes out. */
	beats = true;
	/** The connections that are open and carry nothing any more, as those of a device that slept. */
	readonly dead = new Set<WebSocket>();
	/** Lets all connections there are go dead without a word. */
	silence(): void {
		for (const line of this.#listening) this.dead.add(line);
	}
	/** No news of a change goes out; what is asked for is answered. */
	isSilent = false;
	/** Changes with every start. */
	id = "first";
	readonly #events: Body[] = [];
	readonly #listening = new Set<WebSocket>();
	#version = 1000;
	#server: Server | undefined;
	#beat: ReturnType<typeof setInterval> | undefined;
	readonly #behind: FakeBackend;
	readonly #below: string;
	port = 0;

	constructor(behind: FakeBackend, below = "/") {
		this.#behind = behind;
		this.#below = below;
	}
	static async start(behind: FakeBackend, below = "/"): Promise<Site> {
		const site = new Site(behind, below);
		await site.up();
		return site;
	}
	get address(): string {
		return `http://127.0.0.1:${this.port}${this.#below}ui/`;
	}

	async up(): Promise<void> {
		const server = createServer((request, response) => {
			this.#answer(request, response).catch((error: unknown) => {
				response.writeHead(500).end(String(error));
			});
		});
		const system = new WebSocketServer({ noServer: true });
		server.on("upgrade", (request, socket, head) => {
			const path = request.url!.slice(this.#below.length - 1);
			if (path.startsWith("/api/ws/system")) {
				system.handleUpgrade(request, socket, head, (line) => this.#listen(line, new URL(path, "http://x")));
				return;
			}
			const through = connect(this.#behind.port, "127.0.0.1", () => {
				const headers = Object.entries(request.headers).map(([name, value]) => `${name}: ${value}`);
				through.write(`GET ${path} HTTP/1.1\r\n${headers.join("\r\n")}\r\n\r\n`);
				through.write(head);
				through.pipe(socket).pipe(through);
			});
			through.on("error", () => socket.destroy());
			socket.on("error", () => through.destroy());
		});
		await new Promise<void>((resolve) => server.listen(this.port, "127.0.0.1", resolve));
		const address = server.address();
		if (address !== null && typeof address === "object") this.port = address.port;
		this.#server = server;
		this.#beat = setInterval(() => this.#tellAll(this.#heartbeat()), 1000);
	}
	async down(): Promise<void> {
		clearInterval(this.#beat);
		for (const line of this.#listening) line.terminate();
		this.#server?.closeAllConnections();
		await new Promise<void>((resolve) => {
			if (this.#server === undefined) resolve();
			else this.#server.close(() => resolve());
		});
		this.#server = undefined;
	}
	/** Ends and starts anew, as far as orders and news go: what ran is unclear. */
	restart(id: string): void {
		this.id = id;
		this.#events.length = 0;
		for (const order of this.orders.values()) if (order.state === "running") order.state = "unclear";
		for (const line of this.#listening) line.terminate();
	}

	#heartbeat = (): Body => ({
		type: "system_heartbeat",
		status: "ok",
		latest_seq: this.#events.length,
		backend_id: this.id,
	});
	#tellAll(told: Body): void {
		if (told.type === "system_heartbeat" ? !this.beats : this.isSilent) return;
		for (const line of this.#listening) if (!this.dead.has(line)) line.send(JSON.stringify(told));
	}
	#listen(line: WebSocket, url: URL): void {
		this.#listening.add(line);
		line.on("close", () => this.#listening.delete(line));
		if (this.beats) line.send(JSON.stringify(this.#heartbeat()));
		for (const event of this.#events.slice(Number(url.searchParams.get("after_seq")))) {
			line.send(JSON.stringify(event));
		}
	}
	#event(event: string, payload: Body): void {
		const told = { type: "ui_event", seq: this.#events.length + 1, event, payload };
		this.#events.push(told);
		this.#tellAll(told);
	}
	/** Sets a value as another page would. */
	set(name: string, value: unknown): void {
		const version = ++this.#version;
		if (value === null) this.values.delete(name);
		else this.values.set(name, { version, value });
		this.#event("app.state_v4.changed", { name, version: value === null ? 0 : version, by: "" });
	}
	#one(name: string): Body {
		return { name, version: 0, value: null, ...this.values.get(name) };
	}
	#orderChanged({ order_id, state, path }: Order): void {
		this.#event("order.changed", { order_id, state, path, by: "" });
	}

	async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
		const say = (status: number, body: Body) => {
			response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
		};
		const no = (status: number, code: string, details: Body = {}) =>
			say(status, { error: { code, message: `made up: ${code}`, details } });
		const method = request.method!;
		if (!request.url!.startsWith(this.#below)) return no(404, "NOT_FOUND");
		const url = new URL(request.url!.slice(this.#below.length - 1), "http://x");
		const { pathname } = url;
		if (method === "GET" && /^\/v4(\/|$)/.test(pathname)) {
			// Where it was before: a page kept from then still comes here.
			const to = `${this.#below}ui/${pathname.slice("/v4/".length)}${url.search}`;
			return void response.writeHead(302, { Location: to }).end();
		}
		// The help texts there are the backend's own.
		if (method === "GET" && pathname.startsWith("/ui/") && !pathname.startsWith("/ui/i18n/")) {
			const file = pathname.slice("/ui/".length) || "index.html";
			const bytes = await readFile(join(DIST, file)).catch(() => undefined);
			if (bytes === undefined) return no(404, "NOT_FOUND");
			response.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "text/plain" }).end(bytes);
			return;
		}
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const text = Buffer.concat(chunks).toString();
		if (method !== "GET") this.written.push(`${method} ${pathname}`);
		if (pathname === "/api/app/constants") {
			const { body } = await this.#ask(method, url, text);
			return say(200, { ...body, api_features: this.features, own_machine: this.ownMachine });
		}
		if (this.features.includes("state_v4") && pathname.startsWith("/api/app/state/v4")) {
			const name = pathname.split("/")[5];
			if (name === undefined) {
				const values = Object.fromEntries([...this.values.keys()].map((one) => [one, this.#one(one)]));
				return say(200, { values, latest_seq: this.#events.length, backend_id: this.id });
			}
			if (method === "GET") return say(200, this.#one(name));
			const { base_version, value } = JSON.parse(text) as Body;
			const now = this.#one(name);
			if (JSON.stringify(now.value) === JSON.stringify(value)) return say(200, { ...now, unchanged: true });
			if (now.version !== base_version) return no(409, "STATE_CONFLICT", { current: now });
			this.set(name, value);
			return say(200, { ...this.#one(name), unchanged: false });
		}
		if (this.features.includes("orders") && pathname.startsWith("/api/orders")) {
			const [, , , id, release] = pathname.split("/");
			if (id === undefined) {
				const open = [...this.orders.values()].filter(({ state }) => state === "unclear" || state === "running");
				return say(200, { items: open, open: open.length });
			}
			const order = this.orders.get(id);
			if (order === undefined) return no(404, "ORDER_NOT_FOUND");
			if (release === "release") {
				if (order.state !== "unclear") return no(409, "ORDER_NOT_UNCLEAR");
				order.state = "released";
				this.#orderChanged(order);
			}
			return say(200, order);
		}
		const body = text === "" ? undefined : (JSON.parse(text) as Body);
		if (body?.order_id !== undefined) return this.#order(url, body, { response, say, no });
		const passed = await this.#ask(method, url, text);
		if (passed.status === 0) return void response.destroy();
		const told = passed.preview === null ? {} : { "X-Preview": passed.preview };
		response.writeHead(passed.status, { "Content-Type": passed.type, ...told }).end(passed.bytes);
	}

	async #order(
		url: URL,
		{ order_id, order_by: _by, expected = {}, claims = [], ...rest }: Body,
		to: {
			readonly response: ServerResponse;
			readonly say: (status: number, body: Body) => void;
			readonly no: (status: number, code: string, details?: Body) => void;
		},
	): Promise<void> {
		const { say, no, response } = to;
		const id = String(order_id);
		const text = JSON.stringify([url.pathname, rest, expected, claims]);
		const known = this.orders.get(id);
		if (known !== undefined) {
			if (known.text !== text) return no(409, "ORDER_MISMATCH");
			if (known.result === undefined) return no(409, `ORDER_${known.state.toUpperCase()}`);
			return say(known.result.status, { ...known.result.body, order_id, order_state: known.state, replayed: true });
		}
		for (const claim of claims as string[]) {
			const open = [...this.orders.values()].some(
				(one) => (one.state === "running" || one.state === "unclear") && one.claims.includes(claim),
			);
			if (open) return no(409, "ORDER_CLAIMED");
		}
		const changed = Object.entries(expected as Body).filter(([name, version]) => this.#one(name).version !== version);
		if (changed.length > 0) return no(409, "PLAN_CHANGED");
		const order: Order = {
			...{ order_id: id, state: "running", path: url.pathname, text, claims: claims as string[] },
			...{ subject: {}, created_at: new Date().toISOString() },
		};
		this.orders.set(id, order);
		this.#orderChanged(order);
		await this.hold(url.pathname);
		this.carried.push(url.pathname);
		const { status, body } = await this.#ask("POST", url, JSON.stringify(rest));
		const fate = this.onOrder(url.pathname);
		if (fate === "end") {
			order.state = "unclear";
			return void response.destroy();
		}
		order.state = status >= 500 || status === 0 ? "unclear" : status >= 400 || body.ok === false ? "refused" : "done";
		order.result = { status, body };
		if (order.state === "done") {
			for (const claim of order.claims) {
				const value = this.values.get(claim);
				if (value !== undefined) this.set(claim, value.value);
			}
		}
		this.#orderChanged(order);
		if (fate === "lose") return void response.destroy();
		say(status || 500, { ...body, order_id, order_state: order.state, replayed: false });
	}

	async #ask(method: string, url: URL, text: string) {
		try {
			const answer = await fetch(new URL(url.pathname + url.search, this.#behind.address), {
				method,
				...(text === "" ? {} : { body: text, headers: { "Content-Type": "application/json" } }),
			});
			const bytes = Buffer.from(await answer.arrayBuffer());
			let body: Body = {};
			try {
				body = JSON.parse(bytes.toString()) as Body;
			} catch {
				// A picture, or nothing.
			}
			const { status, headers } = answer;
			const type = headers.get("Content-Type") ?? "text/plain";
			return { status, type, preview: headers.get("X-Preview"), bytes, body };
		} catch {
			return { status: 0, type: "", preview: null, bytes: Buffer.of(), body: {} as Body };
		}
	}
}
