// The table on the server: its stored values, the feed they share, and the picture route.
import {
	type Caller,
	type Ctx,
	callerKeyOf,
	defineFacet,
	forbidden,
	invalid,
	isChordError,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	uuidv7,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { defaultAddress, readAddress } from "./backend/address.ts";
import { sameRun, TableKind } from "./contract.ts";
import { serveDesk } from "./desk-object.ts";
import { serveFeed } from "./feed-object.ts";
import { fileUrl, serveFiles } from "./file-routes.ts";
import { START_LAYOUT } from "./grid/geometry.ts";
import { messages } from "./messages.ts";
import {
	AddressValue,
	ChoiceValue,
	DraftValue,
	LayoutValue,
	LightsValue,
	NO_SCAN,
	ScanValue,
	TableDesk,
	TableFeed,
} from "./own.server.ts";

export default defineFacet((host) => {
	serveFeed(host);
	serveDesk(host);
	serveFiles(host);
	thingServer(host, TableKind, {
		values: [AddressValue, LayoutValue, ChoiceValue, DraftValue, LightsValue, ScanValue],
		implement: ({ thing, workspace, caller, self }) => {
			const address = AddressValue.at(self, thing);
			const layout = LayoutValue.at(self, thing);
			const choice = ChoiceValue.at(self, thing);
			const lights = LightsValue.at(self, thing);
			const scan = ScanValue.at(self, thing);
			const feed = self.get(TableFeed, { table: thing });
			const desk = self.get(TableDesk, { table: thing });
			return {
				address: () => self.derive([address.value], ([set]) => set || (defaultAddress() ?? "")),
				layout: () => layout.value,
				choice: () => choice.value,
				connection: () => feed.connection,
				runs: () => feed.runs,
				monitor: () => feed.monitor,
				measures: () => feed.measures,
				comparison: () => feed.comparison,
				protocol: () => feed.protocol,
				endings: () => feed.endings,
				rawEvent: (args, ctx) => feed.rawEvent(args, ctx),
				against: () => feed.against,
				frames: (ctx) => feed.frames(ctx),
				pictureUrl: ({ key }, ctx) => fileUrl("picture", workspace, thing, key, ctx),
				reportUrl: ({ key }, ctx) => fileUrl("report", workspace, thing, key, ctx),
				config: () => desk.config,
				draft: () => desk.draft,
				lights: () => lights.value,
				scan: () => desk.scan,
				catalog: (ctx) => desk.catalog(ctx),
				help: (args, ctx) => desk.help(args, ctx),
				askAgain: async (ctx) => {
					await desk.askAgain(ctx);
					return feed.askAgain(ctx);
				},
				editParams: (args, ctx) => desk.editParams(args, ctx),
				clearDraft: (ctx) => desk.clearDraft(ctx),
				setSituation: (args, ctx) => desk.setSituation(args, ctx),
				loadValues: (args, ctx) => desk.loadValues(args, ctx),
				rebase: (args, ctx) => desk.rebase(args, ctx),
				setLights: async (fields, ctx) => {
					await lights.update((now) => ({ ...now, ...fields }), ctx);
					return null;
				},
				addFilter: async (ctx) => {
					const filter = { id: uuidv7(), name: "", folder: "", pattern: "" };
					await lights.update((now) => {
						if (now.filters.length >= FILTERS) return now;
						return { ...now, filters: [...now.filters, filter] };
					}, ctx);
					return null;
				},
				setFilter: async ({ id, ...fields }, ctx) => {
					await lights.update((now) => {
						const filters = now.filters.map((filter) => (filter.id === id ? { ...filter, ...fields } : filter));
						return { ...now, filters };
					}, ctx);
					return null;
				},
				removeFilter: async ({ id }, ctx) => {
					await lights.update((now) => ({ ...now, filters: now.filters.filter((one) => one.id !== id) }), ctx);
					return null;
				},
				browse: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return desk.browse(args, ctx);
				},
				scanLights: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return desk.scanLights(args, ctx);
				},
				// A check tells which of the paths in the draft exist on the machine.
				review: async (ctx) => {
					await checkPiAdmin(ctx);
					return desk.review(ctx);
				},
				saveConfig: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return desk.saveConfig(args, ctx);
				},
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
						await scan.update(() => ({ job: "", scan: NO_SCAN }), ctx);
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

/** More filters than a wheel holds. */
const FILTERS = 40;

/**
 * Refuses a caller who isn't an Admin of the Pi itself. A scan, a look through folders and a save reach the machine and
 * everyone's next run, so they follow the role at the Pi's root: whoever makes a session is an Admin there, and could
 * take a table along.
 */
async function checkPiAdmin(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	if (ctx.principal?.kind === "person") {
		try {
			const pi = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
			try {
				// Share is an Admin's.
				if (pi.setRole !== undefined) return;
			} finally {
				pi.release();
			}
		} catch (error) {
			if (!isChordError(error) || error.code !== "forbidden") throw error;
		}
	}
	throw forbidden("tile-compile: only an Admin of the Pi may reach the machine from a table", {
		message: messages.message("onlyPiAdmin"),
	});
}
