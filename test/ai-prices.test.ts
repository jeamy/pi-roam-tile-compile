// Pi's prices beside the backend's: which model they are for, what is an owner's own, and what goes to the backend.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { loadProvider } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import type { Price } from "../ai/model.ts";
import { AiSettings, AiTalk } from "../ai/own.ts";
import { piPriceOf, piPrices, placeOf } from "../ai/pi-prices.ts";
import { isDearer, samePrice, standOf, takenFrom } from "../ai/prices.ts";
import { TableKind } from "../contract.ts";
import { tileCompilePlugin } from "../plugin.ts";
import tableServer from "../server.ts";
import { FakeBackend, finishedRun } from "./fake-backend.ts";

const ANTHROPIC = "https://api.anthropic.com";
const price = (input: number, output: number, more: Partial<Price> = {}): Price => ({
	...{ input, output, cacheWrite: null, cacheRead: null, tiers: [] },
	...more,
});
const tier = (from: number, input: number, output: number) => ({ from, ...price(input, output), tiers: undefined });
const tiered = (from: number) => {
	const { tiers: _none, ...one } = tier(from, 5, 20);
	return price(1, 4, { cacheWrite: 1.25, cacheRead: 0.1, tiers: [one] });
};

describe("a price of Pi's", () => {
	it("begins its tiers one token behind Pi's number, the lowest first", () => {
		const cost = {
			...{ input: 1, output: 4, cacheRead: 0.1, cacheWrite: 1.25 },
			tiers: [
				{ inputTokensAbove: 200_000, input: 9, output: 30, cacheRead: 0, cacheWrite: 0 },
				{ inputTokensAbove: 100_000, input: 5, output: 20, cacheRead: 0.5, cacheWrite: 6 },
			],
		};
		assert.deepEqual(
			piPriceOf(cost)?.tiers.map(({ from, input, cacheWrite }) => [from, input, cacheWrite]),
			[
				[100_001, 5, 6],
				[200_001, 9, null],
			],
		);
	});

	it("is none where Pi knows none, or a part of it can't be read", () => {
		const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		for (const cost of [undefined, {}, zero, { ...zero, input: -1, output: 2 }])
			assert.equal(piPriceOf(cost), undefined);
		assert.equal(piPriceOf({ ...zero, input: 1, output: 2, tiers: [{ input: 3, output: 4 }] }), undefined);
	});

	it("is an address's, however its version is written", () => {
		assert.equal(placeOf("https://API.openai.com/v1/"), placeOf("https://api.openai.com"));
		assert.notEqual(placeOf("https://proxy.example/openai/v1"), placeOf("https://api.openai.com/v1"));
		assert.equal(placeOf("no address"), "");
	});
});

describe("a saved price", () => {
	it("is Pi's also with a tier that begins one token earlier", () => {
		assert.ok(samePrice(tiered(100_000), tiered(100_001)));
		assert.deepEqual(standOf(tiered(100_000), tiered(100_001), undefined), { stand: "same", changed: false });
		assert.equal(takenFrom(tiered(100_001), tiered(100_000)).tiers[0]?.from, 100_000);
		assert.ok(!samePrice(tiered(99_000), tiered(100_001)));
	});

	it("keeps a cache price Pi says nothing of", () => {
		assert.equal(takenFrom(price(1, 4), price(2, 4, { cacheRead: 0.3 })).cacheRead, 0.3);
	});

	it("is an own one only if an owner saved it as that, and tells that Pi's changed since", () => {
		const [pi, mine] = [price(1, 4), price(2, 4)];
		const of = (saved: Price | undefined, now: Price, note?: { saved: Price; pi: Price }) => {
			const { stand, changed } = standOf(saved, now, note);
			return [stand, changed];
		};
		assert.deepEqual(of(mine, pi), ["open", false]);
		assert.deepEqual(of(undefined, pi), ["open", false]);
		assert.deepEqual(of(mine, pi, { saved: mine, pi }), ["own", false]);
		assert.deepEqual(of(mine, price(3, 4), { saved: mine, pi }), ["own", true]);
		assert.deepEqual(of(pi, price(3, 4), { saved: pi, pi }), ["open", true]);
		assert.deepEqual(of(price(7, 7), pi, { saved: mine, pi }), ["open", false], "somebody else's");
	});

	it("isn't open for tiers alone that the backend doesn't take", () => {
		const pi = tiered(100_001);
		const saved = { ...pi, tiers: [] };
		assert.equal(standOf(saved, pi, undefined).stand, "open");
		assert.equal(standOf(saved, pi, { saved: pi, pi }, { noTiers: true }).stand, "tiers");
		const own = { ...pi, input: 7 };
		assert.equal(standOf({ ...own, tiers: [] }, pi, { saved: own, pi }, { noTiers: true }).stand, "own");
		assert.ok(isDearer(saved, pi) && !isDearer(pi, pi));
	});

	it("stays as it is where somebody deleted its tiers, not where it never had any", () => {
		const pi = tiered(100_001);
		assert.equal(standOf({ ...pi, tiers: [] }, pi, undefined, { tierless: true }).stand, "own");
		assert.equal(
			standOf(price(1, 4), price(2, 4), undefined, { tierless: true }).stand,
			"open",
			"Pi has none either",
		);
	});
});

