// A table made with the first version opens with this one: what it stored is taken over, what came since starts empty.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	arr,
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	map,
	method,
	nul,
	obj,
	oneOf,
	type Static,
	str,
	union,
	until,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Choice, Place, type TableId, TableKind } from "../contract.ts";
import { layoutOf, START_LAYOUT } from "../grid/geometry.ts";
import { messages } from "../messages.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { FakeBackend, finishedRun } from "./fake-backend.ts";
import { CONFIG, sha } from "./fake-config.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** What version 0.1.0 stored, as far as this version reads it. */
const OldLayout = obj({ monitor: Place, runs: Place, statistics: Place });
const OLD_START: Static<typeof OldLayout> = {
	monitor: { x: 0, y: 0, folded: false },
	runs: { x: 0, y: 620, folded: false },
	statistics: { x: 510, y: 160, folded: false },
};
const OldKind = tileCompilePlugin.thing("table", {
	version: 1,
	state: { layout: OldLayout },
	methods: { put: method(obj({ layout: OldLayout, address: str(), choice: Choice })) },
	ticks: { read: { label: messages.message("tickRead"), gives: ["layout", "put"], atLeast: viewer } },
});
const OldLayoutValue = tileCompilePlugin.thingValue(OldKind, "layout", {
	version: 1,
	schema: OldLayout,
	empty: OLD_START,
});
const OldAddressValue = tileCompilePlugin.thingValue(OldKind, "address", { version: 1, schema: str(), empty: "" });
const OldChoiceValue = tileCompilePlugin.thingValue(OldKind, "choice", {
	version: 1,
	schema: Choice,
	empty: { watched: null, compared: [] },
});
const oldServer = defineFacet((host) => {
	thingServer(host, OldKind, {
		values: [OldLayoutValue, OldAddressValue, OldChoiceValue],
		implement: ({ thing, self }) => {
			const layout = OldLayoutValue.at(self, thing);
			const address = OldAddressValue.at(self, thing);
			const choice = OldChoiceValue.at(self, thing);
			return {
				layout: () => layout.value,
				put: async (stored, ctx) => {
					await layout.update(() => stored.layout, ctx);
					await address.update(() => stored.address, ctx);
					await choice.update(() => stored.choice, ctx);
					return null;
				},
			};
		},
	});
});

it("opens a table the first version stored, its tiles, address and choice kept", async () => {
	const backend = await FakeBackend.start(finishedRun("night-2", { day: 7 }), finishedRun("night-1"));
	const k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: oldServer }, OldKind, context);
	try {
		const ann = await k.person("Ann");
		const [arranged, untouched] = [await k.thingIn(k.pi, "Arranged"), await k.thingIn(k.pi, "Untouched")];
		const layout = { ...OLD_START, runs: { x: 700, y: -30, folded: true } };
		const [, { id, dir }] = backend.runs as [unknown, { id: string; dir: string }];
		await k.holding(ann, k.pi, arranged, async (ref, ctx) => {
			await ref.put!({ layout, address: backend.address, choice: { watched: { id, dir }, compared: [] } }, ctx);
		});
		await k.holding(ann, k.pi, untouched, async (ref, ctx) => {
			await ref.put!({ layout: OLD_START, address: backend.address, choice: { watched: null, compared: [] } }, ctx);
		});

		await k.world.reload(tileCompilePlugin.name, context, tableServer);
		await k.host.root(
			async (ctx) => {
				const open = (thing: unknown) => ctx.get(TableKind.contract, { workspace: k.pi, thing: thing as TableId });
				const old = await open(arranged);
				await until(old.monitor!, (monitor) => monitor?.run.id === "night-1", within("the chosen run", ctx));
				assert.deepEqual(old.layout!.value.runs, layout.runs);
				assert.deepEqual(old.layout!.value.monitor, layout.monitor);
				assert.ok(old.layout!.value.parameters.x + 400 < 0, "the new tiles stand beside the old ones");
				assert.equal(old.address!.value, backend.address);
				assert.deepEqual(old.draft!.value, { rev: 0, edits: {}, situations: [] });
				assert.deepEqual(old.lights!.value, {
					input: "",
					runsDir: "",
					runName: "",
					object: "",
					framesMin: 30,
					filters: [],
				});
				assert.equal(old.scan!.value.state, "none");
				// Its draft, never stored, can be begun.
				await until(old.config!, ({ state }) => state === "ready", within("the config", ctx));
				await old.editParams!({ changes: [{ path: "registration.star_topk", typed: "120" }], from: "hand" }, ctx);
				assert.deepEqual(Object.keys(old.draft!.value.edits), ["registration.star_topk"]);
				assert.deepEqual((await open(untouched)).layout!.value, START_LAYOUT);
			},
			context,
			{ principal: ann },
		);
	} finally {
		await k.close();
		await backend.down();
	}
});

