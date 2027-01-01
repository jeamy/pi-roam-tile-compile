// The seam, for how the backend is asked. In a Pi the plugin's server asks it, as it is.

/** Sends the request `init` to `url`; with `post` as a `POST` of it. Nothing is ever sent twice. */
export const request = (url: URL, init: RequestInit, post?: Readonly<Record<string, unknown>>): Promise<Response> =>
	fetch(
		url,
		post === undefined
			? init
			: { ...init, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(post) },
	);
