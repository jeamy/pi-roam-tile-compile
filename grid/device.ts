// What kind of page the canvas is on. What is asked is what a person works with, not how wide a pane happens to be: a
// narrow window on a desktop keeps the desktop's arrangement.
import { useSyncExternalStore } from "react";
import type { Device } from "../contract.ts";

const SIDEWAYS = "(pointer: coarse) and (height < 500px) and (orientation: landscape)";
/** Pi's own border of a phone's page. */
const PHONE = "(width < 48rem)";
const TABLET = "(pointer: coarse) and (width < 1400px)";

const isNow = (query: string) => matchMedia(query).matches;
const device = (): Device =>
	isNow(SIDEWAYS) ? "sideways" : isNow(PHONE) ? "phone" : isNow(TABLET) ? "tablet" : "desktop";

function subscribe(changed: () => void): () => void {
	const lists = [SIDEWAYS, PHONE, TABLET].map((query) => matchMedia(query));
	for (const list of lists) list.addEventListener("change", changed);
	return () => {
		for (const list of lists) list.removeEventListener("change", changed);
	};
}

/** The kind of page this is now, following it as a tablet is turned. */
export const useDevice = (): Device => useSyncExternalStore(subscribe, device);
