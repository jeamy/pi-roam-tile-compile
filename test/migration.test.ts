// A table made with the first version opens with this one: what it stored is taken over, what came since starts empty.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
import { NO_FLAT } from "../config/flats.ts";
import { Choice, type Layout, Place, type TableId, TableKind } from "../contract.ts";
import { layoutOf, START_LAYOUT, TILE_NAMES, TILE_WIDTH } from "../grid/geometry.ts";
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

/** What version 0.2.0 stored for the desk: written out here, so that a change of today's shapes shows. */
const FirstEdit = obj({
	json: str(),
	source: str(),
	from: oneOf("hand", "default", "run", "situation", "preset", "match"),
});
const FirstDraft = obj({
	rev: int(),
	basis: union([obj({ source: str(), sha: str({ max: 100 }), yaml: str() }), nul()]),
	edits: map(FirstEdit),
	situations: arr(str()),
});
/** The draft since it keeps the last save sent. */
const SecondDraft = obj({
	rev: int(),
	basis: union([obj({ source: str(), sha: str({ max: 100 }), yaml: str() }), nul()]),
	edits: map(FirstEdit),
	situations: arr(str()),
	sent: union([obj({ sha: str({ max: 100 }), edits: map(FirstEdit) }), nul()]),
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
const { protocol: _later, editor: _latest, tools: _tools, ai: _ai, ...FIRST_START } = START_LAYOUT;
const DeskKind = tileCompilePlugin.thing("table", {
	version: 2,
	state: { layout: FirstLayout },
	methods: {
		put: method(obj({ layout: FirstLayout, address: str(), draft: SecondDraft, lights: FirstLights })),
	},
	ticks: { read: { label: messages.message("tickRead"), gives: ["layout", "put"], atLeast: viewer } },
});
const DeskLayoutValue = tileCompilePlugin.thingValue(DeskKind, "layout", {
	version: 2,
	schema: FirstLayout,
	empty: FIRST_START,
	migrate: () => FIRST_START,
});
const DeskAddressValue = tileCompilePlugin.thingValue(DeskKind, "address", { version: 1, schema: str(), empty: "" });
const FirstDraftValue = tileCompilePlugin.thingValue(DeskKind, "draft", {
	version: 1,
	schema: FirstDraft,
	empty: { rev: 0, basis: null, edits: {}, situations: [] },
});
const SecondDraftValue = tileCompilePlugin.thingValue(DeskKind, "draft", {
	version: 2,
	schema: SecondDraft,
	empty: { rev: 0, basis: null, edits: {}, situations: [], sent: null },
	migrate: () => ({ rev: 0, basis: null, edits: {}, situations: [], sent: null }),
});
const DeskLightsValue = tileCompilePlugin.thingValue(DeskKind, "lights", {
	version: 1,
	schema: FirstLights,
	empty: { input: "", runsDir: "", runName: "", object: "", framesMin: 30, filters: [] },
});
/** The server of version 0.2.0, with its draft of version `draftVersion`. */
const deskServer = (draftVersion: 1 | 2) =>
	defineFacet((host) => {
		thingServer(host, DeskKind, {
			values: [
				DeskLayoutValue,
				DeskAddressValue,
				draftVersion === 1 ? FirstDraftValue : SecondDraftValue,
				DeskLightsValue,
			],
			implement: ({ thing, self }) => {
				const layout = DeskLayoutValue.at(self, thing);
				const address = DeskAddressValue.at(self, thing);
				const lights = DeskLightsValue.at(self, thing);
				const first = draftVersion === 1 ? FirstDraftValue.at(self, thing) : undefined;
				const second = draftVersion === 2 ? SecondDraftValue.at(self, thing) : undefined;
				return {
					layout: () => layout.value,
					put: async (stored, ctx) => {
						const { sent: _sent, ...before } = stored.draft;
						await layout.update(() => stored.layout, ctx);
						await address.update(() => stored.address, ctx);
						await first?.update(() => before, ctx);
						await second?.update(() => stored.draft, ctx);
						await lights.update(() => stored.lights, ctx);
						return null;
					},
				};
			},
		});
	});

for (const draftVersion of [1, 2] as const) {
	it(`opens a table with a draft of version ${draftVersion}, its changes, lights and situations as they were`, () =>
		opensAsItWas(draftVersion));
}

async function opensAsItWas(draftVersion: 1 | 2): Promise<void> {
	const backend = await FakeBackend.start(finishedRun("night-1"));
	const old = { name: tileCompilePlugin.name, root: ROOT, server: deskServer(draftVersion) };
	const k = await kindServer(old, DeskKind, context);
	try {
		const ann = await k.person("Ann");
		const table = await k.thingIn(k.pi, "With a draft");
		const edits = {
			"registration.star_topk": { json: "120", source: "120", from: "hand" },
			"bge.method": { json: '"autobge"', source: "autobge", from: "situation" },
			"pcc.k_max": { json: "0.01", source: "1e-2", from: "preset" },
		} as const;
		// A save whose answer was lost: version 1 kept nothing of it.
		const sent = CONFIG.replace("star_topk: 80", "star_topk: 120");
		const draft = {
			rev: 7,
			basis: { source: "/made-up/tile_compile.yaml", sha: sha(CONFIG), yaml: CONFIG },
			edits,
			situations: ["fewFrames", "gradient"],
			sent: {
				sha: sha(sent),
				edits: { "registration.star_topk": { json: "120", source: "120", from: "hand" as const } },
			},
		};
		const lights = {
			input: "/made-up/lights",
			runsDir: "/made-up/runs",
			runName: "Night",
			object: "Invented",
			framesMin: 12,
			filters: [{ id: "f1", name: "Ha", folder: "/made-up/ha", pattern: "Ha_*.fits" }],
		};
		const layout = { ...FIRST_START, runs: { x: 700, y: -30, folded: true } };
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
				const filters = lights.filters.map((filter) => ({ ...filter, flat: NO_FLAT }));
				assert.deepEqual(now.lights!.value, { ...lights, filters });
				const { protocol, editor, tools, ai, ...others } = now.layout!.value;
				assert.deepEqual(others, layout);
				assert.deepEqual([protocol.folded, editor.folded, tools.folded, ai.folded], [false, false, true, true]);
				assert.equal(now.editor!.value.phase, "closed");
				assert.deepEqual(now.tools!.value.jobs, []);
				await until(now.config!, ({ foreign }) => foreign !== null, within("the change since", ctx));
				assert.deepEqual(now.draft!.value, { rev: 7, edits, situations: draft.situations });
				await now.editParams!({ changes: [{ path: "bge.method", typed: null }], from: "hand" }, ctx);
				const { "bge.method": _back, ...left } = edits;
				assert.deepEqual(now.draft!.value.edits, left);
				if (draftVersion === 1) return;
				// The save sent before is still known as this table's own.
				backend.config = sent;
				await now.askAgain!(ctx);
				await until(now.config!, ({ foreign }) => foreign === null, within("the own save", ctx));
				assert.deepEqual(now.draft!.value.edits, { "pcc.k_max": edits["pcc.k_max"] });
			},
			context,
			{ principal: ann },
		);
	} finally {
		await k.close();
		await backend.down();
	}
}

