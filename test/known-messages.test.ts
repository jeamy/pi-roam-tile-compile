// What the runner's words about the flats' filters are taken for, in the forms `check_flat_filters` writes.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { knownIn } from "../known-messages.ts";

const MISMATCH = "FLAT_FILTER_MISMATCH: lights have FILTER";

describe("a message about the flats' filters", () => {
	it("names both sides, also behind the words before it and with spellings nobody listed", () => {
		const text = `${MISMATCH} O3 (a.fit), flats have FILTER O3 (b.fit), XYZ (c.fit); give each filter its own flats, or make the headers agree (calibration.use_flat: false)`;
		const known = { code: "flatFilters", lights: "O3 (a.fit)", flats: "O3 (b.fit), XYZ (c.fit)", several: false };
		assert.deepEqual(knownIn(text), known);
		assert.deepEqual(knownIn(`Error during SCAN_INPUT: ${text}`), known);
	});

	it("tells lights of several filters apart", () => {
		const known = knownIn(`${MISMATCH} HA (a.fit), R (b.fit), flats have FILTER HA (c.fit); other advice`);
		assert.deepEqual(known, {
			code: "flatFilters",
			lights: "HA (a.fit), R (b.fit)",
			flats: "HA (c.fit)",
			several: true,
		});
	});

	it("says where the header is missing", () => {
		for (const where of ["lights", "flats"] as const) {
			const text = `Calibration flat filter not checked: no FILTER header in the ${where}`;
			assert.deepEqual(knownIn(text), { code: "flatUnchecked", where });
		}
		assert.deepEqual(
			knownIn("Calibration flat filter checked only in part: no FILTER header in /made-up/flats/b 1.fit"),
			{ code: "flatPartly", file: "b 1.fit" },
		);
	});

	it("is left as it is in any other wording", () => {
		for (const text of ["", "FLAT_FILTER_MISMATCH", `${MISMATCH} HA`, "flat filter not checked: no idea"]) {
			assert.equal(knownIn(text), undefined);
		}
	});
});
