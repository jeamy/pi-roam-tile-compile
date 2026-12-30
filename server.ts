// The table on the server: its stored values, the feed they share, and the picture route.
import {
	type Ctx,
	defineFacet,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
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
		implement: ({ thing, workspace, self }) => {
			const address = AddressValue.at(self, thing);
			const layout = LayoutValue.at(self, thing);
			const choice = ChoiceValue.at(self, thing);
			const feed = self.get(TableFeed, { table: thing });
			return {
				address: () => self.derive([address.value], ([set]) => set || defaultAddress()),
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
					await checkAdmin(workspace, ctx);
					const read = readAddress(typed);
					if (read === undefined) {
						throw invalid("args", "tile-compile: the address is no plain http or https origin", {
							message: messages.message("badAddress"),
						});
					}
					// The runs chosen are the other backend's.
					if (read !== (address.value.value || defaultAddress())) {
						await choice.update(() => ({ watched: null, compared: [] }), ctx);
					}
					await address.update(() => read, ctx);
					return null;
				},
			};
		},
	});
});

/**
 * Refuses a caller who isn't an Admin of the place. Whoever makes a table is its Admin, and an Editor may make one: that
 * alone must not let them choose which address the Pi's server calls.
 */
async function checkAdmin(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const place = await ctx.get(Workspace, { workspace });
	try {
		// Share is the place's Admins'.
		if (place.setRole !== undefined) return;
	} finally {
		place.release();
	}
	throw forbidden("tile-compile: only an Admin of the place may set the backend's address", {
		message: messages.message("onlyAdmin"),
	});
}
