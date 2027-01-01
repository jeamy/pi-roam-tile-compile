// What this device keeps for itself: the language and the look, each as the browser has it until somebody chose.

const LANGUAGE = "tile-compile.language";
/** Read by `index.html` too. */
const LOOK = "tile-compile.look";

/** `""`: as the device has it. */
export type Look = "" | "light" | "dark";

const read = (key: string): string => {
	try {
		return localStorage.getItem(key) ?? "";
	} catch {
		return "";
	}
};
function write(key: string, value: string): void {
	try {
		if (value === "") localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// A browser that keeps nothing: it holds as long as the page does.
	}
}

export const languageKept = (): string | null => read(LANGUAGE) || null;
export const keepLanguage = (locale: string | null): void => write(LANGUAGE, locale ?? "");

/** As the page shows it now: `index.html` puts what was kept there before anything is drawn. */
export const lookNow = (): Look => (document.documentElement.dataset.colorScheme ?? "") as Look;
export function chooseLook(look: Look): void {
	write(LOOK, look);
	if (look === "") delete document.documentElement.dataset.colorScheme;
	else document.documentElement.dataset.colorScheme = look;
}
