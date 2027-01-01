// Where the page finds its backend. The page lies in a folder beside `api/`, `/ui/` or that of any other path.

/**
 * The backend as the core names it, in what it stores too. The same on every device, by whatever name each reaches it:
 * otherwise what one holds or started would be another backend's to the next.
 */
export const BACKEND = "http://localhost";

/** The folder the backend's `api/` lies in, ending with `/`. */
const ROOT = new URL("../", new URL(".", document.baseURI));

/** Where this page really asks for `url`. */
export function placed(url: URL): URL {
	if (url.host !== new URL(BACKEND).host) return url;
	const at = new URL(ROOT);
	at.pathname = ROOT.pathname + url.pathname.slice(1);
	at.search = url.search;
	return at;
}
export const socketAt = (url: URL): URL => {
	const at = placed(url);
	at.protocol = at.protocol === "https:" || at.protocol === "wss:" ? "wss:" : "ws:";
	return at;
};
/** An address of the backend's own, as the core has them. */
export const backendUrl = (path: string): URL => new URL(path, BACKEND);
