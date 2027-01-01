// The table on the server: its stored values, the feed they share, and the picture route.

import { serveAi } from "./ai/object.ts";
import { AiValue, NO_AI } from "./ai/own.server.ts";
import { serveAiPages } from "./ai/pages.ts";
import { servePriceNotes } from "./ai/price-notes.ts";
import { defaultAddress, readAddress } from "./backend/address.ts";
import { NO_FLAT } from "./config/flats.ts";
import { type Device, type Layout, sameRun, TableKind } from "./contract.ts";
import { serveDesk } from "./desk-object.ts";
import { NO_EDITOR, sizedKey } from "./editor/model.ts";
import { serveEditor } from "./editor/object.ts";
import { EditorValue, TableEditor } from "./editor/own.ts";
import { serveFeed } from "./feed-object.ts";
import { arranged, isShaped, isUntouched } from "./grid/arranged.ts";
import { startOn, tidied } from "./grid/geometry.ts";
import { serveLaunch } from "./launch-object.ts";
import { messages } from "./messages.ts";
import {
	AddressValue,
	ChoiceValue,
	ControlValue,
	DraftValue,
	LaunchValue,
	LayoutValue,
	LightsValue,
	NO_SCAN,
	ProgramsValue,
	ScanValue,
	TableControl,
	TableDesk,
	TableFeed,
	TableLaunch,
	TouchLayoutsValue,
} from "./own.server.ts";
import { servePreviews } from "./preview/object.ts";
import { TablePreview } from "./preview/own.ts";
import { programRefused } from "./program-refusal.ts";
import { NO_CONTROL } from "./run-control.ts";
import { serveControl } from "./run-control-object.ts";
import { keyFor } from "./run-files.ts";
import { fileUrl, serveFiles } from "./shell/files.ts";
import {
	type Caller,
	type Ctx,
	defineFacet,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	uuidv7,
} from "./shell/objects.ts";
import { serveHolds } from "./shell/orders.ts";
import { asChecked, asPiAdmin, checkPiAdmin, isOwner, mayDelete } from "./shell/rights.ts";
import { thingServer } from "./shell/serve.ts";
import { serveTools } from "./tools/object.ts";
import { elsewhere, TableTools, ToolsValue } from "./tools/own.ts";

