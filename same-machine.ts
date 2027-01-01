/** Whether an address names the very machine it is asked from: a loopback name or address. */
export const isLoopback = (host: string): boolean => /^(localhost|127(\.\d+){3}|\[?::1\]?)$/i.test(host);

/** Whether the backend at `address` is on the machine this is asked on. */
export function isLoopbackAddress(address: string): boolean {
	try {
		return isLoopback(new URL(address).hostname);
	} catch {
		return false;
	}
}
