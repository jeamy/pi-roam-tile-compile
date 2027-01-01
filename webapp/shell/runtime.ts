// The seam, for what Node and a browser do differently: hashes and WebSockets.
import { sha1 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type * as Pi from "../../shell/runtime.ts";
import { backend } from "../backend.ts";
import { socketAt } from "../place.ts";

/**
 * A phone or a tablet takes the pictures smaller, each by itself: as large as its screen shows them, or the next of the
 * backend's sizes. At a desk they are whole.
 */
export const PICTURE_EDGE: typeof Pi.PICTURE_EDGE = !matchMedia("(pointer: coarse)").matches
	? 0
	: Math.max(screen.width, screen.height) * devicePixelRatio <= 960
		? 960
		: 1600;

const encoder = new TextEncoder();
const HASHES = { sha1, sha256 } as const;

class Hash {
	readonly #hash: ReturnType<typeof sha256.create>;
	constructor(name: string) {
		// Cast: a name of `HASHES`, or the call below fails.
		const made = HASHES[name as keyof typeof HASHES];
		if (made === undefined) throw new Error(`no hash ${name}`);
		this.#hash = made.create() as ReturnType<typeof sha256.create>;
	}
	update(data: string | Uint8Array): this {
		this.#hash.update(typeof data === "string" ? encoder.encode(data) : data);
		return this;
	}
	digest(as: "hex" | "base64url"): string {
		const bytes = Array.from(this.#hash.digest());
		if (as === "hex") return bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
		const text = btoa(String.fromCharCode(...bytes));
		return text.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
	}
}
export const createHash = ((name: string) => new Hash(name)) as unknown as typeof Pi.createHash;

type Listener = (told?: unknown) => void;
/**
 * A WebSocket as the core uses Node's. A browser can't ping: the backend's sign of life on the system's socket answers in
 * its place, as both go the same way.
 */
class Socket {
	static readonly OPEN = 1;
	readonly #socket: globalThis.WebSocket;
	readonly #heard = new Map<string, Set<Listener>>();
	readonly #late: ReturnType<typeof setTimeout>;

	constructor(url: URL | string, options: { readonly maxPayload?: number; readonly handshakeTimeout?: number } = {}) {
		const { maxPayload = Number.POSITIVE_INFINITY, handshakeTimeout = 10_000 } = options;
		const socket = new globalThis.WebSocket(socketAt(new URL(url)));
		this.#socket = socket;
		this.#late = setTimeout(() => this.terminate(), handshakeTimeout);
		socket.onopen = () => {
			clearTimeout(this.#late);
			this.#tell("open");
		};
		socket.onmessage = ({ data }) => {
			if (typeof data === "string" && data.length > maxPayload) {
				this.#tell("error", Object.assign(new Error("too large"), { code: "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH" }));
				this.terminate();
			} else this.#tell("message", data);
		};
		socket.onerror = () => this.#tell("error", new Error("the connection failed"));
		socket.onclose = () => {
			clearTimeout(this.#late);
			this.#tell("close");
		};
	}
	get readyState(): number {
		return this.#socket.readyState;
	}
	on(event: string, listener: Listener): this {
		const all = this.#heard.get(event) ?? new Set();
		this.#heard.set(event, all.add(listener));
		return this;
	}
	once(event: string, listener: Listener): this {
		const first: Listener = (told) => {
			this.#heard.get(event)?.delete(first);
			listener(told);
		};
		return this.on(event, first);
	}
	send(data: string): void {
		this.#socket.send(data);
	}
	ping(): void {
		if (backend.isAlive) queueMicrotask(() => this.#tell("pong"));
	}
	close(): void {
		this.#socket.close();
	}
	terminate(): void {
		this.#socket.close();
	}
	#tell(event: string, told?: unknown): void {
		for (const listener of [...(this.#heard.get(event) ?? [])]) listener(told);
	}
}
export const WebSocket = Socket as unknown as typeof Pi.WebSocket;