export default defineFacet((host) => {
	serveFeed(host);
	serveDesk(host);
	serveAi(host);
	serveAiPages(host);
	servePriceNotes(host);
	serveControl(host);
	serveLaunch(host);
	serveHolds(host);
	serveEditor(host);
	servePreviews(host);
	serveTools(host);
	serveFiles(host);
	thingServer(host, TableKind, {
		values: [
			...[AddressValue, LayoutValue, TouchLayoutsValue, ChoiceValue, DraftValue, LightsValue, ScanValue],
			...[ControlValue, LaunchValue, ProgramsValue, EditorValue, ToolsValue, AiValue],
		],
		implement: ({ thing, workspace, caller, self }) => {
			const address = AddressValue.at(self, thing);
			const layout = LayoutValue.at(self, thing);
			const touchLayouts = TouchLayoutsValue.at(self, thing);
			/** Changes the arrangement of one kind of page; the others stay as they are. */
			const arrange = (
				on: Device,
				change: (now: Layout) => Layout,
				ctx: Ctx<PiRoamPrincipal>,
				/** Where the page put the tiles by itself. */
				from?: Layout,
			) =>
				on === "desktop"
					? layout.update((now) => change(from !== undefined && isUntouched(now, on) ? from : now), ctx)
					: touchLayouts.update((now) => ({ ...now, [on]: change(now[on] ?? from ?? startOn(on)) }), ctx);
			const choice = ChoiceValue.at(self, thing);
			const lights = LightsValue.at(self, thing);
			const scan = ScanValue.at(self, thing);
			const ai = AiValue.at(self, thing);
			const kept = ControlValue.at(self, thing);
			const edited = EditorValue.at(self, thing);
			const setTools = ToolsValue.at(self, thing);
			const confirmed = ProgramsValue.at(self, thing);
			const feed = self.get(TableFeed, { table: thing });
			const desk = self.get(TableDesk, { table: thing });
			const control = self.get(TableControl, { table: thing });
			const editor = self.get(TableEditor, { table: thing });
			const preview = self.get(TablePreview, { table: thing });
			const tools = self.get(TableTools, { table: thing });
			/** A program put on the machine is an owner's to want. */
			const ownerFor = (kind: string, ctx: Ctx<PiRoamPrincipal>) => async () => {
				if (kind === "install" && !(await isOwner(caller, ctx))) throw programRefused();
			};
			const launch = self.get(TableLaunch, { table: thing });
			const checkDelete = async (ctx: Ctx<PiRoamPrincipal>) => {
				if (!(await mayDelete(caller, ctx))) throw refusedOwner("onlyOwnerRuns");
			};
			return {
				address: () => self.derive([address.value], ([set]) => set || (defaultAddress() ?? "")),
				layout: () => layout.value,
				touchLayouts: () => touchLayouts.value,
				choice: () => choice.value,
				connection: () => feed.connection,
				runs: () => feed.runs,
				monitor: () => feed.monitor,
				measures: () => feed.measures,
				comparison: () => feed.comparison,
				protocol: () => feed.protocol,
				endings: () => feed.endings,
				rawEvent: (args, ctx) => feed.rawEvent(args, ctx),
				logUrl: ({ run, save }, ctx) =>
					fileUrl(save ? "log-file" : "log", workspace, thing, keyFor(run.id, run.dir), ctx),
				runFiles: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return feed.runFiles(args, ctx);
				},
				runFileUrl: async ({ run, path }, ctx) => {
					await checkPiAdmin(ctx);
					return fileUrl("run-file", workspace, thing, keyFor(run.id, run.dir, path), ctx);
				},
				openRunFolder: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return feed.openFolder(args, ctx);
				},
				against: () => feed.against,
				frames: (ctx) => feed.frames(ctx),
				pictureUrl: ({ key }, ctx) => fileUrl("picture", workspace, thing, key, ctx),
				reportUrl: ({ key }, ctx) => fileUrl("report", workspace, thing, key, ctx),
				config: () => desk.config,
				draft: () => desk.draft,
				lights: () => lights.value,
				scan: () => desk.scan,
				control: () => control.control,
				editor: () => editor.editor,
				editorPicture: ({ key, edge }, ctx) => fileUrl("edit", workspace, thing, sizedKey(key, edge), ctx),
				editorOrder: (args, ctx) => asPiAdmin(ctx, (caller) => editor.order({ ...args, caller }, ctx)),
				editorPreview: async (args, ctx) => {
					const { key, words } = await asPiAdmin(ctx, (caller) => editor.look({ args, caller }, ctx));
					return { url: key === "" ? "" : await fileUrl("edit", workspace, thing, key, ctx), words };
				},
				editorSuggest: (args, ctx) => asPiAdmin(ctx, (caller) => editor.suggest({ args, caller }, ctx)),
				previews: () => preview.previews,
				previewUrl: ({ key }, ctx) => fileUrl("preview", workspace, thing, key, ctx),
				renderPreview: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return preview.render(args, ctx);
				},
				tools: () => tools.tools,
				setToolForm: async (part, ctx) => {
					await setTools.update((now) => ({ ...now, form: { ...now.form, ...part } }), ctx);
					return null;
				},
				setToolValues: async (args, ctx) => tools.setValues({ ...args, owner: await isOwner(caller, ctx) }, ctx),
				stackParams: (ctx) => tools.stackParams(ctx),
				stackReportUrl: async (ctx) => {
					const key = await tools.reportKey(ctx);
					return key === "" ? "" : fileUrl("stack-report", workspace, thing, key, ctx);
				},
				setAstap: async (part, ctx) => {
					if (!(await isOwner(caller, ctx))) throw programRefused();
					await setTools.update((now) => ({ ...now, form: { ...now.form, ...part } }), ctx);
					return null;
				},
				lookTool: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return tools.look(args, ctx);
				},
				planTool: (args, ctx) => asPiAdmin(ctx, () => tools.plan(args, ctx), ownerFor(args.order.kind, ctx)),
				startTool: (args, ctx) =>
					asPiAdmin(ctx, (caller) => tools.start({ ...args, caller }, ctx), ownerFor(args.order.kind, ctx)),
				lookUnclearTool: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return tools.lookUnclear(args, ctx);
				},
				releaseTool: (args, ctx) =>
					asPiAdmin(ctx, (caller) => tools.free({ ...args, caller }, ctx), ownerFor(args.kind, ctx)),
				cancelTool: (args, ctx) => asPiAdmin(ctx, (caller) => tools.cancel({ ...args, caller }, ctx)),
				launches: () => launch.launches,
				catalog: (ctx) => desk.catalog(ctx),
				help: (args, ctx) => desk.help(args, ctx),
				askAgain: async (ctx) => {
					await desk.askAgain(ctx);
					return feed.askAgain(ctx);
				},
				editParams: async (args, ctx) => desk.editParams({ ...args, owner: await isOwner(caller, ctx) }, ctx),
				confirmProgram: async (args, ctx) => {
					if (!(await isOwner(caller, ctx))) throw programRefused();
					return desk.confirmProgram(args, ctx);
				},
				clearDraft: (ctx) => desk.clearDraft(ctx),
				setSituation: (args, ctx) => desk.setSituation(args, ctx),
				loadValues: async (args, ctx) => desk.loadValues({ ...args, owner: await isOwner(caller, ctx) }, ctx),
				versions: (ctx) => desk.versions(ctx),
				restore: async (args, ctx) => desk.restore({ ...args, owner: await isOwner(caller, ctx) }, ctx),
				rebase: (args, ctx) => desk.rebase(args, ctx),
				setLights: async (fields, ctx) => {
					await lights.update((now) => ({ ...now, ...fields }), ctx);
					return null;
				},
				addFilter: async (ctx) => {
					const filter = { id: uuidv7(), name: "", folder: "", pattern: "", flat: NO_FLAT };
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
				// It writes a file of the machine: as saving does.
				saveTemplate: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return desk.saveTemplate(args, ctx);
				},
				saveConfig: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return desk.saveConfig(args, ctx);
				},
				planResume: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return control.plan(args, ctx);
				},
				startResume: (args, ctx) => asPiAdmin(ctx, (caller) => control.start({ ...args, caller }, ctx)),
				// A run's config names paths of the machine.
				runVersions: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return control.versions(args, ctx);
				},
				runConfig: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return control.config(args, ctx);
				},
				cardConfig: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return control.cardConfig(args, ctx);
				},
				lookStop: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return control.lookStop(args, ctx);
				},
				stopRun: (args, ctx) => asPiAdmin(ctx, (caller) => control.stop({ ...args, caller }, ctx)),
				planStart: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return launch.plan(args, ctx);
				},
				startRun: (args, ctx) => asPiAdmin(ctx, (caller) => launch.start({ ...args, caller }, ctx)),
				stopQueue: (args, ctx) => asPiAdmin(ctx, (caller) => launch.stopQueue({ ...args, caller }, ctx)),
				makeReport: (args, ctx) => asPiAdmin(ctx, (caller) => launch.report({ ...args, caller }, ctx)),
				lookDelete: async (args, ctx) => {
					await checkDelete(ctx);
					return launch.lookDelete(args, ctx);
				},
				deleteRun: (args, ctx) =>
					asChecked(
						() => checkDelete(ctx),
						(caller) => launch.remove({ ...args, caller }, ctx),
					),
				lookGrant: async (args, ctx) => {
					await checkOwner(caller, ctx, "onlyOwnerRuns");
					return launch.lookGrant(args, ctx);
				},
				grantFolder: (args, ctx) =>
					asChecked(
						() => checkOwner(caller, ctx, "onlyOwnerRuns"),
						(caller) => launch.grant({ ...args, caller }, ctx),
					),
				lookUnclear: async (args, ctx) => {
					await checkPiAdmin(ctx);
					return control.lookUnclear(args, ctx);
				},
				releaseUnclear: (args, ctx) => asPiAdmin(ctx, (caller) => control.free({ ...args, caller }, ctx)),
				move: async ({ tile, x, y, on = "desktop", from }, ctx) => {
					await arrange(on, (now) => ({ ...now, [tile]: { ...now[tile], x, y } }), ctx, from);
					return null;
				},
				fold: async ({ tile, folded, on = "desktop", from }, ctx) => {
					await arrange(on, (now) => ({ ...now, [tile]: { ...now[tile], folded } }), ctx, from);
					return null;
				},
				tidy: async ({ heights, on = "desktop", size }, ctx) => {
					const tidy = (now: Layout) =>
						size !== undefined && isShaped(on)
							? arranged(now, heights, size, on).layout
							: tidied(now, heights, on);
					await arrange(on, tidy, ctx);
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
					// The server calls the address from its own machine, so choosing it is no right of a place: whoever makes a
					// session or a table is an Admin there.
					await checkOwner(caller, ctx, "onlyOwner");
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
						// A question's name counts for good: put to another backend it would be asked twice.
						await ai.update(({ known }) => ({ ...NO_AI, known }), ctx);
						await kept.update(() => NO_CONTROL, ctx);
						await edited.update(() => NO_EDITOR, ctx);
						await setTools.update(elsewhere, ctx);
						// A path on another machine names another program.
						await confirmed.update(() => ({}), ctx);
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
 * right of a place: whoever makes a session or a table is an Admin there. Nor is what can't be taken back.
 */
async function checkOwner(
	caller: Caller,
	ctx: Ctx<PiRoamPrincipal>,
	words: "onlyOwner" | "onlyOwnerRuns",
): Promise<void> {
	if (!(await isOwner(caller, ctx))) throw refusedOwner(words);
}
const refusedOwner = (words: "onlyOwner" | "onlyOwnerRuns") =>
	forbidden("tile-compile: only an owner of the Pi may do this", { message: messages.message(words) });

/** More filters than a wheel holds. */
const FILTERS = 40;
