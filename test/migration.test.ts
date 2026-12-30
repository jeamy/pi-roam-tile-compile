// A table made with the first version opens with this one: what it stored is taken over, what came since starts empty.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	obj,
	type Static,
	str,
	until,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Choice, type Layout, Place, type TableId, TableKind } from "../contract.ts";
import { layoutOf, START_LAYOUT, TILE_NAMES, TILE_WIDTH } from "../grid/geometry.ts";
import { messages } from "../messages.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { FakeBackend, finishedRun } from "./fake-backend.ts";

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
				assert.equal(old.lights!.value.input, "");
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

it("makes a layout of anything stored", () => {
	for (const old of [null, 7, {}, { monitor: 1 }, []]) assert.deepEqual(layoutOf(old), START_LAYOUT);
});

describe("a layout of version 2", () => {
	const { protocol: _protocol, ...before } = START_LAYOUT;
	/** Whether the protocol covers a tile, taking each for as high as it may well be. */
	const covers = (layout: Layout) =>
		TILE_NAMES.filter((name) => name !== "protocol").filter((name) => {
			const [a, b] = [layout.protocol, layout[name]];
			return (
				a.x < b.x + TILE_WIDTH[name] &&
				b.x < a.x + TILE_WIDTH.protocol &&
				Math.abs(a.y - b.y) < (b.folded ? 80 : 450)
			);
		});

	it("nobody arranged becomes the start", () => {
		assert.deepEqual(layoutOf(before, 2), START_LAYOUT);
	});

	it("keeps each tile where it is, the protocol in a free place", () => {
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
			const { protocol, ...others } = layoutOf(old, 2);
			assert.deepEqual(others, old);
			assert.deepEqual(covers({ protocol, ...others }), [], JSON.stringify([protocol, moved]));
			assert.ok(Math.abs(protocol.x) <= 20_000 && Math.abs(protocol.y) <= 20_000);
		}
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
					const { protocol, ...others } = ref.layout!.value;
					assert.deepEqual(others, old);
					assert.deepEqual(covers({ protocol, ...others }), []);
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
