// The seam, for both ends: Chord's words as they are, and names, kinds and stored values of this page's own.
import * as chord from "@earendil-works/chord";
import { BACKGROUND_CONTEXT as BACKGROUND } from "@earendil-works/chord/context";
import type * as Pi from "../../shell/objects.ts";
import { storedValue } from "../stored.ts";

export {
	arr,
	bool,
	bytes,
	forbidden,
	int,
	invalid,
	isChordError,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	str,
	union,
	uuidv7,
} from "@earendil-works/chord";
export type {
	Caller,
	Context,
	Ctx,
	FacetHost,
	IdOf,
	PiRoamPrincipal,
	Reference,
	Static,
} from "../../shell/objects.ts";

export const BACKGROUND_CONTEXT = BACKGROUND;
export const defineFacet = chord.defineFacet as typeof Pi.defineFacet;
export const WorkspaceId = chord.str() as unknown as typeof Pi.WorkspaceId;
export const PI_WORKSPACE = "" as typeof Pi.PI_WORKSPACE;
/** Where this page's objects live: in itself. */
export const Server = chord.hostKind("server") as unknown as typeof Pi.Server;
// Ranks of a Pi's roles: here nobody asks for one.
export const viewer = undefined as unknown as typeof Pi.viewer;
export const editor = undefined as unknown as typeof Pi.editor;
export const partyKey = (({ kind }: { readonly kind: string }) => kind) as unknown as typeof Pi.partyKey;

type Members = Readonly<Record<string, never>>;
type Kind = { readonly version: number; readonly state?: Members; readonly methods?: Members };

function named(name: string) {
	const id = (short: string) => `${name}.${short}`;
	return {
		name,
		id,
		view: id,
		route: id,
		local: (short: string, options: never) => chord.local(id(short), options),
		remote: (short: string, options: never) => chord.remote(id(short), options),
		// Kept for as long as the page lives: what lasts is a stored value.
		document: (short: string, options: Parameters<typeof chord.defineDocument>[1]) =>
			chord.defineDocument(id(short), { ...options, persist: false } as never),
		messages: (catalogs: never, short?: string) =>
			chord.defineMessages(short === undefined ? name : id(short), catalogs),
		thing: (short: string, { version, state = {}, methods = {} }: Kind) => ({
			name: id(short),
			states: Object.keys(state),
			contract: chord.remote(id(short), {
				version,
				params: { workspace: chord.str(), thing: chord.str() },
				hostAddress: () => chord.hostKind("server")() as never,
				state,
				methods,
			}),
		}),
		thingValue: (_kind: unknown, short: string, options: never) => storedValue(short, options),
	};
}
export const plugin = named as unknown as typeof Pi.plugin;