/** What version 0.2.0 stored first for the desk: written out here, so that a change of today's shapes shows. */
const FirstDraft = obj({
	rev: int(),
	basis: union([obj({ source: str(), sha: str({ max: 100 }), yaml: str() }), nul()]),
	edits: map(
		obj({
			json: str(),
			source: str(),
			from: oneOf("hand", "default", "run", "situation", "preset", "match"),
		}),
	),
	situations: arr(str()),
});
const FirstLights = obj({
	input: str(),
	runsDir: str(),
	runName: str(),
	object: str(),
	framesMin: int(),
	filters: arr(obj({ id: str({ min: 1, max: 40 }), name: str(), folder: str(), pattern: str() })),
});
const FirstPlace = obj({
	x: int({ min: -20_000, max: 20_000 }),
	y: int({ min: -20_000, max: 20_000 }),
	folded: bool(),
});
const FirstLayout = obj({
	lights: FirstPlace,
	calibration: FirstPlace,
	parameters: FirstPlace,
	monitor: FirstPlace,
	runs: FirstPlace,
	statistics: FirstPlace,
});
const DeskKind = tileCompilePlugin.thing("table", {
	version: 2,
	state: { layout: FirstLayout },
	methods: {
		put: method(obj({ layout: FirstLayout, address: str(), draft: FirstDraft, lights: FirstLights })),
	},
	ticks: { read: { label: messages.message("tickRead"), gives: ["layout", "put"], atLeast: viewer } },
});
const DeskLayoutValue = tileCompilePlugin.thingValue(DeskKind, "layout", {
	version: 2,
	schema: FirstLayout,
	empty: START_LAYOUT,
	migrate: () => START_LAYOUT,
});
const DeskAddressValue = tileCompilePlugin.thingValue(DeskKind, "address", { version: 1, schema: str(), empty: "" });
const DeskDraftValue = tileCompilePlugin.thingValue(DeskKind, "draft", {
	version: 1,
	schema: FirstDraft,
	empty: { rev: 0, basis: null, edits: {}, situations: [] },
});
const DeskLightsValue = tileCompilePlugin.thingValue(DeskKind, "lights", {
	version: 1,
	schema: FirstLights,
	empty: { input: "", runsDir: "", runName: "", object: "", framesMin: 30, filters: [] },
});
const deskServer = defineFacet((host) => {
	thingServer(host, DeskKind, {
		values: [DeskLayoutValue, DeskAddressValue, DeskDraftValue, DeskLightsValue],
		implement: ({ thing, self }) => {
			const layout = DeskLayoutValue.at(self, thing);
			const address = DeskAddressValue.at(self, thing);
			const draft = DeskDraftValue.at(self, thing);
			const lights = DeskLightsValue.at(self, thing);
			return {
				layout: () => layout.value,
				put: async (stored, ctx) => {
					await layout.update(() => stored.layout, ctx);
					await address.update(() => stored.address, ctx);
					await draft.update(() => stored.draft, ctx);
					await lights.update(() => stored.lights, ctx);
					return null;
				},
			};
		},
	});
});

it("opens a table with a draft of the first desk, its changes, lights and situations as they were", async () => {
	const backend = await FakeBackend.start(finishedRun("night-1"));
	const k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: deskServer }, DeskKind, context);
	try {
		const ann = await k.person("Ann");
		const table = await k.thingIn(k.pi, "With a draft");
		const edits = {
			"registration.star_topk": { json: "120", source: "120", from: "hand" },
			"bge.method": { json: '"autobge"', source: "autobge", from: "situation" },
			"pcc.k_max": { json: "0.01", source: "1e-2", from: "preset" },
		} as const;
		const draft = {
			rev: 7,
			basis: { source: "/made-up/tile_compile.yaml", sha: sha(CONFIG), yaml: CONFIG },
			edits,
			situations: ["fewFrames", "gradient"],
		};
		const lights = {
			input: "/made-up/lights",
			runsDir: "/made-up/runs",
			runName: "Night",
			object: "Invented",
			framesMin: 12,
			filters: [{ id: "f1", name: "Ha", folder: "/made-up/ha", pattern: "Ha_*.fits" }],
		};
		const layout = { ...START_LAYOUT, runs: { x: 700, y: -30, folded: true } };
		await k.holding(ann, k.pi, table, async (ref, ctx) => {
			await ref.put!({ layout, address: backend.address, draft, lights }, ctx);
		});
		// Saved by someone else before the table opens again: only the text kept with the draft tells it.
		backend.config = CONFIG.replace("star_topk: 80", "star_topk: 99");

		await k.world.reload(tileCompilePlugin.name, context, tableServer);
		await k.host.root(
			async (ctx) => {
				const now = await ctx.get(TableKind.contract, { workspace: k.pi, thing: table as unknown as TableId });
				assert.deepEqual(now.draft!.value, { rev: 7, edits, situations: draft.situations });
				assert.deepEqual(now.lights!.value, lights);
				assert.deepEqual(now.layout!.value, layout);
				await until(now.config!, ({ foreign }) => foreign !== null, within("the change since", ctx));
				assert.deepEqual(now.draft!.value, { rev: 7, edits, situations: draft.situations });
				await now.editParams!({ changes: [{ path: "bge.method", typed: null }], from: "hand" }, ctx);
				const { "bge.method": _back, ...others } = edits;
				assert.deepEqual(now.draft!.value.edits, others);
			},
			context,
			{ principal: ann },
		);
	} finally {
		await k.close();
		await backend.down();
	}
});

it("makes a layout of anything stored", () => {
	for (const old of [null, 7, {}, { monitor: 1 }, []]) assert.deepEqual(layoutOf(old), START_LAYOUT);
});
