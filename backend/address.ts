// The backend's address: where it is by default, and what an address may be.

import { addressGiven } from "../shell/address.ts";

const FALLBACK = "http://127.0.0.1:8080";

/**
 * The address of every table without one of its own: `TILE_COMPILE_ADDRESS` of the Pi's process, else the backend's own
 * default; undefined when that variable holds no address: calling another one instead would hide the mistake.
 */
export function defaultAddress(): string | undefined {
	const set = addressGiven();
	return set === "" ? FALLBACK : readAddress(set);
}

/** Whether `address`, an origin, is on the very machine that asks: what is sent there goes over no network. */
export const isLocal = (address: string): boolean =>
	["localhost", "127.0.0.1", "[::1]"].includes(new URL(address).hostname);

/** `text` as an origin (`http://host:port`), undefined for anything else: no sign-in, path or query. */
export function readAddress(text: string): string | undefined {
	let url: URL;
	try {
		url = new URL(text.trim());
	} catch {
		return undefined;
	}
	const plain =
		url.pathname === "/" && url.search === "" && url.hash === "" && url.username === "" && url.password === "";
	return plain && (url.protocol === "http:" || url.protocol === "https:") ? url.origin : undefined;
}
