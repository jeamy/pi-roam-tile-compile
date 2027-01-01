// When somebody comes back to the page: a phone puts a page to sleep with the screen, and neither its connections nor its
// clocks go on meanwhile.

/** Away for less than this the page went on. */
const AWAY_MS = 5000;

/**
 * Calls `back` as the page is seen again after a while, comes back from the browser's history, or the network does.
 * `isLost`: its connections are gone for sure.
 */
export function onReturn(back: (isLost: boolean) => void): void {
	let left = Date.now();
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") left = Date.now();
		else if (Date.now() - left >= AWAY_MS) back(false);
	});
	addEventListener("pageshow", ({ persisted }) => {
		if (persisted) back(true);
	});
	addEventListener("online", () => back(true));
}