it("makes a layout of anything stored", () => {
	for (const old of [null, 7, {}, { monitor: 1 }, []]) assert.deepEqual(layoutOf(old), START_LAYOUT);
});

describe("a layout of version 2", () => {
	const { protocol: _protocol, editor: _editor, tools: _tools, ai: _ai, ...before } = START_LAYOUT;
	/** The tiles that a later one covers, taking each for as high as it may well be. */
	const covers = (layout: Layout) =>
		(["protocol", "editor", "tools", "ai"] as const).flatMap((later) =>
			TILE_NAMES.filter((name) => name !== later).filter((name) => {
				const [a, b] = [layout[later], layout[name]];
				return (
					a.x < b.x + TILE_WIDTH[name] &&
					b.x < a.x + TILE_WIDTH[later] &&
					Math.abs(a.y - b.y) < (b.folded ? 80 : 450)
				);
			}),
		);

	it("nobody arranged becomes the start", () => {
		assert.deepEqual(layoutOf(before, 2), START_LAYOUT);
	});

	it("keeps each tile where it is, the later ones in free places", () => {
		const far = { x: 20_000, y: 20_000, folded: false };
		const arranged: Partial<Layout>[] = [
			{ runs: { x: 1500, y: 640, folded: false } },
			{ runs: { x: 1500, y: 640, folded: false }, calibration: { x: 1500, y: 1120, folded: true } },
			{ statistics: { x: 1510, y: 700, folded: false }, lights: { x: 1500, y: 0, folded: false } },
			Object.fromEntries(Object.keys(before).map((name) => [name, far])),
			Object.fromEntries(Object.keys(before).map((name) => [name, { ...far, x: -20_000 }])),
		];
		for (const moved of arranged) {
			const old = { ...before, ...moved };
			const { protocol, editor, tools, ai, ...others } = layoutOf(old, 2);
			assert.deepEqual(others, old);
			assert.deepEqual(covers({ protocol, editor, tools, ai, ...others }), [], JSON.stringify([protocol, moved]));
			for (const { x, y } of [protocol, editor, tools, ai])
				assert.ok(Math.abs(x) <= 20_000 && Math.abs(y) <= 20_000);
		}
	});

	it("of version 3 keeps its protocol too, and only the tools get a free place", () => {
		const { tools: _new, ...third } = START_LAYOUT;
		assert.deepEqual(layoutOf(third, 3), START_LAYOUT);
		const old = { ...third, protocol: { x: 2050, y: 700, folded: false }, runs: { x: -300, y: 40, folded: true } };
		const { tools, ...others } = layoutOf(old, 3);
		assert.deepEqual(others, old);
		assert.deepEqual(covers({ tools, ...others }), []);
	});

	it("opens with the table it is stored in, its tiles where they were", async () => {
		const SecondLayout = obj({
			...{ lights: Place, calibration: Place, parameters: Place },
			...{ monitor: Place, runs: Place, statistics: Place },
		});
		const SecondKind = tileCompilePlugin.thing("table", {
			version: 2,
			state: { layout: SecondLayout },
			methods: { put: method(obj({ layout: SecondLayout })) },
			ticks: { read: { label: messages.message("tickRead"), gives: ["layout", "put"], atLeast: viewer } },
		});
		const SecondValue = tileCompilePlugin.thingValue(SecondKind, "layout", {
			version: 2,
			schema: SecondLayout,
			empty: before,
			migrate: () => before,
		});
		const secondServer = defineFacet((host) => {
			thingServer(host, SecondKind, {
				values: [SecondValue],
				implement: ({ thing, self }) => {
					const layout = SecondValue.at(self, thing);
					return {
						layout: () => layout.value,
						put: async (stored, ctx) => {
							await layout.update(() => stored.layout, ctx);
							return null;
						},
					};
				},
			});
		});
		const backend = await FakeBackend.start(finishedRun("night-1"));
		process.env.TILE_COMPILE_ADDRESS = backend.address;
		const k = await kindServer(
			{ name: tileCompilePlugin.name, root: ROOT, server: secondServer },
			SecondKind,
			context,
		);
		try {
			const ann = await k.person("Ann");
			const table = await k.thingIn(k.pi, "Arranged");
			const old = { ...before, runs: { x: 1500, y: 640, folded: true } };
			await k.holding(ann, k.pi, table, async (ref, ctx) => {
				await ref.put!({ layout: old }, ctx);
			});
			await k.world.reload(tileCompilePlugin.name, context, tableServer);
			await k.host.root(
				async (ctx) => {
					const ref = await ctx.get(TableKind.contract, { workspace: k.pi, thing: table as unknown as TableId });
					await until(ref.protocol!, (protocol) => protocol !== null, within("the protocol", ctx));
					const { protocol, editor, tools, ai, ...others } = ref.layout!.value;
					assert.deepEqual(others, old);
					assert.deepEqual(covers({ protocol, editor, tools, ai, ...others }), []);
				},
				context,
				{ principal: ann },
			);
		} finally {
			await k.close();
			await backend.down();
			delete process.env.TILE_COMPILE_ADDRESS;
		}
	});
});

