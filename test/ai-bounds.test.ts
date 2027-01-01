// The bounds of what an AI or a backend may send: Markdown made of marks, values too long to judge, characters nobody
// sees, and a backend that holds a connection open without a word.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { askOnce, type Heard, type Sending } from "../ai/ask.ts";
import { piecesOf } from "../ai/pieces.ts";
import { cardOf, VALUE } from "../ai/reading.ts";
import { plain, visible } from "../backend/plain.ts";
import { configCard } from "./fake-ai.ts";
import { FakeBackend } from "./fake-backend.ts";

describe("an AI's Markdown", () => {
	it("made of marks is left as it is, before it holds the page up", () => {
		const begun = performance.now();
		for (const part of ["_a_", "a_", "**a", "[", "<", "`", "> ", "![a](", "~~a"]) {
			assert.equal(piecesOf(part.repeat(100_000 / part.length)), undefined, part);
		}
		// In paragraphs of their own each.
		assert.equal(piecesOf("_a_ _b_ _c_\n\n".repeat(8000)), undefined);
		assert.ok(performance.now() - begun < 2000, "it took no reading");
	});

	it("as someone writes it is read, a long answer too", () => {
		const paragraph = "The **drizzle** of `night_1` keeps _all_ frames, see [the docs](https://ai.example/a_b).\n\n";
		const pieces = piecesOf(`# Result\n\n${paragraph.repeat(500)}| a | b |\n|-|-|\n| 1 | 2 |\n`);
		assert.deepEqual([pieces?.at(0)?.type, pieces?.at(-1)?.type], ["heading", "table"]);
	});
});

describe("a card's values", () => {
	const of = (...changes: Parameters<typeof configCard>[1]) => cardOf(configCard(1, changes))!;

	it("are never cut into another value, and a too long one locks the card", () => {
		const list = Array.from({ length: VALUE }, (_, n) => n);
		for (const wert of ["x".repeat(VALUE), list, { deep: list }]) {
			const card = of({ pfad: "a.b", wert }, { pfad: "c.d", wert: 2 });
			assert.equal(card.locked, "long");
			assert.deepEqual(
				card.changes.map(({ long }) => long),
				[true, false],
			);
			for (const { json } of card.changes) JSON.parse(json);
		}
		const whole = "x".repeat(VALUE - 2);
		const card = of({ pfad: "a.b", wert: whole });
		assert.deepEqual([card.locked, JSON.parse(card.changes[0]!.json)], ["", whole]);
	});

	it("lock the card as well when a path comes twice, or an entry can't be shown", () => {
		assert.equal(of({ pfad: "a.b", wert: 1 }, { pfad: "a.b", wert: 2 }).locked, "odd");
		assert.equal(of({ pfad: "a.b", wert: 1 }, { pfad: "", wert: 2 }).locked, "odd");
		assert.equal(of({ pfad: "a".repeat(301), wert: 1 }).locked, "long");
		const many = Array.from({ length: 501 }, (_, n) => ({ pfad: `a.p${n}`, wert: n }));
		assert.equal(of(...many).locked, "odd");
	});

	it("show what nobody sees, and keep it in what is taken", () => {
		assert.equal(visible("/a\u202egnp.exe\u200b\u00ad\ufeff"), "/a\\u202egnp.exe\\u200b\\u00ad\\ufeff");
		assert.equal(visible("a\u{e0041}b"), "a\\u{e0041}b");
		assert.equal(visible("größe 1\t2\n3 ü 星"), "größe 1\t2\n3 ü 星");
		// What looks empty or like a space, whatever Unicode calls it.
		const empty = [
			0xa0, 0x1680, 0x2003, 0x202f, 0x3000, 0x115f, 0x1160, 0x3164, 0xffa0, 0x2800, 0x34f, 0x17b4, 0xfe0f,
		];
		for (const code of empty) {
			const hex = code.toString(16).padStart(4, "0");
			assert.equal(visible(`a${String.fromCodePoint(code)}b`), `a\\u${hex}b`, hex);
		}
		assert.equal(visible("a\u{1d173}b"), "a\\u{1d173}b");
		// Text of others that is only shown keeps its wide spaces, and loses what nobody sees.
		assert.equal(plain("10\u00a0000\u3164 a\u202eb"), "10\u00a0000 ab");
		const card = of({ pfad: "a\u202eb", wert: "x\u2066y" });
		assert.deepEqual([card.changes[0]?.path, JSON.parse(card.changes[0]!.json)], ["a\u202eb", "x\u2066y"]);
		assert.equal(cardOf({ ...configCard(1, []), titel: "Save\u202e" })?.title, "Save\\u202e");
	});
});

describe("a backend without a sign of life", () => {
	const nothing = () => {};
	const heard: Heard = {
		...{
			taken: nothing,
			text: nothing,
			tool: nothing,
			result: nothing,
			card: nothing,
			round: nothing,
			order: nothing,
		},
	};
	const sending: Sending = {
		...{ text: "What?", conversation: "", ref: "", language: "en", offer: "invented", model: "model-a" },
		free: false,
	};
	/** Asks a backend that takes the question and says nothing more; `pongs`: whether its machine still answers. */
	const ask = async (pongs: boolean) => {
		const backend = new FakeBackend();
		backend.pongs = pongs;
		await backend.up();
		backend.ai.script = nothing;
		const asking = askOnce(backend.address, sending, heard, { pingMs: 50, silentMs: 200 });
		const first = await Promise.race([asking.done, new Promise<"waits">((go) => setTimeout(go, 1000, "waits"))]);
		asking.cut();
		await backend.down();
		return first;
	};

	it("ends the answer after its bound, as one that was asked", async () => {
		assert.deepEqual(await ask(false), { sent: true, end: "lost", code: "", words: "" });
	});

	it("is waited for as long as it gives one, however long the model thinks", async () => {
		assert.equal(await ask(true), "waits");
	});
});
