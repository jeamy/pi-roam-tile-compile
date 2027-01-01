// What is drawn on the background's preview, as lists of the config, and the tones of a picture.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LONGEST } from "../config/values.ts";
import {
	areasOf,
	coveredOf,
	type Drawn,
	isInside,
	itemsOf,
	moved,
	nearestOf,
	placesOf,
	removed,
	spotAt,
	writtenOf,
} from "../preview/drawing.ts";
import { previewOf } from "../preview/params.ts";
import { marksOf, outlineOf, tonesOf } from "../preview/tones.ts";

const SQUARE = [
	[0.2, 0.2],
	[0.6, 0.2],
	[0.6, 0.6],
	[0.2, 0.6],
] as const;
const NOTHING: Drawn = { areas: [], places: [], open: [] };

describe("what is drawn", () => {
	it("is read in both ways the config writes it, without what the backend refuses", () => {
		assert.deepEqual(placesOf('[{"x":0.1,"y":0.2},[0.3,0.4],[1.1,0],[0.5],"no",null]'), [
			[0.1, 0.2],
			[0.3, 0.4],
		]);
		assert.deepEqual(areasOf('[[{"x":0,"y":0},[1,0],[1,1]],[[0,0],[1,1]],5]'), [
			[
				[0, 0],
				[1, 0],
				[1, 1],
			],
		]);
		for (const json of [undefined, "null", "[]", "3"]) assert.deepEqual([areasOf(json), placesOf(json)], [[], []]);
	});

	it("stays in the picture, is written short, and not at all beyond a value's length", () => {
		assert.deepEqual(spotAt(-0.1, 1.2), [0, 1]);
		assert.deepEqual(spotAt(1 / 3, 2 / 3), [0.3333, 0.6667]);
		const places = Array.from({ length: 400 }, (_, n) => spotAt(n / 400, 0.1234));
		assert.equal(writtenOf(places), undefined);
		assert.ok(writtenOf(places.slice(0, 200))!.length <= LONGEST);
	});

	it("counts as inside as the backend counts it, and tells the places it would leave out", () => {
		assert.equal(isInside([0.4, 0.4], SQUARE), true);
		assert.equal(isInside([0.7, 0.4], SQUARE), false);
		// The middle of a star drawn in one go is outside.
		const star = [0, 2, 4, 1, 3].map((n) => {
			const at = (n * 2 * Math.PI) / 5;
			return spotAt(0.5 + 0.4 * Math.sin(at), 0.5 - 0.4 * Math.cos(at));
		});
		assert.equal(isInside([0.5, 0.5], star), false);
		assert.equal(isInside([0.5, 0.2], star), true);
		const places = [spotAt(0.3, 0.3), spotAt(0.9, 0.9)];
		assert.equal(coveredOf({ areas: [SQUARE], places, open: [] }), 1);
	});

	it("is taken hold of at the nearest point within reach, of an open area at its own corners", () => {
		const size = { width: 1000, height: 500 };
		const drawn = { ...NOTHING, areas: [SQUARE], places: [spotAt(0.21, 0.2)] };
		const near = nearestOf(itemsOf(drawn, "area"), [0.21, 0.21], size, 22);
		assert.deepEqual(near?.item, { kind: "corner", area: 0, corner: 0 });
		// 22 pixels across are fewer shares than 22 down.
		assert.equal(nearestOf(itemsOf(drawn, "area"), [0.177, 0.2], size, 22), undefined);
		assert.notEqual(nearestOf(itemsOf(drawn, "area"), [0.2, 0.16], size, 22), undefined);
		assert.deepEqual(nearestOf(itemsOf(drawn, "place"), [0.2, 0.2], size, 22)?.item, { kind: "place", place: 0 });
		const open = itemsOf({ ...drawn, open: [[0.5, 0.5]] }, "area");
		assert.deepEqual(open, [{ spot: [0.5, 0.5], item: { kind: "corner", area: -1, corner: 0 } }]);
	});

	it("is moved and deleted one by one; an area never keeps fewer than three corners", () => {
		const drawn = { ...NOTHING, areas: [SQUARE], places: [spotAt(0.5, 0.5)] };
		const corner = { kind: "corner", area: 0, corner: 1 } as const;
		assert.deepEqual(moved(drawn, corner, [2, 0.1]).areas[0]![1], [1, 0.1]);
		const three = removed(drawn, corner);
		assert.deepEqual(three.areas, [[SQUARE[0], SQUARE[2], SQUARE[3]]]);
		assert.deepEqual(removed(three, corner).areas, []);
		assert.deepEqual(removed(drawn, { ...corner, corner: -1 }).areas, []);
		assert.deepEqual(removed(drawn, { kind: "place", place: 0 }).places, []);
	});

	it("has its parameters lead to the background's preview", () => {
		assert.equal(previewOf("bge.autobge.exclusion_polygons"), "bge");
		assert.equal(previewOf("bge.autobge.user_sample_points"), "bge");
	});
});

it("counts a picture's tones per channel, with what is clipped and the median", () => {
	const pixels = [
		[0, 10, 255, 255],
		[0, 10, 255, 255],
		[0, 20, 1, 255],
		[255, 30, 2, 255],
	];
	const tones = tonesOf(pixels.flat());
	assert.equal(tones.pixels, 4);
	assert.deepEqual(marksOf(tones, 0), { black: 0.75, white: 0.25, median: 0 });
	assert.deepEqual(marksOf(tones, 1), { black: 0, white: 0, median: 10 });
	assert.deepEqual(marksOf(tones, 2), { black: 0, white: 0.5, median: 2 });
	// The most frequent value reaches the top, one that is missing stays at the ground.
	assert.match(outlineOf(tones, 0, 96), /^M0 96V0H1V96H2V96/);
	assert.match(outlineOf(tones, 0, 96), /V48H256V96Z$/);
	assert.equal(marksOf(tonesOf([]), 0).median, 0);
});