describe("the settings", () => {
	let k: KindServer<typeof TableKind>;
	let backend: FakeBackend;
	/** Two of Anthropic's models as Pi came with them, the first with a tier. */
	let [big, small]: [string, string] = ["", ""];
	let listed: Record<string, Price> = {};
	beforeEach(async () => {
		const models = (await loadProvider("anthropic"))!.getModels();
		big = models.find(({ cost }) => (cost.tiers?.length ?? 0) > 0)!.id;
		small = models.find(({ cost }) => cost.tiers === undefined)!.id;
		listed = Object.fromEntries(models.map(({ id, cost }) => [id, piPriceOf(cost)!]));
		backend = await FakeBackend.start(finishedRun("night-1"));
		const [offer] = backend.ai.settings.angebote;
		Object.assign(offer!, { adresse: ANTHROPIC, modelle: [big, small, "model-a"] });
		process.env.TILE_COMPILE_ADDRESS = backend.address;
		const root = fileURLToPath(new URL("../", import.meta.url));
		k = await kindServer({ name: tileCompilePlugin.name, root, server: tableServer }, TableKind, context);
	});
	afterEach(async () => {
		await k.close();
		await backend.down();
		delete process.env.TILE_COMPILE_ADDRESS;
	});
	type Work = (
		settings: Reference<typeof AiSettings>,
		ai: Reference<typeof AiTalk>,
		ctx: Ctx<PiRoamPrincipal>,
	) => unknown;
	const asOwner = async (work: Work) => {
		const table = await k.thingIn(k.pi);
		const ann = await k.person("Ann");
		await k.role(k.pi, k.pi, { kind: "person", person: ann.person }, "admin");
		await k.things.setOwner({ person: ann.person, owner: true }, context);
		await k.host.root(
			async (ctx) =>
				work(
					await ctx.get(AiSettings, { table }),
					await ctx.get(AiTalk, { pi: k.pi, workspace: k.pi, table }),
					ctx,
				),
			context,
			{ principal: ann },
		);
	};
	const puts = () => backend.ai.calls.filter(({ call }) => call === "PUT /api/ki/einstellungen");

	it("have Pi's price for its provider's address alone, and send nothing by being read", async () => {
		await asOwner(async (settings, _ai, ctx) => {
			const now = await settings.read(ctx);
			assert.deepEqual(Object.keys(now.fromPi).sort(), [big, small].sort());
			assert.deepEqual([now.fromPi[big]?.price, now.fromPi[big]?.stand], [listed[big], "open"]);
			const [offer] = backend.ai.settings.angebote;
			offer!.adresse = "https://proxy.example";
			assert.deepEqual((await settings.read(ctx)).fromPi, {});
			// One price counts for a model whichever offer is asked.
			offer!.adresse = ANTHROPIC;
			backend.ai.settings.angebote.push({
				...offer,
				kennung: "other",
				adresse: "https://proxy.example",
				modelle: [big],
			});
			assert.deepEqual(Object.keys((await settings.read(ctx)).fromPi), [small]);
			assert.deepEqual(puts(), []);
		});
	});

	it("save all prices at once, know an own one again, and tell who asks how the price stands", async () => {
		await asOwner(async (settings, ai, ctx) => {
			const { backend: from, stamp, prices, fromPi } = await settings.read(ctx);
			const pi = Object.fromEntries(Object.entries(fromPi).map(([model, { price }]) => [model, price]));
			await until(ai.setup, (setup) => setup?.fromPi[big]?.stand === "open", within("the hint", ctx));
			const mine = price(7, 9);
			const next = { ...prices, [big]: pi[big]!, [small]: mine };
			const seen = { backend: from, stamp };
			assert.equal(
				(await settings.change({ seen, change: { part: "prices", prices: next, pi } }, ctx)).kind,
				"saved",
			);
			const sent = puts()[0]?.body.preise as Record<string, Record<string, unknown>>;
			assert.deepEqual(Object.keys(sent).sort(), Object.keys(next).sort(), "none is left out");
			const [first] = listed[big]!.tiers;
			assert.deepEqual((sent[big]?.stufen as unknown[])[0], {
				...{ ab_eingabe_tokens: first!.from, eingabe: first!.input, ausgabe: first!.output },
				...{ cache_schreiben: first!.cacheWrite, cache_lesen: first!.cacheRead },
			});
			const now = await settings.read(ctx);
			assert.deepEqual([now.fromPi[big]?.stand, now.fromPi[small]?.stand, now.noTiers], ["same", "own", false]);
			assert.deepEqual(now.prices[small], mine);
			await until(ai.setup, (setup) => setup?.fromPi[small]?.stand === "own", within("the own price", ctx));
		});
	});

	it("go by what the backend fills in itself, and delete tiers only where there were some", async () => {
		await asOwner(async (settings, _ai, ctx) => {
			const save = async (change: (prices: Record<string, Price>) => Record<string, Price>) => {
				const { backend: from, stamp, prices, fromPi } = await settings.read(ctx);
				const pi = Object.fromEntries(Object.entries(fromPi).map(([model, { price }]) => [model, price]));
				const next = { part: "prices", prices: change(prices), pi } as const;
				assert.equal((await settings.change({ seen: { backend: from, stamp }, change: next }, ctx)).kind, "saved");
				return settings.read(ctx);
			};
			// The backend knows the cache prices by itself, others than Pi's.
			backend.ai.fills = { [small]: { cache_schreiben: 77, cache_lesen: 0.77 } };
			const { cacheWrite: _w, cacheRead: _r, ...bare } = listed[small]!;
			const mine = { ...bare, cacheWrite: null, cacheRead: null };
			const now = await save((prices) => ({ ...prices, [small]: mine, [big]: listed[big]! }));
			assert.deepEqual([now.prices[small]?.cacheWrite, now.fromPi[small]?.stand], [77, "own"]);
			const sent = () => puts().at(-1)?.body.preise as Record<string, Record<string, unknown>>;
			assert.ok(!("stufen" in sent()[small]!), "none were there");
			const gone = await save((prices) => ({ ...prices, [big]: { ...listed[big]!, tiers: [] } }));
			assert.deepEqual(sent()[big]?.stufen, []);
			assert.deepEqual([gone.fromPi[big]?.stand, gone.fromPi[big]?.dearer], ["own", true]);
			// Filled in as Pi has it: nothing waits any more, though nobody saved it.
			const { cacheWrite, cacheRead } = listed[small]!;
			backend.ai.settings.preise = {
				...backend.ai.settings.preise,
				[small]: { eingabe: bare.input, ausgabe: bare.output, cache_schreiben: null, cache_lesen: null },
			};
			backend.ai.fills = { [small]: { cache_schreiben: cacheWrite, cache_lesen: cacheRead } };
			assert.equal((await settings.read(ctx)).fromPi[small]?.stand, "same");
		});
	});

	it("know a backend that leaves the tiers out, until it has some", async () => {
		backend.ai.hasTiers = false;
		await asOwner(async (settings, _ai, ctx) => {
			const save = async () => {
				const { backend: from, stamp, prices, fromPi } = await settings.read(ctx);
				const pi = Object.fromEntries(Object.entries(fromPi).map(([model, { price }]) => [model, price]));
				const change = { part: "prices", prices: { ...prices, ...pi }, pi } as const;
				await settings.change({ seen: { backend: from, stamp }, change }, ctx);
				return settings.read(ctx);
			};
			const old = await save();
			const { stand, dearer } = old.fromPi[big]!;
			assert.deepEqual([old.noTiers, stand, dearer, old.fromPi[small]?.stand], [true, "tiers", true, "same"]);
			backend.ai.hasTiers = true;
			const now = await save();
			assert.deepEqual([now.noTiers, now.fromPi[big]?.stand, now.fromPi[big]?.dearer], [false, "same", false]);
		});
	});
});

it("takes the price a login of this Pi has before the one Pi came with", async () => {
	const folder = await mkdtemp(join(tmpdir(), "tile-compile-policy-"));
	const model = (await loadProvider("anthropic"))!.getModels()[0]!.id;
	const cost = { input: 11, output: 22, cacheRead: 1.5, cacheWrite: 12 };
	await writeFile(
		join(folder, "models.json"),
		JSON.stringify({ providers: { anthropic: { apiKey: "$INVENTED", modelOverrides: { [model]: { cost } } } } }),
	);
	const server = await testServer({ admin: { folder } }, context);
	try {
		// The provider is kept from the file a moment after the start.
		const offers = (n: number) => [{ address: ANTHROPIC, models: [model, `none-${n}`] }];
		let found: Price | undefined;
		for (let n = 0; n < 40 && found?.input !== 11; n += 1) {
			found = (await piPrices({ value: { host: server.host } as never }, offers(n)))[model];
			await new Promise((done) => setTimeout(done, 100));
		}
		assert.deepEqual([found?.input, found?.output, found?.cacheWrite], [11, 22, 12]);
	} finally {
		await server.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});
