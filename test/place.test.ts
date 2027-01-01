import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cornersOf, stepOf } from "../editor/operations.ts";
import { placeOf } from "../editor/place.ts";

const FULL = { width: 900, height: 600 };
const near = (is: readonly number[], should: readonly number[]) =>
	is.forEach((one, at) => {
		assert.ok(Math.abs(one - should[at]!) < 1, `${is} is not ${should}`);
	});

describe("where the unedited picture lies under a cut one", () => {
	it("is where it is without a crop, whatever else was done", () => {
		assert.deepEqual(placeOf([stepOf("invert", {})], FULL, FULL), [1, 0, 0, 1, 0, 0]);
	});
	it("brings the corners of each crop to the corners of the picture, one crop after the other", () => {
		const turned = { cx: 430, cy: 290, w: 500, h: 300, angle: 12.5 };
		const steps = [stepOf("crop_rotated", turned), stepOf("crop", { x: 30, y: 20, w: 400, h: 250 })];
		const at = ([a, b, c, d, e, f]: readonly number[], [x, y]: readonly number[]) => [
			a! * x! + c! * y! + e!,
			b! * x! + d! * y! + f!,
		];
		const one = placeOf(steps.slice(0, 1), FULL, { width: 500, height: 300 })!;
		const both = placeOf(steps, FULL, { width: 400, height: 250 })!;
		const ends = [
			[0, 0],
			[500, 0],
			[500, 300],
			[0, 300],
		] as const;
		cornersOf(turned).forEach((corner, n) => {
			near(at(one, corner), ends[n]!);
			near(at(both, corner), [ends[n]![0] - 30, ends[n]![1] - 20]);
		});
	});
	it("is unknown where the steps don't make a picture of that size", () => {
		const steps = [stepOf("crop", { x: 0, y: 0, w: 400, h: 250 })];
		assert.equal(placeOf(steps, FULL, { width: 401, height: 250 }), undefined);
		assert.equal(placeOf(steps, { width: 0, height: 0 }, { width: 400, height: 250 }), undefined);
	});
});