describe("a layout of version 3", () => {
	const { editor: _editor, tools: _tools, ai: _ai, ...before } = START_LAYOUT;

	it("nobody arranged becomes the start", () => {
		assert.deepEqual(layoutOf(before, 3), START_LAYOUT);
	});

	it("keeps every tile, the protocol too, and gives the live editor a free place", () => {
		const taken = {
			...before,
			protocol: { x: 2050, y: 100, folded: false },
			lights: { x: -500, y: 0, folded: true },
		};
		const { editor, tools, ai, ...others } = layoutOf(taken, 3);
		assert.deepEqual(others, taken);
		assert.notDeepEqual([editor.x, editor.y], [2050, 0]);
		for (const one of [editor, tools, ai])
			for (const { x, y } of Object.values(taken)) assert.ok(Math.abs(x - one.x) > 380 || Math.abs(y - one.y) > 80);
		assert.ok(Math.abs(tools.x - editor.x) >= 430 || Math.abs(tools.y - editor.y) >= 460);
	});

	it("opens with the table it is stored in", async () => {
		const ThirdLayout = obj({
			...{ lights: Place, calibration: Place, parameters: Place, monitor: Place },
			...{ protocol: Place, runs: Place, statistics: Place },
		});
		const ThirdKind = tileCompilePlugin.thing("table", {
			version: 3,
			state: { layout: ThirdLayout },
			methods: { put: method(obj({ layout: ThirdLayout })) },
			ticks: { read: { label: messages.message("tickRead"), gives: ["layout", "put"], atLeast: viewer } },
		});
		const ThirdValue = tileCompilePlugin.thingValue(ThirdKind, "layout", {
			version: 3,
			schema: ThirdLayout,
			empty: before,
			migrate: () => before,
		});
		const thirdServer = defineFacet((host) => {
			thingServer(host, ThirdKind, {
				values: [ThirdValue],
				implement: ({ thing, self }) => {
					const layout = ThirdValue.at(self, thing);
					return {
						layout: () => layout.value,
						put: async (stored, ctx) => {
							await layout.update(() => stored.layout, ctx);
							return null;
						},
					};
				},
			});
		});
		const backend = await FakeBackend.start(finishedRun("night-1"));
		process.env.TILE_COMPILE_ADDRESS = backend.address;
		const k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server: thirdServer }, ThirdKind, context);
		try {
			const ann = await k.person("Ann");
			const table = await k.thingIn(k.pi, "Arranged");
			const old = { ...before, protocol: { x: 30, y: 900, folded: true } };
			await k.holding(ann, k.pi, table, async (ref, ctx) => {
				await ref.put!({ layout: old }, ctx);
			});
			await k.world.reload(tileCompilePlugin.name, context, tableServer);
			await k.host.root(
				async (ctx) => {
					const ref = await ctx.get(TableKind.contract, { workspace: k.pi, thing: table as unknown as TableId });
					const { editor, tools, ai, ...others } = ref.layout!.value;
					assert.deepEqual(others, old);
					assert.deepEqual([editor.folded, tools.folded, ai.folded], [false, true, true]);
					assert.equal(ref.editor!.value.phase, "closed");
					assert.deepEqual(ref.tools!.value.jobs, []);
				},
				context,
				{ principal: ann },
			);
		} finally {
			await k.close();
			await backend.down();
			delete process.env.TILE_COMPILE_ADDRESS;
		}
	});
});

