// The table on the server: its stored values, the feed they share, and the picture route.
import {
	type Caller,
	type Ctx,
	callerKeyOf,
	defineFacet,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { defaultAddress, readAddress } from "./backend/address.ts";
import { sameRun, TableKind } from "./contract.ts";
import { serveFeed } from "./feed-object.ts";
import { START_LAYOUT } from "./grid/geometry.ts";
import { messages } from "./messages.ts";
import { AddressValue, ChoiceValue, LayoutValue, TableFeed } from "./own.server.ts";
import { pictureUrl, servePictures } from "./picture-route.ts";

export default defineFacet((host) => {
	serveFeed(host);
	servePictures(host);
	thingServer(host, TableKind, {
		values: [AddressValue, LayoutValue, ChoiceValue],
		implement: ({ thing, workspace, caller, self }) => {
			const address = AddressValue.at(self, thing);
			const layout = LayoutValue.at(self, thing);
			const choice = ChoiceValue.at(self, thing);
			const feed = self.get(TableFeed, { table: thing });
			return {
				address: () => self.derive([address.value], ([set]) => set || (defaultAddress() ?? "")),
				layout: () => layout.value,
				choice: () => choice.value,
				connection: () => feed.connection,
				runs: () => feed.runs,
				monitor: () => feed.monitor,
				measures: () => feed.measures,
				comparison: () => feed.comparison,
				pictureUrl: ({ key }, ctx) => pictureUrl(workspace, thing, key, ctx),
				askAgain: (ctx) => feed.askAgain(ctx),
				move: async ({ tile, x, y }, ctx) => {
					await layout.update((now) => ({ ...now, [tile]: { ...now[tile], x, y } }), ctx);
					return null;
				},
				fold: async ({ tile, folded }, ctx) => {
					await layout.update((now) => ({ ...now, [tile]: { ...now[tile], folded } }), ctx);
					return null;
				},
				tidy: async (ctx) => {
					await layout.update(() => START_LAYOUT, ctx);
					return null;
				},
				watchRun: async ({ run }, ctx) => {
					if (run !== null) await feed.listed({ run }, ctx);
					await choice.update((now) => ({ ...now, watched: run }), ctx);
					return null;
				},
				compare: async ({ run, on }, ctx) => {
					// One that is gone from the list can still be taken out.
					if (on) await feed.listed({ run }, ctx);
					await choice.update((now) => {
						const others = now.compared.filter((one) => !sameRun(one, run));
						return { ...now, compared: on ? [...others, run].slice(-2) : others };
					}, ctx);
					return null;
				},
				setAddress: async ({ address: typed }, ctx) => {
					await checkOwner(caller, ctx);
					// Empty: none of its own, so the default one.
					const own = typed.trim() === "" ? "" : readAddress(typed);
					if (own === undefined) {
						throw invalid("args", "tile-compile: the address is no plain http or https origin", {
							message: messages.message("badAddress"),
						});
					}
					// The runs chosen are the other backend's.
					if ((own || defaultAddress()) !== (address.value.value || defaultAddress())) {
						await choice.update(() => ({ watched: null, compared: [] }), ctx);
					}
					await address.update(() => own, ctx);
					return null;
				},
			};
		},
	});
});

/**
 * Refuses a caller who isn't an owner of the Pi. The server calls the address from its own machine, so choosing it is no
 * right of a place: whoever makes a session or a table is an Admin there.
 */
async function checkOwner(caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	if (caller.kind === "person") {
		const access = await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) });
		if (access.owner.value) return;
	}
	throw forbidden("tile-compile: only an owner of the Pi may set the backend's address", {
		message: messages.message("onlyOwner"),
	});
}
