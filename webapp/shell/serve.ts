// The seam, for what serves the table: the page's own host.
import { defineRegistry, type FacetHost, type Self, type Watchable } from "@earendil-works/chord";
import type * as Pi from "../../shell/serve.ts";

/** The host itself, for work that outlives who asked for it. */
export const ServerRuntime = defineRegistry("web.runtime", { version: 1 }) as unknown as typeof Pi.ServerRuntime;

type Kind = { readonly contract: never; readonly states: readonly string[] };
type At = { readonly thing: string; readonly workspace: string; readonly caller: unknown; readonly self: Self };
type Made = Record<string, unknown>;

/** Serves the table: its states are given as functions, as a Pi asks for them only where they are read. */
function serve(host: FacetHost, Kind: Kind, { implement }: { readonly implement: (at: At) => Made }): void {
	const factory = (at: { readonly workspace: string; readonly thing: string }, caller: unknown, self: Self): Made => {
		const made = implement({ ...at, caller, self });
		const states = Kind.states.map((name) => {
			const source = (made[name] as () => Watchable<never>)();
			return [name, self.derive([source], ([value]) => value)] as const;
		});
		return { ...made, ...Object.fromEntries(states) };
	};
	host.serve(Kind.contract, factory as never);
}
export const thingServer = serve as unknown as typeof Pi.thingServer;
