// What a scan tells of each file, and which of them is marked as out of line.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resultOf } from "../backend/scan.ts";
import { oddsOf } from "../frame-odds.ts";

const header = { camera: "Made-up 1", exposure_seconds: 60, gain: 100, temperature_c: -10 };
const scanned = (more: object, at: number) => ({
	...{ file_name: `light_${at}.fits`, abs_path: `/made-up/monday/light_${at}.fits` },
	...header,
	...more,
});

describe("the files of a scan", () => {
	it("are kept with what their headers told, and the one out of line is marked", () => {
		const frames = [{}, {}, { exposure_seconds: 30, temperature_c: -4 }, { temperature_c: -8.5 }].map(scanned);
		const { list } = resultOf({ frames, frames_detected: 900 });
		assert.deepEqual(list![0], {
			...{ name: "light_0.fits", folder: "monday", camera: "Made-up 1" },
			...{ exposure: 60, gain: 100, temperature: -10 },
		});
		assert.deepEqual(
			oddsOf(list!).map((odd) => [...odd]),
			[[], [], ["exposure", "temperature"], []],
		);
	});

	it("marks nothing where no header tells a value, and keeps only so many", () => {
		const bare = resultOf({ frames: Array.from({ length: 600 }, () => ({})), frames_detected: 600 });
		assert.equal(bare.list!.length, 500);
		assert.ok(oddsOf(bare.list!).every((odd) => odd.size === 0));
	});
});
