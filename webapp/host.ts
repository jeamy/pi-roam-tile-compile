// The page's own host: the plugin's server objects run in it, as they do in a Pi's server.
import {
	createHost,
	defineFacet,
	followActiveLanguage,
	type Host,
	LocaleChoice,
	type Principal,
	Translations,
	translationsFacet,
} from "@earendil-works/chord";
import serveTable from "../server.ts";
import { BACKGROUND_CONTEXT, Server } from "./shell/objects.ts";
import { ServerRuntime } from "./shell/serve.ts";
import { words } from "./words.ts";

const LANGUAGE = "tile-compile.language";
/** The language chosen in this browser, if one was: else it is the browser's. */
const chooseLanguage = defineFacet((host) => {
	host.serve(LocaleChoice, (_params, _principal, self) => {
		const pick = self.writable<string | null>(localStorage.getItem(LANGUAGE));
		return {
			pick: self.derive([pick], ([value]) => value),
			choose: async (locale) => {
				if (locale === null) localStorage.removeItem(LANGUAGE);
				else localStorage.setItem(LANGUAGE, locale);
				pick.set(locale);
				return null;
			},
		};
	});
});

export async function startHost(): Promise<Host> {
	const host: Host = createHost<Principal>({
		address: Server() as never,
		principal: { kind: "person" },
		onError: (error) => console.error("tile-compile", error),
	});
	const runtime = defineFacet((facet) => {
		facet.serve(ServerRuntime as never, { compose: () => ({ host }) } as never);
	});
	// The words are the facet's own: the namespaces are the plugin's.
	const say = defineFacet((_host, self) => self.contribute(Translations, words));
	const facet = (plugin: string, facet: unknown) => ({ name: plugin, plugin, facet: facet as never });
	const { failed } = await host.load(
		[
			facet("web.runtime", runtime),
			facet("chord.translations", translationsFacet()),
			facet("chord.locale", chooseLanguage),
			facet("jeamy.tile-compile.words", say),
			facet("jeamy.tile-compile", serveTable),
		],
		BACKGROUND_CONTEXT,
	);
	if (failed.length > 0) throw new Error(`parts of the page did not load: ${JSON.stringify(failed)}`);
	const follower = await followActiveLanguage(
		host,
		navigator.languages,
		({ locale, dir }) => {
			document.documentElement.lang = locale;
			document.documentElement.dir = dir;
		},
		(report) => console.warn("tile-compile", report),
		BACKGROUND_CONTEXT,
	);
	addEventListener("languagechange", () => follower.setDevice(navigator.languages));
	return host;
}
