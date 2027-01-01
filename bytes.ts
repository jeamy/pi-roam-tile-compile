// Bytes and text, in a browser as in Node.

const encoder = new TextEncoder();
/** How long `text` is in UTF-8. */
export const utf8Length = (text: string): number => encoder.encode(text).byteLength;

/** `text` in UTF-8, in the base64 of addresses. */
export function base64url(text: string): string {
	const bytes = Array.from(encoder.encode(text), (byte) => String.fromCharCode(byte)).join("");
	return btoa(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** What `text` holds in base64, undefined when it is none. */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> | undefined {
	try {
		return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
	} catch {
		return undefined;
	}
}

/** `chunks` in one piece. */
export function joined(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	const all = new Uint8Array(chunks.reduce((size, { byteLength }) => size + byteLength, 0));
	let at = 0;
	for (const chunk of chunks) {
		all.set(chunk, at);
		at += chunk.byteLength;
	}
	return all;
}

export function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let at = 0; at < bytes.length; at += 32_768) binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
	return btoa(binary);
}
