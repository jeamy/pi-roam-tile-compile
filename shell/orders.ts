// The seam, for what starts or ends a computation: where its hold is kept, and what the backend is told of it. In a Pi the
// plugin's server keeps the holds for everyone, and what is sent says nothing of them.
import type { Context, FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Held, type Hold, Holds } from "../holds.ts";
import { tileCompilePlugin } from "../plugin.ts";

export { type Hold, Holds, inTurn, keeperOf, LOST_MS } from "../holds.ts";

/** What goes with the request that `what` is held for. */
export const claimOf = (_what: string): Readonly<Record<string, unknown>> => ({});

/** What is held, by a run's folder or `startOf`: one stored value of the whole Pi. */
const Kept = tileCompilePlugin.document("holds", {
	schema: Held,
	version: 1,
	persist: true,
	initial: () => ({}),
	checkpointWhen: () => true,
});

export function serveHolds(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Holds, (_params, self) => {
		const kept = self.document(Kept);
		const change = (ctx: Context, act: (held: Record<string, Hold>) => void) =>
			self.tx(async (tx) => {
				act(await tx.draft(kept));
				return null;
			}, ctx);
		return {
			all: (ctx) =>
				self.tx(async (tx) => JSON.parse(JSON.stringify(await tx.draft(kept))) as Record<string, Hold>, ctx),
			mark: ({ what, address, at, run, computes }, ctx) =>
				change(ctx, (held) => {
					held[what] = { address, at, lostAt: "", run, computes };
				}),
			lose: ({ what, when }, ctx) =>
				change(ctx, (held) => {
					const one = held[what];
					if (one === undefined || (one.lostAt !== "" && when === "")) return;
					held[what] = { ...one, lostAt: when || new Date().toISOString() };
				}),
			close: ({ what, at }, ctx) =>
				change(ctx, (held) => {
					if (at === "" || held[what]?.at === at) delete held[what];
				}),
		};
	});
}