it("opens with the queue 0.6.6 stored, the flats of its filters kept", async () => {
	const FlatOf = obj({ from: oneOf("config", "folder", "master"), path: str(), pattern: str() });
	const SecondFilter = obj({ id: str(), name: str(), folder: str(), pattern: str(), flat: FlatOf });
	const SecondLights = obj({
		...{ input: str(), runsDir: str(), runName: str(), object: str(), framesMin: int(), filters: arr(SecondFilter) },
	});
	const Kind = tileCompilePlugin.thing("table", {
		version: 3,
		state: { lights: SecondLights },
		methods: { put: method(SecondLights) },
		ticks: { read: { label: messages.message("tickRead"), gives: ["lights", "put"], atLeast: viewer } },
	});
	const empty = { input: "", runsDir: "", runName: "", object: "", framesMin: 30, filters: [] };
	const Value = tileCompilePlugin.thingValue(Kind, "lights", {
		version: 2,
		schema: SecondLights,
		empty,
		migrate: () => empty,
	});
	const server = defineFacet((host) => {
		thingServer(host, Kind, {
			values: [Value],
			implement: ({ thing, self }) => {
				const lights = Value.at(self, thing);
				return {
					lights: () => lights.value,
					put: (next, ctx) => lights.update(() => next, ctx),
				};
			},
		});
	});
	const k = await kindServer({ name: tileCompilePlugin.name, root: ROOT, server }, Kind, context);
	try {
		const ann = await k.person("Ann");
		const table = await k.thingIn(k.pi, "Queue");
		const flat = { from: "folder" as const, path: "/made-up/flats-l", pattern: "" };
		const old = { ...empty, filters: [{ id: "f1", name: "L", folder: "/made-up/l", pattern: "", flat }] };
		await k.holding(ann, k.pi, table, async (ref, ctx) => void (await ref.put!(old, ctx)));
		await k.world.reload(tileCompilePlugin.name, context, tableServer);
		await k.host.root(
			async (ctx) => {
				const ref = await ctx.get(TableKind.contract, { workspace: k.pi, thing: table as unknown as TableId });
				assert.deepEqual(ref.lights!.value, old);
			},
			context,
			{ principal: ann },
		);
	} finally {
		await k.close();
	}
});
